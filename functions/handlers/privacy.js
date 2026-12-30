/* -------------------------------------------------------------
   SHOOTING SKY — Trusted Privacy & Account Data Handlers
   Cloud Functions v2 (onCall) using Firebase Admin SDK.
   - `exportMyAccountData`: portable JSON export for the owner only.
   - `deleteMyAccount`: explicit confirmation + strictly UID-scoped
     deletion of Firestore records and Firebase Auth account.
   ------------------------------------------------------------- */

import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import {
    CONFIRM_DELETE_PHRASE,
    buildDeletionPlan,
    sanitizeUserDataExport
} from '../lib/accountPrivacy.js';
import { getCallableOptions, inspectAppCheckSignal } from '../lib/appCheckConfig.js';
import { enforceRateLimit } from '../lib/rateLimitStore.js';
import { COMMUNITY_EVENT_ID } from '../lib/communityGuard.js';

function _timestampMs(val) {
    if (!val) return 0;
    if (typeof val.toMillis === 'function') return val.toMillis();
    if (typeof val === 'number') return val;
    if (typeof val === 'string') {
        const parsed = Date.parse(val);
        return Number.isFinite(parsed) ? parsed : 0;
    }
    return 0;
}

export const exportMyAccountData = onCall(getCallableOptions({ maxInstances: 10 }), async (request) => {
    const appCheckSignal = inspectAppCheckSignal(request, 'exportMyAccountData');
    if (!appCheckSignal.verified) {
        console.info('[AppCheck:monitor]', JSON.stringify(appCheckSignal));
    }
    if (!request.auth?.uid) {
        throw new HttpsError('unauthenticated', 'Sign in required to export account data.');
    }
    const uid = request.auth.uid;
    const db = getFirestore();
    await enforceRateLimit(db, uid, 'exportMyAccountData');

    const userRef = db.collection('users').doc(uid);
    const [
        userSnap,
        runsSnap,
        statsSnap,
        fcSnap,
        sentSnap,
        recvSnap,
        frASnap,
        frBSnap
    ] = await Promise.all([
        userRef.get(),
        // Fetch without orderBy('completedAt') so legacy runs with only `playedAt` are included.
        userRef.collection('gameRuns').limit(500).get(),
        userRef.collection('gameStats').get(),
        db.collection('friendCodes').where('uid', '==', uid).get(),
        db.collection('friendRequests').where('senderUid', '==', uid).get(),
        db.collection('friendRequests').where('receiverUid', '==', uid).get(),
        db.collection('friendships').where('userA', '==', uid).get(),
        db.collection('friendships').where('userB', '==', uid).get()
    ]);

    const sortedRuns = runsSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => Math.max(_timestampMs(b.completedAt), _timestampMs(b.playedAt)) - Math.max(_timestampMs(a.completedAt), _timestampMs(a.playedAt)));

    return sanitizeUserDataExport(uid, userSnap.exists ? userSnap.data() : {}, {
        gameRuns: sortedRuns,
        gameStats: statsSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
        friendCodes: fcSnap.docs.map((d) => d.id),
        friends: [
            ...frASnap.docs.map((d) => ({ id: d.id, ...d.data() })),
            ...frBSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
        ],
        sentRequests: sentSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
        receivedRequests: recvSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
    });
});

export const deleteMyAccount = onCall(getCallableOptions({ maxInstances: 5 }), async (request) => {
    const appCheckSignal = inspectAppCheckSignal(request, 'deleteMyAccount');
    if (!appCheckSignal.verified) {
        console.info('[AppCheck:monitor]', JSON.stringify(appCheckSignal));
    }
    if (!request.auth?.uid) {
        throw new HttpsError('unauthenticated', 'Sign in required to delete your account.');
    }
    const uid = request.auth.uid;
    if (request.data?.confirmText !== CONFIRM_DELETE_PHRASE) {
        throw new HttpsError(
            'failed-precondition',
            `Confirmation required. Pass confirmText: "${CONFIRM_DELETE_PHRASE}".`
        );
    }

    const db = getFirestore();
    await enforceRateLimit(db, uid, 'deleteMyAccount');

    const userRef = db.collection('users').doc(uid);
    const [
        runsSnap,
        statsSnap,
        dailySnap,
        sentSnap,
        recvSnap,
        frASnap,
        frBSnap,
        sessSnap,
        rlSnap,
        fcSnap,
        contribSnap
    ] = await Promise.all([
        userRef.collection('gameRuns').get(),
        userRef.collection('gameStats').get(),
        db.collection('leaderboard_daily_seed').where('uid', '==', uid).get(),
        db.collection('friendRequests').where('senderUid', '==', uid).get(),
        db.collection('friendRequests').where('receiverUid', '==', uid).get(),
        db.collection('friendships').where('userA', '==', uid).get(),
        db.collection('friendships').where('userB', '==', uid).get(),
        db.collection('gameSessions').where('uid', '==', uid).get(),
        db.collection('rateLimits').where('uid', '==', uid).get(),
        db.collection('friendCodes').where('uid', '==', uid).get(),
        db.collection('community').doc(COMMUNITY_EVENT_ID).collection('contributions').where('uid', '==', uid).get()
    ]);

    const plan = buildDeletionPlan(uid, {
        gameRunIds: runsSnap.docs.map((d) => d.id),
        gameStatIds: statsSnap.docs.map((d) => d.id),
        dailySeedDocIds: dailySnap.docs.map((d) => d.id),
        rateLimitDocIds: rlSnap.docs.map((d) => d.id),
        friendRequests: [
            ...sentSnap.docs.map((d) => ({ id: d.id, senderUid: d.data().senderUid, receiverUid: d.data().receiverUid })),
            ...recvSnap.docs.map((d) => ({ id: d.id, senderUid: d.data().senderUid, receiverUid: d.data().receiverUid }))
        ],
        friendships: [
            ...frASnap.docs.map((d) => ({ id: d.id, userA: d.data().userA, userB: d.data().userB })),
            ...frBSnap.docs.map((d) => ({ id: d.id, userA: d.data().userA, userB: d.data().userB }))
        ],
        gameSessions: sessSnap.docs.map((d) => ({ id: d.id, uid: d.data().uid })),
        friendCodes: fcSnap.docs.map((d) => ({ id: d.id, uid: d.data().uid })),
        communityContributions: contribSnap.docs.map((d) => ({ id: d.id, uid: d.data().uid, eventId: COMMUNITY_EVENT_ID }))
    });

    // Deduplicate paths and delete in safe chunks (<= 400 ops per batch)
    const uniquePaths = Array.from(new Set(plan.deletePaths));
    for (let i = 0; i < uniquePaths.length; i += 400) {
        const batch = db.batch();
        uniquePaths.slice(i, i + 400).forEach((p) => {
            batch.delete(db.doc(p));
        });
        await batch.commit();
    }

    // Minimal anonymized audit record (no email/displayName/PII stored)
    await db.collection('adminLogs').add({
        adminUid: 'self-service',
        action: 'account_deleted',
        target: 'users/[deleted]',
        deletedDocCount: uniquePaths.length,
        rejectedCount: plan.rejected.length,
        result: 'success',
        createdAt: FieldValue.serverTimestamp()
    });

    // Delete Firebase Authentication account last
    await getAuth().deleteUser(uid);

    return {
        ok: true,
        deletedDocs: uniquePaths.length,
        authDeleted: true,
        preserveAnonymizedCommunityTotals: true
    };
});
