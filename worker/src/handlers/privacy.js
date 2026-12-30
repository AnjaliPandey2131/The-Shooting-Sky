/* -------------------------------------------------------------
   SHOOTING SKY — Cloudflare Worker Privacy & Account Data Handlers
   Implements:
     - POST /api/exportMyAccountData
     - POST /api/deleteMyAccount

   Directly reuses functions/lib/accountPrivacy.js and
   functions/lib/communityGuard.js. Strictly derives UID from the
   verified Firebase ID token — never accepts a client target UID.
   ------------------------------------------------------------- */

import {
    CONFIRM_DELETE_PHRASE,
    buildDeletionPlan,
    sanitizeUserDataExport
} from '../../../functions/lib/accountPrivacy.js';
import { COMMUNITY_EVENT_ID } from '../../../functions/lib/communityGuard.js';
import { resolveAuthAdminClient } from '../auth/firebaseAuthAdmin.js';
import { buildFirestoreWrite } from '../firestore/restClient.js';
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

const DELETE_CHUNK_SIZE = 400;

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

function _timestampMs(val) {
    if (!val) return 0;
    if (val instanceof Date) return val.getTime();
    if (typeof val.toMillis === 'function') return val.toMillis();
    if (typeof val === 'number') return val;
    if (typeof val === 'string') {
        const parsed = Date.parse(val);
        return Number.isFinite(parsed) ? parsed : 0;
    }
    return 0;
}

function _eqFilter(fieldPath, stringValue) {
    return {
        fieldFilter: {
            field: { fieldPath },
            op: 'EQUAL',
            value: { stringValue }
        }
    };
}

/**
 * POST /api/exportMyAccountData
 * Returns ONLY the authenticated owner's sanitized account data.
 */
export async function handleExportMyAccountData(request, env, _ctx, deps = {}) {
    return runWithErrorBoundary(async () => {
        const { uid } = await requireAuthenticatedUser(request, env, deps);
        const firestore = resolveFirestoreClient(env, deps);
        const nowMs = _getNowMs(deps);
        await enforceRateLimit(firestore, uid, 'exportMyAccountData', { nowMs });

        const [
            userSnap,
            runsRows,
            statsRows,
            fcRows,
            sentRows,
            recvRows,
            frARows,
            frBRows
        ] = await Promise.all([
            firestore.getDocument(`users/${uid}`),
            firestore.runQuery(`users/${uid}`, { from: [{ collectionId: 'gameRuns' }], limit: 500 }),
            firestore.runQuery(`users/${uid}`, { from: [{ collectionId: 'gameStats' }] }),
            firestore.runQuery('', { from: [{ collectionId: 'friendCodes' }], where: _eqFilter('uid', uid) }),
            firestore.runQuery('', { from: [{ collectionId: 'friendRequests' }], where: _eqFilter('senderUid', uid) }),
            firestore.runQuery('', { from: [{ collectionId: 'friendRequests' }], where: _eqFilter('receiverUid', uid) }),
            firestore.runQuery('', { from: [{ collectionId: 'friendships' }], where: _eqFilter('userA', uid) }),
            firestore.runQuery('', { from: [{ collectionId: 'friendships' }], where: _eqFilter('userB', uid) })
        ]);

        const sortedRuns = runsRows
            .map((d) => ({ id: d.id, ...(d.data || {}) }))
            .sort((a, b) =>
                Math.max(_timestampMs(b.completedAt), _timestampMs(b.playedAt)) -
                Math.max(_timestampMs(a.completedAt), _timestampMs(a.playedAt))
            );

        const payload = sanitizeUserDataExport(
            uid,
            userSnap.exists && userSnap.data ? userSnap.data : {},
            {
                gameRuns: sortedRuns,
                gameStats: statsRows.map((d) => ({ id: d.id, ...(d.data || {}) })),
                friendCodes: fcRows.map((d) => d.id),
                friends: [
                    ...frARows.map((d) => ({ id: d.id, ...(d.data || {}) })),
                    ...frBRows.map((d) => ({ id: d.id, ...(d.data || {}) }))
                ],
                sentRequests: sentRows.map((d) => ({ id: d.id, ...(d.data || {}) })),
                receivedRequests: recvRows.map((d) => ({ id: d.id, ...(d.data || {}) }))
            }
        );

        return {
            status: 200,
            body: {
                ok: true,
                ...payload
            }
        };
    });
}

/**
 * POST /api/deleteMyAccount
 * Deletes strictly UID-scoped Firestore docs in safe atomic chunks (<= 400 writes),
 * preserves shared community aggregate totals, records anonymized audit entry,
 * and deletes the Firebase Auth account LAST (failing closed if Auth deletion fails).
 * Retrying after a partial failure is safe & idempotent (deletes omit exists:true).
 */
