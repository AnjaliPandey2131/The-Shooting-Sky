/* -------------------------------------------------------------
   SHOOTING SKY — Cloudflare Worker Firebase Auth Admin REST Client
   Uses official Google Identity Toolkit v1 Admin REST API with
   least-privilege service-account OAuth2 token provider.

   Required OAuth2 scope:
     - https://www.googleapis.com/auth/identitytoolkit

   Required IAM permissions on Worker service account:
     - firebaseauth.users.get    (accounts:lookup)
     - firebaseauth.users.update (accounts:update — disable & revokeRefreshTokens)
     - firebaseauth.users.delete (accounts:delete)

   Never logs access tokens, private keys, or raw Auth payloads.
   ------------------------------------------------------------- */

import { BackendError, mapFirestoreHttpError } from '../lib/errors.js';
import { createServiceAccountTokenProvider } from './serviceAccountAuth.js';

export const DEFAULT_IDENTITY_TOOLKIT_BASE_URL = 'https://identitytoolkit.googleapis.com/v1';
export const DEFAULT_AUTH_ADMIN_SCOPE = 'https://www.googleapis.com/auth/identitytoolkit';
export const DEFAULT_AUTH_ADMIN_TIMEOUT_MS = 6000;

export const REQUIRED_AUTH_ADMIN_IAM_PERMISSIONS = Object.freeze([
    'firebaseauth.users.get',
    'firebaseauth.users.update',
    'firebaseauth.users.delete'
]);

function _parseCustomClaims(rawCustomAttributes) {
    if (typeof rawCustomAttributes !== 'string' || !rawCustomAttributes.trim()) return {};
    try {
        const parsed = JSON.parse(rawCustomAttributes);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
        return {};
    }
}

async function _fetchWithTimeout(fetchFn, url, init, timeoutMs) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let timerId = null;
    const timeoutPromise = new Promise((_, reject) => {
        timerId = setTimeout(() => {
            try { controller?.abort(); } catch {}
            reject(new BackendError('deadline-exceeded', 'Firebase Auth Admin request timed out.', {
                retryable: true,
                publicMessage: 'Authentication administration service timed out.'
            }));
        }, timeoutMs);
    });
    const requestInit = controller ? { ...init, signal: controller.signal } : init;
    try {
        return await Promise.race([fetchFn(url, requestInit), timeoutPromise]);
    } catch (err) {
        if (err instanceof BackendError) throw err;
        throw new BackendError('unavailable', 'Firebase Auth Admin network request failed.', {
            retryable: true,
            publicMessage: 'Authentication administration service temporarily unavailable.'
        });
    } finally {
        if (timerId !== null) clearTimeout(timerId);
    }
}

