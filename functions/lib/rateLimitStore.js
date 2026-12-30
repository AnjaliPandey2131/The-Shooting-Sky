/* -------------------------------------------------------------
   SHOOTING SKY — Server-Side Rate Limit Firestore Store
   Atomic transaction against server-only `rateLimits/{uid}_{op}`.
   ------------------------------------------------------------- */

import { FieldValue } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { RATE_LIMITS, evaluateRateLimit } from './rateLimit.js';

export async function enforceRateLimit(db, uid, operation) {
    const cfg = RATE_LIMITS[operation];
    if (!cfg) {
        throw new HttpsError('internal', `Missing rate limit configuration for ${operation}.`);
    }

    const safeUid = String(uid || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
    const ref = db.collection('rateLimits').doc(`${safeUid}_${operation}`);
    const nowMs = Date.now();

    const result = await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const prev = snap.exists ? snap.data() : {};
        const evalRes = evaluateRateLimit({
            count: prev.count || 0,
            windowStartMs: prev.windowStartMs || 0,
            nowMs,
            limit: cfg.limit,
            windowMs: cfg.windowMs
        });

        if (evalRes.ok) {
            tx.set(ref, {
                uid: safeUid,
                operation,
                count: evalRes.nextCount,
                windowStartMs: evalRes.nextWindowStartMs,
                updatedAt: FieldValue.serverTimestamp()
            }, { merge: true });
        }
        return evalRes;
    });

    if (!result.ok) {
        throw new HttpsError(result.code, result.message, {
            retryAfterMs: result.retryAfterMs,
            operation
        });
    }
    return result;
}