export async function handleDeleteMyAccount(request, env, _ctx, deps = {}) {
    return runWithErrorBoundary(async () => {
        const { uid } = await requireAuthenticatedUser(request, env, deps);
        const raw = await readJsonObject(request);
        if (raw.confirmText !== CONFIRM_DELETE_PHRASE) {
            throw new BackendError(
                'failed-precondition',
                `Confirmation required. Pass confirmText: "${CONFIRM_DELETE_PHRASE}".`,
                { publicMessage: `Confirmation required. Pass confirmText: "${CONFIRM_DELETE_PHRASE}".` }
            );
        }

        const firestore = resolveFirestoreClient(env, deps);
        const projectId = deps.projectId || resolveProjectId(env);
        const databaseId = env?.FIRESTORE_DATABASE_ID || '(default)';
        const nowMs = _getNowMs(deps);
        await enforceRateLimit(firestore, uid, 'deleteMyAccount', { nowMs });

        const [
            runsRows,
            statsRows,
            dailyRows,
            sentRows,
            recvRows,
            frARows,
            frBRows,
            sessRows,
            rlRows,
            fcRows,
            contribRows
        ] = await Promise.all([
            firestore.runQuery(`users/${uid}`, { from: [{ collectionId: 'gameRuns' }] }),
            firestore.runQuery(`users/${uid}`, { from: [{ collectionId: 'gameStats' }] }),
            firestore.runQuery('', { from: [{ collectionId: 'leaderboard_daily_seed' }], where: _eqFilter('uid', uid) }),
            firestore.runQuery('', { from: [{ collectionId: 'friendRequests' }], where: _eqFilter('senderUid', uid) }),
            firestore.runQuery('', { from: [{ collectionId: 'friendRequests' }], where: _eqFilter('receiverUid', uid) }),
            firestore.runQuery('', { from: [{ collectionId: 'friendships' }], where: _eqFilter('userA', uid) }),
            firestore.runQuery('', { from: [{ collectionId: 'friendships' }], where: _eqFilter('userB', uid) }),
            firestore.runQuery('', { from: [{ collectionId: 'gameSessions' }], where: _eqFilter('uid', uid) }),
            firestore.runQuery('', { from: [{ collectionId: 'rateLimits' }], where: _eqFilter('uid', uid) }),
            firestore.runQuery('', { from: [{ collectionId: 'friendCodes' }], where: _eqFilter('uid', uid) }),
            firestore.runQuery(`community/${COMMUNITY_EVENT_ID}`, { from: [{ collectionId: 'contributions' }], where: _eqFilter('uid', uid) })
        ]);

        const plan = buildDeletionPlan(uid, {
            gameRunIds: runsRows.map((d) => d.id),
            gameStatIds: statsRows.map((d) => d.id),
            dailySeedDocIds: dailyRows.map((d) => d.id),
            rateLimitDocIds: rlRows.map((d) => d.id),
            friendRequests: [
                ...sentRows.map((d) => ({ id: d.id, senderUid: d.data?.senderUid, receiverUid: d.data?.receiverUid })),
                ...recvRows.map((d) => ({ id: d.id, senderUid: d.data?.senderUid, receiverUid: d.data?.receiverUid }))
            ],
            friendships: [
                ...frARows.map((d) => ({ id: d.id, userA: d.data?.userA, userB: d.data?.userB })),
                ...frBRows.map((d) => ({ id: d.id, userA: d.data?.userA, userB: d.data?.userB }))
            ],
            gameSessions: sessRows.map((d) => ({ id: d.id, uid: d.data?.uid })),
            friendCodes: fcRows.map((d) => ({ id: d.id, uid: d.data?.uid })),
            communityContributions: contribRows.map((d) => ({ id: d.id, uid: d.data?.uid, eventId: COMMUNITY_EVENT_ID }))
        });

        const uniquePaths = Array.from(new Set(plan.deletePaths))
            // Keep the active deleteMyAccount rate-limit bucket during chunked deletion
            // so retries cannot bypass the 2/60s limiter.
            .filter((p) => p !== `rateLimits/${uid}_deleteMyAccount`);

        // Chunked atomic batch commits (each chunk <= 400 writes; idempotent on retry).
        for (let i = 0; i < uniquePaths.length; i += DELETE_CHUNK_SIZE) {
            const chunk = uniquePaths.slice(i, i + DELETE_CHUNK_SIZE);
            const writes = chunk.map((p) => buildFirestoreWrite('delete', projectId, p, null, { databaseId }));
            await firestore.commitWrites(writes);
        }

        // Delete Firebase Authentication account LAST (fail closed if deletion fails!).
        const authAdmin = resolveAuthAdminClient(env, projectId, deps);
        try {
            await authAdmin.deleteUser(uid);
        } catch (err) {
            throw err instanceof BackendError
                ? err
                : new BackendError('unavailable', 'Auth Admin account deletion failed.', {
                    publicMessage: 'Unable to complete account deletion right now. Please retry.'
                });
        }

        // Minimal anonymized audit record (no email/displayName/PII stored)
        await firestore.createDocument(`adminLogs/${_newLogId(deps)}`, {
            adminUid: 'self-service',
            action: 'account_deleted',
            target: 'users/[deleted]',
            deletedDocCount: uniquePaths.length,
            rejectedCount: plan.rejected.length,
            result: 'success',
            createdAt: serverTimestamp()
        });

        return {
            status: 200,
            body: {
                ok: true,
                deletedDocs: uniquePaths.length,
                authDeleted: true,
                preserveAnonymizedCommunityTotals: true
            }
        };
    });
}
