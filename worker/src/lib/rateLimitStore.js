/* -------------------------------------------------------------
   SHOOTING SKY — Worker Rate-Limit Firestore Store
   Thin adapter reusing pure RATE_LIMITS & evaluateRateLimit from
   functions/lib/rateLimit.js (zero duplicated rate-limit logic).
   Uses an explicit atomic Firestore transaction on `rateLimits/{uid}_{op}`.
   ------------------------------------------------------------- */

import { RATE_LIMITS, evaluateRateLimit } from '../../../functions/lib/rateLimit.js';
import { BackendError } from './errors.js';
import { serverTimestamp } from '../firestore/codec.js';

export async function enforceRateLimit(firestoreClient, uid, operation, options = {}) {
    const cfg = RATE_LIMITS[operation];
    if (!cfg) {
        throw new BackendError('internal', `Missing rate limit configuration for ${operation}.`);
    }

    const safeUid = String(uid || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
    if (!safeUid) {
        throw new BackendError('unauthenticated', 'Authenticated user ID required for rate limiting.');
    }
    const docPath = `rateLimits/${safeUid}_${operation}`;
    const nowMs = Number.isFinite(options.nowMs) ? options.nowMs : Date.now();

    const result = await firestoreClient.runTransaction(async (tx) => {
        const snap = await tx.get(docPath);
        const prev = snap.exists && snap.data ? snap.data : {};
        const evalRes = evaluateRateLimit({
            count: prev.count || 0,
            windowStartMs: prev.windowStartMs || 0,
            nowMs,
            limit: cfg.limit,
            windowMs: cfg.windowMs
        });

        if (evalRes.ok) {
            tx.set(docPath, {
                uid: safeUid,
                operation,
                count: evalRes.nextCount,
                windowStartMs: evalRes.nextWindowStartMs,
                updatedAt: serverTimestamp()
            }, { merge: true });
        }
        return evalRes;
    });

    if (!result.ok) {
        throw new BackendError('resource-exhausted', result.message, {
            publicMessage: result.message,
            details: {
                retryAfterMs: result.retryAfterMs,
                operation
            }
        });
    }
    return result;
}
