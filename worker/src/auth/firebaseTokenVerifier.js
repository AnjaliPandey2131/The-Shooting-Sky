/* -------------------------------------------------------------
   SHOOTING SKY — Cloudflare Worker Firebase ID Token Verifier
   Pure Web Crypto RS256 verification (ZERO Node crypto / Admin SDK).
   Verifies Firebase Secure Token JWTs against Google's public JWKS.
   Never logs raw tokens or sensitive auth material.
   ------------------------------------------------------------- */

export const FIREBASE_JWKS_URL =
    'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
export const DEFAULT_JWKS_TIMEOUT_MS = 5000;
export const RECOMMENDED_CLOCK_SKEW_SEC = 5;

const MAX_TOKEN_LENGTH = 8192;
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;
const MIN_CACHE_TTL_MS = 60 * 1000;
const MAX_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const DEFAULT_CACHE_TTL_MS = 60 * 60 * 1000;
const FORCE_REFRESH_COOLDOWN_MS = 60 * 1000;
const FIREBASE_MAX_TOKEN_LIFETIME_SEC = 3600;
const MAX_CLOCK_SKEW_SEC = 300;

// In-isolate JWKS cache & in-flight deduplication (safe for Cloudflare Workers module lifetime).
let _cacheGeneration = 0;
let _jwksCache = {
    url: '',
    expiresAtMs: 0,
    fetchedAtMs: 0,
    keys: new Map() // kid -> CryptoKey
};
let _inflightJwks = null; // { url, generation, promise }

export function clearJwksCache() {
    _cacheGeneration += 1;
    _jwksCache = { url: '', expiresAtMs: 0, fetchedAtMs: 0, keys: new Map() };
    _inflightJwks = null;
}

function _authError(message) {
    return {
        ok: false,
        error: {
            code: 'unauthenticated',
            status: 'UNAUTHENTICATED',
            message
        }
    };
}

function _decodeBase64Url(segment) {
    if (typeof segment !== 'string' || !segment || !BASE64URL_RE.test(segment)) {
        return null;
    }
    const padded = segment + '='.repeat((4 - (segment.length % 4)) % 4);
    const b64 = padded.replace(/-/g, '+').replace(/_/g, '/');
    try {
        const binary = atob(b64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
        }
        return bytes;
    } catch {
        return null;
    }
}

function _parseJsonSegment(segment) {
    const bytes = _decodeBase64Url(segment);
    if (!bytes) return null;
    try {
        const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        const obj = JSON.parse(text);
        return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : null;
    } catch {
        return null;
    }
}

function _parseCacheMaxAgeMs(cacheControlHeader) {
    if (typeof cacheControlHeader !== 'string') return DEFAULT_CACHE_TTL_MS;
    if (/\b(no-store|no-cache)\b/i.test(cacheControlHeader)) return 0;
    const match = cacheControlHeader.match(/(?:^|,|\s)max-age\s*=\s*(\d+)\b/i);
    if (!match) return DEFAULT_CACHE_TTL_MS;
    const sec = Number(match[1]);
    if (!Number.isFinite(sec) || sec <= 0) return 0;
    return Math.max(MIN_CACHE_TTL_MS, Math.min(MAX_CACHE_TTL_MS, sec * 1000));
}

function _isPositiveInt(value) {
    return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value) && value > 0;
}

