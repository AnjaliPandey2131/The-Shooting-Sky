/* -------------------------------------------------------------
   SHOOTING SKY — Cloudflare Worker Protected Admin Handlers
   Implements:
     - POST /api/adminRemoveLeaderboardEntry
     - POST /api/adminSetUserBan

   Strictly enforces signed Firebase JWT custom claim `admin === true`
   via functions/lib/adminAuth.js. Never trusts client roles/flags.
   Writes immutable audit logs to `adminLogs/{uuid}`.
   Fail-closed on Firebase Auth Admin disable/revocation failures.
   ------------------------------------------------------------- */

import { verifyAdminContext, buildAuditLogEntry } from '../../../functions/lib/adminAuth.js';
import { resolveAuthAdminClient } from '../auth/firebaseAuthAdmin.js';
import { serverTimestamp } from '../firestore/codec.js';
import { BackendError } from '../lib/errors.js';
import { enforceRateLimit } from '../lib/rateLimitStore.js';
import {
    resolveProjectId,
    requireAuthenticatedUser,
    readJsonObject,
    resolveFirestoreClient,
    runWithErrorBoundary
} from '../lib/requestContext.js';

const ALLOWED_LB_COLLECTIONS = new Set([
    'leaderboard',
    'leaderboard_time_attack',
    'leaderboard_challenge',
    'leaderboard_daily_seed'
]);

function _getNowMs(deps = {}) {
    return typeof deps.nowMs === 'function'
        ? deps.nowMs()
        : (Number.isFinite(deps.nowMs) ? deps.nowMs : Date.now());
}

function _newLogId(deps = {}) {
    if (typeof deps.generateLogId === 'function') {
        const custom = deps.generateLogId();
        if (typeof custom === 'string' && custom.trim()) return custom.trim();
    }
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function _requireAdmin(request, env, deps) {
    const { uid, claims } = await requireAuthenticatedUser(request, env, deps);
    const check = verifyAdminContext({ uid, token: claims });
    if (!check.ok) {
        throw new BackendError(check.code, check.message, {
            publicMessage: check.message
        });
    }
    return check.adminUid;
}

async function _writeAuditLog(firestore, entry, deps = {}) {
    const logId = _newLogId(deps);
    await firestore.createDocument(`adminLogs/${logId}`, {
        ...buildAuditLogEntry(entry),
        createdAt: serverTimestamp()
    });
}

/**
 * POST /api/adminRemoveLeaderboardEntry
 */
export async function handleAdminRemoveLeaderboardEntry(request, env, _ctx, deps = {}) {
    return runWithErrorBoundary(async () => {
        const adminUid = await _requireAdmin(request, env, deps);
        const raw = await readJsonObject(request);
        const collectionName = typeof raw.collectionName === 'string' ? raw.collectionName.trim() : '';
        const docId = typeof raw.docId === 'string' ? raw.docId.trim() : '';
        const reason = typeof raw.reason === 'string' ? raw.reason : '';

        if (!ALLOWED_LB_COLLECTIONS.has(collectionName) || !docId) {
            throw new BackendError('invalid-argument', 'Valid leaderboard collectionName and docId required.', {
                publicMessage: 'Valid leaderboard collectionName and docId required.'
            });
        }

        const firestore = resolveFirestoreClient(env, deps);
        const nowMs = _getNowMs(deps);
        await enforceRateLimit(firestore, adminUid, 'adminRemoveLeaderboardEntry', { nowMs });

        const docPath = `${collectionName}/${docId}`;
        const snap = await firestore.getDocument(docPath);
        if (!snap.exists) {
            await _writeAuditLog(firestore, {
                adminUid,
                action: 'remove_leaderboard_entry',
                target: docPath,
                result: 'error',
                reason: 'Entry not found'
            }, deps);
            throw new BackendError('not-found', 'Leaderboard entry not found.', {
                publicMessage: 'Leaderboard entry not found.'
            });
        }

        await firestore.deleteDocument(docPath, { exists: true });
        await _writeAuditLog(firestore, {
            adminUid,
            action: 'remove_leaderboard_entry',
            target: docPath,
            result: 'success',
            reason
        }, deps);

        return {
            status: 200,
            body: { ok: true, removed: docPath }
        };
    });
}

/**
 * POST /api/adminSetUserBan
 * Prevents self-ban & banning another administrator.
 * Fails closed if Auth disable or refresh-token revocation fails —
 * never updates Firestore `banned: true` or returns success on failure.
 */
export async function handleAdminSetUserBan(request, env, _ctx, deps = {}) {
    return runWithErrorBoundary(async () => {
        const adminUid = await _requireAdmin(request, env, deps);
        const raw = await readJsonObject(request);
        const targetUid = typeof raw.targetUid === 'string' ? raw.targetUid.trim() : '';
        const banned = raw.banned === undefined ? true : Boolean(raw.banned);
        const reason = typeof raw.reason === 'string' ? raw.reason : '';

        if (!targetUid) {
            throw new BackendError('invalid-argument', 'Valid targetUid required.', {
                publicMessage: 'Valid targetUid required.'
            });
        }
        if (targetUid === adminUid) {
            throw new BackendError('failed-precondition', 'Administrators cannot ban their own account.', {
                publicMessage: 'Administrators cannot ban their own account.'
            });
        }

        const firestore = resolveFirestoreClient(env, deps);
        const nowMs = _getNowMs(deps);
        await enforceRateLimit(firestore, adminUid, 'adminSetUserBan', { nowMs });

        const projectId = deps.projectId || resolveProjectId(env);
        const authAdmin = resolveAuthAdminClient(env, projectId, deps);

        // Verify target exists & prevent banning another administrator.
        const targetUser = await authAdmin.getUser(targetUid);
        if (banned && targetUser.customClaims?.admin === true) {
            await _writeAuditLog(firestore, {
                adminUid,
                action: 'ban_user',
                target: `users/${targetUid}`,
                result: 'error',
                reason: 'Blocked attempt to ban another administrator'
            }, deps);
            throw new BackendError('failed-precondition', 'Cannot ban another administrator account.', {
                publicMessage: 'Cannot ban another administrator account.'
            });
        }

        // Disable/enable account first, then revoke refresh tokens (fail closed on ANY error).
        try {
            await authAdmin.setUserDisabled(targetUid, banned);
            if (banned) {
                await authAdmin.revokeRefreshTokens(targetUid, nowMs);
            }
        } catch (err) {
            await _writeAuditLog(firestore, {
                adminUid,
                action: banned ? 'ban_user' : 'unban_user',
                target: `users/${targetUid}`,
                result: 'error',
                reason: 'Auth Admin operation failed'
            }, deps).catch(() => {});
            throw err instanceof BackendError
                ? err
                : new BackendError('unavailable', 'Auth Admin ban operation failed.', {
                    publicMessage: 'Unable to update user account status.'
                });
        }

        // Only update Firestore ban flag after Auth disable & token revocation succeeded.
        await firestore.setDocument(`users/${targetUid}`, { banned }, { merge: true });
        await _writeAuditLog(firestore, {
            adminUid,
            action: banned ? 'ban_user' : 'unban_user',
            target: `users/${targetUid}`,
            result: 'success',
            reason
        }, deps);

        return {
            status: 200,
            body: {
                ok: true,
                targetUid,
                banned,
                tokensRevoked: banned
            }
        };
    });
}
