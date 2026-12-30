/* -------------------------------------------------------------
   SHOOTING SKY — Protected Admin Cloud Functions
   Every endpoint verifies `token.admin === true` via verifyAdminContext()
   and records an immutable entry in /adminLogs/{logId}.
   ------------------------------------------------------------- */

import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { verifyAdminContext, buildAuditLogEntry } from '../lib/adminAuth.js';
import { getCallableOptions, inspectAppCheckSignal } from '../lib/appCheckConfig.js';
import { enforceRateLimit } from '../lib/rateLimitStore.js';

function _requireAdmin(request, operation) {
    const appCheckSignal = inspectAppCheckSignal(request, operation);
    if (!appCheckSignal.verified) {
        console.info('[AppCheck:monitor]', JSON.stringify(appCheckSignal));
    }
    const check = verifyAdminContext(request.auth);
    if (!check.ok) {
        throw new HttpsError(check.code, check.message);
    }
    return check.adminUid;
}

async function _writeAuditLog(db, entry) {
    await db.collection('adminLogs').add({
        ...buildAuditLogEntry(entry),
        createdAt: FieldValue.serverTimestamp()
    });
}

const ALLOWED_LB_COLLECTIONS = new Set([
    'leaderboard',
    'leaderboard_time_attack',
    'leaderboard_challenge',
    'leaderboard_daily_seed'
]);

export const adminRemoveLeaderboardEntry = onCall(getCallableOptions({ maxInstances: 5 }), async (request) => {
    const adminUid = _requireAdmin(request, 'adminRemoveLeaderboardEntry');
    const { collectionName, docId, reason = '' } = request.data || {};
    if (!ALLOWED_LB_COLLECTIONS.has(collectionName) || typeof docId !== 'string' || !docId.trim()) {
        throw new HttpsError('invalid-argument', 'Valid leaderboard collectionName and docId required.');
    }

    const db = getFirestore();
    await enforceRateLimit(db, adminUid, 'adminRemoveLeaderboardEntry');
    const lbRef = db.collection(collectionName).doc(docId);
    const lbSnap = await lbRef.get();
    if (!lbSnap.exists) {
        await _writeAuditLog(db, {
            adminUid,
            action: 'remove_leaderboard_entry',
            target: `${collectionName}/${docId}`,
            result: 'error',
            reason: 'Entry not found'
        });
        throw new HttpsError('not-found', 'Leaderboard entry not found.');
    }
    await lbRef.delete();
    await _writeAuditLog(db, {
        adminUid,
        action: 'remove_leaderboard_entry',
        target: `${collectionName}/${docId}`,
        result: 'success',
        reason
    });
    return { ok: true, removed: `${collectionName}/${docId}` };
});

export const adminSetUserBan = onCall(getCallableOptions({ maxInstances: 5 }), async (request) => {
    const adminUid = _requireAdmin(request, 'adminSetUserBan');
    const { targetUid, banned = true, reason = '' } = request.data || {};
    if (typeof targetUid !== 'string' || !targetUid.trim()) {
        throw new HttpsError('invalid-argument', 'Valid targetUid required.');
    }
    if (targetUid === adminUid) {
        throw new HttpsError('failed-precondition', 'Administrators cannot ban their own account.');
    }

    const db = getFirestore();
    await enforceRateLimit(db, adminUid, 'adminSetUserBan');
    const isBanned = Boolean(banned);
    const auth = getAuth();

    // Prevent disabling another administrator account.
    const targetUser = await auth.getUser(targetUid);
    if (isBanned && targetUser.customClaims?.admin === true) {
        await _writeAuditLog(db, {
            adminUid,
            action: 'ban_user',
            target: `users/${targetUid}`,
            result: 'error',
            reason: 'Blocked attempt to ban another administrator'
        });
        throw new HttpsError('failed-precondition', 'Cannot ban another administrator account.');
    }

    await auth.updateUser(targetUid, { disabled: isBanned });
    if (isBanned) {
        await auth.revokeRefreshTokens(targetUid);
    }
    await db.collection('users').doc(targetUid).set({ banned: isBanned }, { merge: true });
    await _writeAuditLog(db, {
        adminUid,
        action: isBanned ? 'ban_user' : 'unban_user',
        target: `users/${targetUid}`,
        result: 'success',
        reason
    });
    return { ok: true, targetUid, banned: isBanned, tokensRevoked: isBanned };
});