async function _fetchAndImportPublicKeys({ jwksUrl, fetchFn, nowMs, jwksTimeoutMs }) {
    const signal =
        typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
            ? AbortSignal.timeout(jwksTimeoutMs)
            : undefined;
    const fetchOptions = signal ? { method: 'GET', signal } : { method: 'GET' };

    const res = await fetchFn(jwksUrl, fetchOptions);
    if (!res || !res.ok) {
        throw new Error('Unable to fetch Firebase public keys.');
    }

    const data = await res.json();
    if (!data || !Array.isArray(data.keys) || data.keys.length === 0) {
        throw new Error('Invalid Firebase public key set.');
    }

    const nextKeys = new Map();
    for (const jwk of data.keys) {
        if (!jwk || typeof jwk !== 'object') {
            continue;
        }
        if (jwk.kty !== 'RSA' || typeof jwk.kid !== 'string' || !jwk.kid || jwk.kid.trim() !== jwk.kid) {
            continue;
        }
        if (jwk.use !== undefined && jwk.use !== 'sig') {
            continue;
        }
        if (jwk.alg !== undefined && jwk.alg !== 'RS256') {
            continue;
        }
        try {
            const imported = await crypto.subtle.importKey(
                'jwk',
                jwk,
                { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
                false,
                ['verify']
            );
            nextKeys.set(jwk.kid, imported);
        } catch {
            // Skip malformed individual JWK; fail closed below if no usable keys remain.
            continue;
        }
    }

    if (nextKeys.size === 0) {
        throw new Error('No usable RSA public keys found.');
    }

    const ttlMs = _parseCacheMaxAgeMs(res.headers?.get?.('Cache-Control'));
    return {
        url: jwksUrl,
        expiresAtMs: nowMs + ttlMs,
        fetchedAtMs: nowMs,
        keys: nextKeys
    };
}

async function _loadPublicKeys({ jwksUrl, fetchFn, nowMs, jwksTimeoutMs, forceRefresh = false }) {
    const cacheValid =
        _jwksCache.url === jwksUrl &&
        _jwksCache.keys.size > 0 &&
        nowMs < _jwksCache.expiresAtMs;

    if (cacheValid && !forceRefresh) {
        return _jwksCache.keys;
    }

    // Throttle forced refreshes on unknown kid to prevent DoS against Google JWKS.
    if (
        forceRefresh &&
        _jwksCache.url === jwksUrl &&
        (nowMs - _jwksCache.fetchedAtMs) < FORCE_REFRESH_COOLDOWN_MS &&
        _jwksCache.keys.size > 0
    ) {
        return _jwksCache.keys;
    }

    // Deduplicate concurrent JWKS fetches within the same isolate & cache generation.
    if (
        _inflightJwks &&
        _inflightJwks.url === jwksUrl &&
        _inflightJwks.generation === _cacheGeneration
    ) {
        return _inflightJwks.promise;
    }

    const generation = _cacheGeneration;
    const promise = (async () => {
        try {
            const entry = await _fetchAndImportPublicKeys({ jwksUrl, fetchFn, nowMs, jwksTimeoutMs });
            if (generation === _cacheGeneration) {
                _jwksCache = entry;
            }
            return entry.keys;
        } finally {
            if (_inflightJwks && _inflightJwks.promise === promise) {
                _inflightJwks = null;
            }
        }
    })();

    _inflightJwks = { url: jwksUrl, generation, promise };
    return promise;
}

/**
 * Extracts a Bearer token from an Authorization header.
 * Never reads UIDs from body or custom headers.
 */
export function extractBearerToken(request) {
    const authHeader = request?.headers?.get?.('Authorization') || '';
    const match = authHeader.match(/^Bearer\s+(\S+)$/i);
    return match ? match[1] : null;
}

/**
 * Verifies a Firebase ID token (RS256 JWT) using Web Crypto APIs.
 * Callers MUST pass an explicit `options.projectId`.
 * Recommended production setting: `options.clockSkewSec = RECOMMENDED_CLOCK_SKEW_SEC` (5s).
 * Returns `{ ok: true, uid, claims }` or `{ ok: false, error: { code, status, message } }`.
 */
export async function verifyFirebaseIdToken(token, options = {}) {
    const rawProjectId = options.projectId;
    const projectId = typeof rawProjectId === 'string' ? rawProjectId.trim() : '';
    const jwksUrl = options.jwksUrl || FIREBASE_JWKS_URL;
    const fetchFn = options.fetchFn || fetch;
    const nowMs = Number.isFinite(options.nowMs) ? options.nowMs : Date.now();
    const clockSkewSec = Number.isFinite(options.clockSkewSec) && options.clockSkewSec >= 0
        ? Math.min(MAX_CLOCK_SKEW_SEC, options.clockSkewSec)
        : 0;
    const jwksTimeoutMs = Number.isFinite(options.jwksTimeoutMs) && options.jwksTimeoutMs > 0
        ? options.jwksTimeoutMs
        : DEFAULT_JWKS_TIMEOUT_MS;
    const nowSec = Math.floor(nowMs / 1000);

    if (!projectId || projectId !== rawProjectId) {
        return _authError('Missing Firebase project ID configuration.');
    }

    // 1. Basic structural & length validation
    if (typeof token !== 'string' || !token || token.length > MAX_TOKEN_LENGTH) {
        return _authError('Invalid authentication token.');
    }
    const segments = token.split('.');
    if (segments.length !== 3 || !segments[0] || !segments[1] || !segments[2]) {
        return _authError('Malformed authentication token.');
    }

    const [headerB64, payloadB64, signatureB64] = segments;
    const header = _parseJsonSegment(headerB64);
    const payload = _parseJsonSegment(payloadB64);
    const signatureBytes = _decodeBase64Url(signatureB64);

    if (!header || !payload || !signatureBytes || signatureBytes.length === 0) {
        return _authError('Malformed authentication token encoding.');
    }

    // 2. Reject unsigned / non-RS256 tokens immediately
    if (header.alg !== 'RS256') {
        return _authError('Unsupported token signing algorithm.');
    }
    if (typeof header.kid !== 'string' || !header.kid.trim()) {
        return _authError('Missing token key identifier.');
    }

    // 3. Resolve matching Google RSA public key (with safe caching & rotation refresh)
    let publicKey = null;
    try {
        let keys = await _loadPublicKeys({ jwksUrl, fetchFn, nowMs, jwksTimeoutMs, forceRefresh: false });
        publicKey = keys.get(header.kid) || null;
        if (!publicKey) {
            keys = await _loadPublicKeys({ jwksUrl, fetchFn, nowMs, jwksTimeoutMs, forceRefresh: true });
            publicKey = keys.get(header.kid) || null;
        }
    } catch {
        return _authError('Unable to verify token signing key.');
    }
    if (!publicKey) {
        return _authError('Unknown token signing key.');
    }

    // 4. Cryptographic RS256 signature verification
    const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
    let signatureValid = false;
    try {
        signatureValid = await crypto.subtle.verify(
            'RSASSA-PKCS1-v1_5',
            publicKey,
            signatureBytes,
            signingInput
        );
    } catch {
        signatureValid = false;
    }
    if (!signatureValid) {
        return _authError('Invalid token signature.');
    }

    // 5. Strict Firebase ID token claim validation
    const expectedIssuer = `https://securetoken.google.com/${projectId}`;
    if (payload.iss !== expectedIssuer) {
        return _authError('Invalid token issuer.');
    }
    if (payload.aud !== projectId) {
        return _authError('Invalid token audience.');
    }
    if (!_isPositiveInt(payload.exp)) {
        return _authError('Invalid token expiration claim.');
    }
    if (payload.exp <= nowSec - clockSkewSec) {
        return _authError('Authentication token has expired.');
    }
    if (!_isPositiveInt(payload.iat)) {
        return _authError('Invalid token issued-at claim.');
    }
    if (payload.iat > nowSec + clockSkewSec) {
        return _authError('Token issued-at time is in the future.');
    }
    if (payload.exp <= payload.iat) {
        return _authError('Invalid token lifetime.');
    }
    if ((payload.exp - payload.iat) > FIREBASE_MAX_TOKEN_LIFETIME_SEC + clockSkewSec) {
        return _authError('Token lifetime exceeds maximum allowed duration.');
    }
    if (!_isPositiveInt(payload.auth_time)) {
        return _authError('Invalid token auth_time claim.');
    }
    if (payload.auth_time > nowSec + clockSkewSec) {
        return _authError('Token auth_time is in the future.');
    }
    if (payload.auth_time > payload.iat + clockSkewSec) {
        return _authError('Token auth_time cannot be after issued-at time.');
    }
    if (
        typeof payload.sub !== 'string' ||
        !payload.sub ||
        payload.sub !== payload.sub.trim() ||
        payload.sub.length > 128
    ) {
        return _authError('Invalid token subject claim.');
    }

    return {
        ok: true,
        uid: payload.sub,
        claims: { ...payload }
    };
}
