/* -------------------------------------------------------------
   SHOOTING SKY — Worker Shared Request Context Helpers
   Reuses Phase 2 Firebase ID token verifier & Phase 3B Firestore
   REST / OAuth2 foundation across Phase 3C–3E handlers.
   Never trusts client-supplied UIDs. Never leaks internal details.
   ------------------------------------------------------------- */

import { extractBearerToken, verifyFirebaseIdToken } from '../auth/firebaseTokenVerifier.js';
import { createServiceAccountTokenProvider, parseServiceAccountConfig } from '../auth/serviceAccountAuth.js';
import { createFirestoreRestClient } from '../firestore/restClient.js';
import { BackendError, toPublicErrorResponse } from './errors.js';

const MAX_JSON_BODY_BYTES = 32 * 1024;

/**
 * Resolves the target Firebase project ID strictly from Worker env bindings.
 */
export function resolveProjectId(env) {
    const direct = typeof env?.FIREBASE_PROJECT_ID === 'string' ? env.FIREBASE_PROJECT_ID.trim() : '';
    if (direct) return direct;
    try {
        const cfg = parseServiceAccountConfig(env);
        if (cfg.projectId) return cfg.projectId;
    } catch {}
    throw new BackendError('internal', 'Missing FIREBASE_PROJECT_ID configuration.', {
        publicMessage: 'Backend is not configured.'
    });
}

/**
 * Extracts and verifies the Firebase ID token from Authorization: Bearer <token>.
 * Returns { uid, claims }. Always fails closed on missing/invalid tokens.
 */
export async function requireAuthenticatedUser(request, env, options = {}) {
    const token = extractBearerToken(request);
    if (!token) {
        throw new BackendError('unauthenticated', 'Missing Authorization Bearer token.', {
            publicMessage: 'Authentication required.'
        });
    }

    const projectId = options.projectId || resolveProjectId(env);
    const verifyFn = typeof options.verifyIdToken === 'function'
        ? options.verifyIdToken
        : verifyFirebaseIdToken;

    const verified = await verifyFn(token, {
        projectId,
        fetchFn: options.fetchFn,
        jwksUrl: options.jwksUrl,
        nowSec: options.nowSec
    });

    if (!verified || verified.ok !== true || typeof verified.uid !== 'string' || !verified.uid.trim()) {
        throw new BackendError('unauthenticated', 'Invalid or expired authentication token.', {
            publicMessage: 'Authentication required.'
        });
    }

    return {
        uid: verified.uid,
        claims: verified.claims || {}
    };
}

/**
 * Safely parses a bounded JSON request body and guarantees a plain object.
 */
export async function readJsonObject(request, maxBytes = MAX_JSON_BODY_BYTES) {
    let rawText = '';
    try {
        rawText = await request.text();
    } catch {
        throw new BackendError('invalid-argument', 'Unable to read request body.', {
            publicMessage: 'Invalid request body.'
        });
    }
    if (!rawText || !rawText.trim()) {
        return {};
    }
    const byteLength = new TextEncoder().encode(rawText).byteLength;
    if (byteLength > maxBytes) {
        throw new BackendError('invalid-argument', 'Request payload exceeds allowed size.', {
            publicMessage: 'Request payload too large.'
        });
    }
    let parsed;
    try {
        parsed = JSON.parse(rawText);
    } catch {
        throw new BackendError('invalid-argument', 'Malformed JSON request body.', {
            publicMessage: 'Invalid JSON payload.'
        });
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new BackendError('invalid-argument', 'Request body must be a JSON object.', {
            publicMessage: 'Invalid request payload.'
        });
    }
    return parsed;
}

/**
 * Builds a Firestore REST client bound to Worker env secrets (or injected test client).
 */
export function resolveFirestoreClient(env, options = {}) {
    if (options.firestoreClient) return options.firestoreClient;

    const projectId = options.projectId || resolveProjectId(env);
    const tokenProvider = options.tokenProvider || createServiceAccountTokenProvider(env, {
        fetchFn: options.oauthFetchFn || options.fetchFn
    });

    return createFirestoreRestClient({
        projectId,
        databaseId: env?.FIRESTORE_DATABASE_ID || '(default)',
        apiBaseUrl: env?.FIRESTORE_API_BASE_URL || undefined,
        getAccessToken: () => tokenProvider.getAccessToken(),
        fetchFn: options.firestoreFetchFn || options.fetchFn
    });
}

/**
 * Safely executes a Worker handler function and converts errors to public envelopes.
 */
export async function runWithErrorBoundary(fn) {
    try {
        return await fn();
    } catch (err) {
        if (!(err instanceof BackendError)) {
            console.error('[Worker] Unhandled handler error:', err?.message || 'unknown');
        }
        return toPublicErrorResponse(err);
    }
}
