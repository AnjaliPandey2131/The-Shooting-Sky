/* -------------------------------------------------------------
   SHOOTING SKY — Cloudflare Worker Service-Account OAuth2 Provider
   Pure Web Crypto RS256 JWT assertion signing (ZERO Node crypto / SDK).
   Reads credentials exclusively from Worker env bindings / secrets.
   Never logs private keys, JWT assertions, or access tokens.
   ------------------------------------------------------------- */

import { BackendError } from '../lib/errors.js';

export const DEFAULT_OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const DEFAULT_FIRESTORE_SCOPE = 'https://www.googleapis.com/auth/datastore';
export const DEFAULT_OAUTH_TIMEOUT_MS = 5000;
export const TOKEN_REFRESH_MARGIN_MS = 60 * 1000;

const JWT_GRANT_TYPE = 'urn:ietf:params:oauth:grant-type:jwt-bearer';
const DEFAULT_ASSERTION_LIFETIME_SEC = 3600;
const MIN_ACCESS_TOKEN_TTL_MS = 1000;

// In-isolate access-token cache & in-flight deduplication keyed by identity+scope+endpoint.
let _cacheGeneration = 0;
const _tokenCache = new Map(); // cacheKey -> { accessToken, expiresAtMs }
const _inflightTokens = new Map(); // cacheKey -> { generation, promise }

export function clearAccessTokenCache() {
    _cacheGeneration += 1;
    _tokenCache.clear();
    _inflightTokens.clear();
}