export function createFirebaseAuthAdminClient({
    projectId,
    baseUrl = DEFAULT_IDENTITY_TOOLKIT_BASE_URL,
    getAccessToken,
    fetchFn = globalThis.fetch,
    timeoutMs = DEFAULT_AUTH_ADMIN_TIMEOUT_MS
} = {}) {
    if (typeof projectId !== 'string' || !projectId.trim()) {
        throw new BackendError('internal', 'Missing FIREBASE_PROJECT_ID for Auth Admin client.', {
            publicMessage: 'Authentication administration is not configured.'
        });
    }
    if (typeof getAccessToken !== 'function') {
        throw new BackendError('internal', 'Missing getAccessToken for Auth Admin client.', {
            publicMessage: 'Authentication administration is not configured.'
        });
    }
    if (typeof fetchFn !== 'function') {
        throw new BackendError('internal', 'Fetch API is unavailable.', {
            publicMessage: 'Runtime unavailable.'
        });
    }

    const cleanProject = encodeURIComponent(projectId.trim());
    const cleanBase = String(baseUrl || DEFAULT_IDENTITY_TOOLKIT_BASE_URL).replace(/\/+$/g, '');
    const projectUrl = `${cleanBase}/projects/${cleanProject}`;

    async function _post(endpoint, body, context) {
        const accessToken = await getAccessToken();
        if (!accessToken || typeof accessToken !== 'string') {
            throw new BackendError('unauthenticated', 'Empty OAuth2 token for Auth Admin.', {
                publicMessage: 'Authentication administration failed.'
            });
        }
        const res = await _fetchWithTimeout(
            fetchFn,
            `${projectUrl}/${endpoint}`,
            {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${accessToken}`,
                    'Content-Type': 'application/json',
                    'Accept': 'application/json'
                },
                body: JSON.stringify(body)
            },
            timeoutMs
        );
        let parsed = null;
        const text = await res.text();
        if (text) {
            try { parsed = JSON.parse(text); } catch { parsed = null; }
        }
        if (!res.ok) {
            throw mapFirestoreHttpError(res.status, parsed, context);
        }
        return parsed || {};
    }

    async function getUser(uid) {
        if (typeof uid !== 'string' || !uid.trim()) {
            throw new BackendError('invalid-argument', 'Valid uid required.');
        }
        const res = await _post('accounts:lookup', { localId: [uid.trim()] }, 'Auth getUser');
        const user = Array.isArray(res.users) ? res.users[0] : null;
        if (!user || typeof user.localId !== 'string') {
            throw new BackendError('not-found', 'Firebase Auth user not found.', {
                publicMessage: 'Target user not found.'
            });
        }
        return {
            uid: user.localId,
            disabled: Boolean(user.disabled),
            customClaims: _parseCustomClaims(user.customAttributes)
        };
    }

    async function setUserDisabled(uid, disabled) {
        if (typeof uid !== 'string' || !uid.trim()) {
            throw new BackendError('invalid-argument', 'Valid uid required.');
        }
        await _post(
            'accounts:update',
            { localId: uid.trim(), disableUser: Boolean(disabled) },
            'Auth setUserDisabled'
        );
        return { ok: true, uid: uid.trim(), disabled: Boolean(disabled) };
    }

    async function revokeRefreshTokens(uid, nowMs = Date.now()) {
        if (typeof uid !== 'string' || !uid.trim()) {
            throw new BackendError('invalid-argument', 'Valid uid required.');
        }
        const validSince = String(Math.floor(nowMs / 1000));
        await _post(
            'accounts:update',
            { localId: uid.trim(), validSince },
            'Auth revokeRefreshTokens'
        );
        return { ok: true, uid: uid.trim(), validSince };
    }

    async function deleteUser(uid) {
        if (typeof uid !== 'string' || !uid.trim()) {
            throw new BackendError('invalid-argument', 'Valid uid required.');
        }
        await _post(
            'accounts:delete',
            { localId: uid.trim() },
            'Auth deleteUser'
        );
        return { ok: true, uid: uid.trim(), deleted: true };
    }

    return {
        getUser,
        setUserDisabled,
        revokeRefreshTokens,
        deleteUser
    };
}

/**
 * Resolves a Firebase Auth Admin REST client from Worker env bindings
 * (or returns an injected mock client for unit tests).
 */
export function resolveAuthAdminClient(env, projectId, deps = {}) {
    if (deps.authAdminClient) return deps.authAdminClient;
    const tokenProvider = deps.authTokenProvider || createServiceAccountTokenProvider(env, {
        scope: env?.GOOGLE_AUTH_ADMIN_SCOPE || DEFAULT_AUTH_ADMIN_SCOPE,
        fetchFn: deps.oauthFetchFn || deps.fetchFn
    });
    return createFirebaseAuthAdminClient({
        projectId,
        baseUrl: env?.IDENTITY_TOOLKIT_BASE_URL || undefined,
        getAccessToken: () => tokenProvider.getAccessToken(),
        fetchFn: deps.authAdminFetchFn || deps.fetchFn
    });
}