function _bytesToBase64Url(bytes) {
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function _utf8ToBase64Url(text) {
    const bytes = new TextEncoder().encode(text);
    return _bytesToBase64Url(bytes);
}

function _pemToDerBytes(pem) {
    if (typeof pem !== 'string' || !pem.trim()) {
        throw new BackendError('internal', 'Service-account private key is missing.', {
            publicMessage: 'Backend authentication is not configured.'
        });
    }
    // Support escaped "\n" sequences stored in single-line env/secret strings.
    const normalized = pem.replace(/\\n/g, '\n').trim();
    const match = normalized.match(/-----BEGIN PRIVATE KEY-----([\s\S]+?)-----END PRIVATE KEY-----/);
    if (!match) {
        throw new BackendError('internal', 'Service-account private key must be PKCS#8 PEM format.', {
            publicMessage: 'Backend authentication is misconfigured.'
        });
    }
    const body = match[1].replace(/\s+/g, '');
    if (!body) {
        throw new BackendError('internal', 'Service-account private key body is empty.', {
            publicMessage: 'Backend authentication is misconfigured.'
        });
    }
    let binary;
    try {
        binary = atob(body);
    } catch {
        throw new BackendError('internal', 'Service-account private key is not valid base64.', {
            publicMessage: 'Backend authentication is misconfigured.'
        });
    }
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
}

async function _importPrivateKey(pem, cryptoSubtle) {
    const derBytes = _pemToDerBytes(pem);
    try {
        return await cryptoSubtle.importKey(
            'pkcs8',
            derBytes,
            { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
            false,
            ['sign']
        );
    } catch {
        throw new BackendError('internal', 'Unable to import service-account signing key.', {
            publicMessage: 'Backend authentication is misconfigured.'
        });
    }
}

/**
 * Parses and validates service-account configuration exclusively from Worker env.
 * Accepts either:
 *   - env.FIREBASE_SERVICE_ACCOUNT_JSON (JSON string containing client_email, private_key, optional token_uri, project_id)
 *   - OR env.GOOGLE_CLIENT_EMAIL + env.GOOGLE_PRIVATE_KEY (+ optional env.GOOGLE_TOKEN_URI, env.FIREBASE_PROJECT_ID)
 */
export function parseServiceAccountConfig(env, options = {}) {
    if (!env || typeof env !== 'object') {
        throw new BackendError('internal', 'Missing Worker environment bindings.', {
            publicMessage: 'Backend authentication is not configured.'
        });
    }

    let rawJson = null;
    if (typeof env.FIREBASE_SERVICE_ACCOUNT_JSON === 'string' && env.FIREBASE_SERVICE_ACCOUNT_JSON.trim()) {
        try {
            rawJson = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON);
        } catch {
            throw new BackendError('internal', 'Invalid FIREBASE_SERVICE_ACCOUNT_JSON format.', {
                publicMessage: 'Backend authentication is misconfigured.'
            });
        }
        if (!rawJson || typeof rawJson !== 'object' || Array.isArray(rawJson)) {
            throw new BackendError('internal', 'FIREBASE_SERVICE_ACCOUNT_JSON must be an object.', {
                publicMessage: 'Backend authentication is misconfigured.'
            });
        }
    }

    const clientEmail = String(rawJson?.client_email ?? env.GOOGLE_CLIENT_EMAIL ?? '').trim();
    const privateKeyPem = String(rawJson?.private_key ?? env.GOOGLE_PRIVATE_KEY ?? '');
    const tokenUri = String(rawJson?.token_uri ?? env.GOOGLE_TOKEN_URI ?? options.tokenUrl ?? DEFAULT_OAUTH_TOKEN_URL).trim();
    const projectId = String(rawJson?.project_id ?? env.FIREBASE_PROJECT_ID ?? options.projectId ?? '').trim();
    const scope = String(options.scope ?? env.GOOGLE_OAUTH_SCOPE ?? DEFAULT_FIRESTORE_SCOPE).trim();

    if (!clientEmail || !clientEmail.includes('@')) {
        throw new BackendError('internal', 'Missing or invalid service-account client_email.', {
            publicMessage: 'Backend authentication is not configured.'
        });
    }
    if (!privateKeyPem.trim()) {
        throw new BackendError('internal', 'Missing service-account private_key.', {
            publicMessage: 'Backend authentication is not configured.'
        });
    }
    let parsedTokenUrl;
    try {
        parsedTokenUrl = new URL(tokenUri);
    } catch {
        throw new BackendError('internal', 'Invalid OAuth2 token_uri.', {
            publicMessage: 'Backend authentication is misconfigured.'
        });
    }
    if (parsedTokenUrl.protocol !== 'https:' && parsedTokenUrl.protocol !== 'http:') {
        throw new BackendError('internal', 'Unsupported OAuth2 token_uri protocol.', {
            publicMessage: 'Backend authentication is misconfigured.'
        });
    }
    if (!scope) {
        throw new BackendError('internal', 'Missing OAuth2 scope.', {
            publicMessage: 'Backend authentication is misconfigured.'
        });
    }

    return {
        clientEmail,
        privateKeyPem,
        tokenUri: parsedTokenUrl.toString(),
        projectId,
        scope
    };
}

/**
 * Constructs and RS256-signs a Google OAuth2 service-account JWT assertion.
 */
export async function buildJwtAssertion({
    clientEmail,
    privateKeyPem,
    scope = DEFAULT_FIRESTORE_SCOPE,
    tokenUri = DEFAULT_OAUTH_TOKEN_URL,
    nowSec = Math.floor(Date.now() / 1000),
    lifetimeSec = DEFAULT_ASSERTION_LIFETIME_SEC,
    cryptoImpl = globalThis.crypto
}) {
    const subtle = cryptoImpl?.subtle;
    if (!subtle) {
        throw new BackendError('internal', 'Web Crypto API is unavailable.', {
            publicMessage: 'Backend authentication runtime unavailable.'
        });
    }

    const safeNow = Math.floor(nowSec);
    const safeLife = Math.max(60, Math.min(DEFAULT_ASSERTION_LIFETIME_SEC, Math.floor(lifetimeSec)));

    const header = { alg: 'RS256', typ: 'JWT' };
    const payload = {
        iss: clientEmail,
        scope,
        aud: tokenUri,
        iat: safeNow,
        exp: safeNow + safeLife
    };

    const headerSeg = _utf8ToBase64Url(JSON.stringify(header));
    const payloadSeg = _utf8ToBase64Url(JSON.stringify(payload));
    const signingInput = `${headerSeg}.${payloadSeg}`;

    const cryptoKey = await _importPrivateKey(privateKeyPem, subtle);
    const sigBuffer = await subtle.sign(
        'RSASSA-PKCS1-v1_5',
        cryptoKey,
        new TextEncoder().encode(signingInput)
    );
    const sigSeg = _bytesToBase64Url(new Uint8Array(sigBuffer));
    return `${signingInput}.${sigSeg}`;
}

async function _fetchWithTimeout(fetchFn, url, init, timeoutMs) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let timerId = null;
    const timeoutPromise = new Promise((_, reject) => {
        timerId = setTimeout(() => {
            try { controller?.abort(); } catch {}
            reject(new BackendError('deadline-exceeded', 'OAuth2 token request timed out.', {
                retryable: true,
                publicMessage: 'Authentication service timed out.'
            }));
        }, timeoutMs);
    });

    const requestInit = controller ? { ...init, signal: controller.signal } : init;
    try {
        return await Promise.race([fetchFn(url, requestInit), timeoutPromise]);
    } catch (err) {
        if (err instanceof BackendError) throw err;
        throw new BackendError('unavailable', 'OAuth2 token endpoint request failed.', {
            retryable: true,
            publicMessage: 'Authentication service temporarily unavailable.'
        });
    } finally {
        if (timerId !== null) clearTimeout(timerId);
    }
}

async function _exchangeAssertionForToken({
    config,
    nowMs,
    timeoutMs,
    fetchFn,
    cryptoImpl
}) {
    const assertion = await buildJwtAssertion({
        clientEmail: config.clientEmail,
        privateKeyPem: config.privateKeyPem,
        scope: config.scope,
        tokenUri: config.tokenUri,
        nowSec: Math.floor(nowMs / 1000),
        cryptoImpl
    });

    const body = new URLSearchParams({
        grant_type: JWT_GRANT_TYPE,
        assertion
    }).toString();

    const res = await _fetchWithTimeout(
        fetchFn,
        config.tokenUri,
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body
        },
        timeoutMs
    );

    if (!res || !res.ok) {
        const status = res?.status || 502;
        if (status === 400 || status === 401 || status === 403) {
            throw new BackendError('unauthenticated', `OAuth2 token exchange rejected (HTTP ${status}).`, {
                httpStatus: 401,
                retryable: false,
                publicMessage: 'Backend authentication failed.'
            });
        }
        throw new BackendError('unavailable', `OAuth2 token endpoint failed (HTTP ${status}).`, {
            httpStatus: 503,
            retryable: true,
            publicMessage: 'Authentication service temporarily unavailable.'
        });
    }

    let data;
    try {
        data = await res.json();
    } catch {
        throw new BackendError('unavailable', 'OAuth2 token endpoint returned malformed JSON.', {
            httpStatus: 503,
            retryable: true,
            publicMessage: 'Authentication service temporarily unavailable.'
        });
    }

    const accessToken = typeof data?.access_token === 'string' ? data.access_token.trim() : '';
    const expiresInSec = Number(data?.expires_in);
    if (!accessToken || !Number.isFinite(expiresInSec) || expiresInSec <= 0) {
        throw new BackendError('unavailable', 'OAuth2 token response missing valid access_token or expires_in.', {
            httpStatus: 503,
            retryable: true,
            publicMessage: 'Authentication service temporarily unavailable.'
        });
    }

    const ttlMs = Math.max(MIN_ACCESS_TOKEN_TTL_MS, Math.floor(expiresInSec * 1000));
    return {
        accessToken,
        expiresAtMs: nowMs + ttlMs
    };
}

/**
 * Returns a valid cached Google OAuth2 access token or exchanges a fresh
 * RS256-signed service-account assertion. Never logs credentials or tokens.
 */
export async function getServiceAccountAccessToken(env, options = {}) {
    const config = parseServiceAccountConfig(env, options);
    const nowMs = typeof options.nowMs === 'function'
        ? options.nowMs()
        : (Number.isFinite(options.nowMs) ? options.nowMs : Date.now());
    const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
        ? options.timeoutMs
        : DEFAULT_OAUTH_TIMEOUT_MS;
    const refreshMarginMs = Number.isFinite(options.refreshMarginMs) && options.refreshMarginMs >= 0
        ? options.refreshMarginMs
        : TOKEN_REFRESH_MARGIN_MS;
    const fetchFn = options.fetchFn || globalThis.fetch;
    const cryptoImpl = options.cryptoImpl || globalThis.crypto;

    if (typeof fetchFn !== 'function') {
        throw new BackendError('internal', 'Fetch API is unavailable.', {
            publicMessage: 'Backend runtime unavailable.'
        });
    }

    const cacheKey = `${config.clientEmail}|${config.scope}|${config.tokenUri}`;
    const cached = _tokenCache.get(cacheKey);
    if (cached && nowMs + refreshMarginMs < cached.expiresAtMs) {
        return cached.accessToken;
    }

    const existing = _inflightTokens.get(cacheKey);
    if (existing && existing.generation === _cacheGeneration) {
        return existing.promise;
    }

    const generation = _cacheGeneration;
    const promise = _exchangeAssertionForToken({
        config,
        nowMs,
        timeoutMs,
        fetchFn,
        cryptoImpl
    })
        .then((entry) => {
            // Only populate cache if clearAccessTokenCache() was not invoked mid-flight.
            if (generation === _cacheGeneration) {
                _tokenCache.set(cacheKey, entry);
            }
            return entry.accessToken;
        })
        .finally(() => {
            const current = _inflightTokens.get(cacheKey);
            if (current && current.promise === promise) {
                _inflightTokens.delete(cacheKey);
            }
        });

    _inflightTokens.set(cacheKey, { generation, promise });
    return promise;
}

/**
 * Convenience factory binding Worker env & optional test overrides.
 */
export function createServiceAccountTokenProvider(env, defaultOptions = {}) {
    return {
        getAccessToken: (overrideOptions = {}) =>
            getServiceAccountAccessToken(env, { ...defaultOptions, ...overrideOptions }),
        clearCache: clearAccessTokenCache
    };
}
