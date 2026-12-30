/* -------------------------------------------------------------
   SHOOTING SKY — Cloudflare Worker Social / Friendship Handlers
   Implements:
     - POST /api/sendFriendRequest
     - POST /api/acceptFriendRequest
     - POST /api/declineFriendRequest
     - POST /api/cancelFriendRequest
     - POST /api/removeFriend
     - POST /api/assignFriendId
     - POST /api/lookupFriendByCode

   Directly reuses functions/lib/socialGuard.js,
   functions/config/gameRules.js, and worker/src/lib/rateLimitStore.js.
   Preserves exact Firestore schemas & transaction boundaries from
   functions/handlers/social.js (using Web Crypto CSPRNG).
   ------------------------------------------------------------- */

import { getTodayKey } from '../../../functions/config/gameRules.js';
import {
    FRIEND_LIMITS,
    normalizeFriendCode,
    isValidFriendCode,
    getPairId,
    validateFriendRequestCreation,
    validateFriendAccept
} from '../../../functions/lib/socialGuard.js';
import { serverTimestamp } from '../firestore/codec.js';
import { BackendError } from '../lib/errors.js';
import { enforceRateLimit } from '../lib/rateLimitStore.js';
import {
    requireAuthenticatedUser,
    readJsonObject,
    resolveFirestoreClient,
    runWithErrorBoundary
} from '../lib/requestContext.js';

function _getNowMs(deps = {}) {
    return typeof deps.nowMs === 'function'
        ? deps.nowMs()
        : (Number.isFinite(deps.nowMs) ? deps.nowMs : Date.now());
}

function _generateCandidateFriendCode(displayName = '', deps = {}) {
    if (typeof deps.generateCandidateCode === 'function') {
        const custom = deps.generateCandidateCode(displayName);
        if (typeof custom === 'string' && custom.trim()) return custom.trim();
    }
    const cleanName = String(displayName || '')
        .replace(/[^a-zA-Z0-9]/g, '')
        .toUpperCase()
        .slice(0, 4)
        .padEnd(4, 'X');
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    const suffix = buf[0].toString(36).toUpperCase().padStart(4, '0').slice(-4);
    return `SS-${cleanName}${suffix}`;
}

/**
 * POST /api/sendFriendRequest
 */
export async function handleSendFriendRequest(request, env, _ctx, deps = {}) {
    return runWithErrorBoundary(async () => {
        const { uid: senderUid } = await requireAuthenticatedUser(request, env, deps);
        const raw = await readJsonObject(request);
        const receiverUid = typeof raw.receiverUid === 'string' ? raw.receiverUid.trim() : '';
        if (!receiverUid) {
            throw new BackendError('invalid-argument', 'Missing receiverUid.', {
                publicMessage: 'Missing target player identifier.'
            });
        }

        const firestore = resolveFirestoreClient(env, deps);
        const nowMs = _getNowMs(deps);
        await enforceRateLimit(firestore, senderUid, 'sendFriendRequest', { nowMs });

        const pairId = getPairId(senderUid, receiverUid);
        const requestId = `${senderUid}_${receiverUid}`;
        const reverseId = `${receiverUid}_${senderUid}`;
        const today = getTodayKey(new Date(nowMs));

        const senderUserPath = `users/${senderUid}`;
        const receiverUserPath = `users/${receiverUid}`;
        const senderPubPath = `publicProfiles/${senderUid}`;
        const receiverPubPath = `publicProfiles/${receiverUid}`;
        const friendshipPath = `friendships/${pairId}`;
        const reqPath = `friendRequests/${requestId}`;
        const revPath = `friendRequests/${reverseId}`;
        const dailyPath = `rateLimits/${senderUid}_friendReq_${today}`;

        const result = await firestore.runTransaction(async (tx) => {
            const [senderUserSnap, receiverUserSnap, senderSnap, receiverSnap, frSnap, reqSnap, revSnap, dailySnap] =
                await Promise.all([
                    tx.get(senderUserPath),
                    tx.get(receiverUserPath),
                    tx.get(senderPubPath),
                    tx.get(receiverPubPath),
                    tx.get(friendshipPath),
                    tx.get(reqPath),
                    tx.get(revPath),
                    tx.get(dailyPath)
                ]);

            // Authoritative banned-user checks (never expose private account status)
            if (senderUserSnap.exists && senderUserSnap.data?.banned === true) {
                throw new BackendError('permission-denied', 'Your account is restricted from sending friend requests.', {
                    publicMessage: 'Your account is restricted from sending friend requests.'
                });
            }
            if (!receiverSnap.exists) {
                throw new BackendError('not-found', 'Target player profile not found.', {
                    publicMessage: 'Target player not found.'
                });
            }
            if (receiverUserSnap.exists && receiverUserSnap.data?.banned === true) {
                throw new BackendError('failed-precondition', 'Unable to send friend request to this player.', {
                    publicMessage: 'Unable to send friend request to this player.'
                });
            }

            const dailyCount = dailySnap.exists ? Number(dailySnap.data?.count || 0) : 0;
            const check = validateFriendRequestCreation({
                senderUid,
                receiverUid,
                existingFriendship: frSnap.exists,
                existingRequest: reqSnap.exists ? reqSnap.data : null,
                reverseRequest: revSnap.exists ? revSnap.data : null,
                dailyCount,
                nowMs
            });
            if (!check.ok) {
                throw new BackendError(check.code, check.message, { publicMessage: check.message });
            }

            const senderPub = senderSnap.exists && senderSnap.data ? senderSnap.data : {};
            const receiverPub = receiverSnap.data || {};
            const reqPayload = {
                requestId: check.requestId,
                senderUid,
                receiverUid,
                senderName: String(senderPub.displayName || 'Space Traveller').slice(0, 32),
                senderFriendId: String(senderPub.friendId || ''),
                receiverName: String(receiverPub.displayName || 'Space Traveller').slice(0, 32),
                receiverFriendId: String(receiverPub.friendId || ''),
                status: 'pending',
                updatedAtMs: nowMs,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp()
            };

            // Use create-only precondition when doc does not exist (blocks concurrent duplicate creation).
            if (reqSnap.exists) {
                tx.set(reqPath, reqPayload);
            } else {
                tx.create(reqPath, reqPayload);
            }

            tx.set(dailyPath, {
                uid: senderUid,
                operation: 'friendReqDaily',
                day: today,
                count: dailyCount + 1,
                limit: FRIEND_LIMITS.REQUEST_MAX_PER_DAY,
                updatedAt: serverTimestamp()
            }, { merge: true });

            return {
                requestId: check.requestId,
                friendshipId: check.friendshipId,
                status: 'pending'
            };
        });

        return { status: 200, body: { ok: true, ...result } };
    });
}

/**
 * POST /api/acceptFriendRequest
 */
export async function handleAcceptFriendRequest(request, env, _ctx, deps = {}) {
    return runWithErrorBoundary(async () => {
        const { uid: actorUid } = await requireAuthenticatedUser(request, env, deps);
        const raw = await readJsonObject(request);
        const requestId = typeof raw.requestId === 'string' ? raw.requestId.trim() : '';
        if (!requestId) {
            throw new BackendError('invalid-argument', 'Missing requestId.', {
                publicMessage: 'Missing friend request identifier.'
            });
        }

        const firestore = resolveFirestoreClient(env, deps);
        const nowMs = _getNowMs(deps);
        await enforceRateLimit(firestore, actorUid, 'acceptFriendRequest', { nowMs });

        const reqPath = `friendRequests/${requestId}`;
        const result = await firestore.runTransaction(async (tx) => {
            const reqSnap = await tx.get(reqPath);
            const reqDoc = reqSnap.exists ? reqSnap.data : null;
            const check = validateFriendAccept({ actorUid, requestDoc: reqDoc });
            if (!check.ok) {
                throw new BackendError(check.code, check.message, { publicMessage: check.message });
            }

            const friendshipPath = `friendships/${check.friendshipId}`;
            const existingFrSnap = await tx.get(friendshipPath);
            if (!existingFrSnap.exists) {
                tx.create(friendshipPath, {
                    friendshipId: check.friendshipId,
                    users: check.users,
                    userA: check.userA,
                    userB: check.userB,
                    requestId,
                    status: 'accepted',
                    createdAt: serverTimestamp()
                });
            }

            tx.update(reqPath, {
                status: 'accepted',
                updatedAtMs: nowMs,
                updatedAt: serverTimestamp()
            });

            return { friendshipId: check.friendshipId, users: check.users };
        });

        return { status: 200, body: { ok: true, ...result } };
    });
}

/**
 * POST /api/declineFriendRequest
 */
export async function handleDeclineFriendRequest(request, env, _ctx, deps = {}) {
    return runWithErrorBoundary(async () => {
        const { uid: actorUid } = await requireAuthenticatedUser(request, env, deps);
        const raw = await readJsonObject(request);
        const requestId = typeof raw.requestId === 'string' ? raw.requestId.trim() : '';
        if (!requestId) {
            throw new BackendError('invalid-argument', 'Missing requestId.', {
                publicMessage: 'Missing friend request identifier.'
            });
        }

        const firestore = resolveFirestoreClient(env, deps);
        const nowMs = _getNowMs(deps);
        await enforceRateLimit(firestore, actorUid, 'declineFriendRequest', { nowMs });

        const reqPath = `friendRequests/${requestId}`;
        const result = await firestore.runTransaction(async (tx) => {
            const reqSnap = await tx.get(reqPath);
            if (!reqSnap.exists) {
                throw new BackendError('not-found', 'Friend request not found.', {
                    publicMessage: 'Friend request not found.'
                });
            }
            const reqDoc = reqSnap.data || {};
            if (reqDoc.receiverUid !== actorUid) {
                throw new BackendError('permission-denied', 'Only the receiver can decline this request.', {
                    publicMessage: 'Only the receiver can decline this request.'
                });
            }
            if (reqDoc.status !== 'pending') {
                throw new BackendError('failed-precondition', 'Only pending requests can be declined.', {
                    publicMessage: 'Only pending requests can be declined.'
                });
            }

            tx.update(reqPath, {
                status: 'declined',
                updatedAtMs: nowMs,
                updatedAt: serverTimestamp()
            });

            return { requestId, status: 'declined' };
        });

        return { status: 200, body: { ok: true, ...result } };
    });
}

/**
 * POST /api/cancelFriendRequest
 */
export async function handleCancelFriendRequest(request, env, _ctx, deps = {}) {
    return runWithErrorBoundary(async () => {
        const { uid: actorUid } = await requireAuthenticatedUser(request, env, deps);
        const raw = await readJsonObject(request);
        const requestId = typeof raw.requestId === 'string' ? raw.requestId.trim() : '';
        if (!requestId) {
            throw new BackendError('invalid-argument', 'Missing requestId.', {
                publicMessage: 'Missing friend request identifier.'
            });
        }

        const firestore = resolveFirestoreClient(env, deps);
        const nowMs = _getNowMs(deps);
        await enforceRateLimit(firestore, actorUid, 'cancelFriendRequest', { nowMs });

        const reqPath = `friendRequests/${requestId}`;
        const result = await firestore.runTransaction(async (tx) => {
            const reqSnap = await tx.get(reqPath);
            if (!reqSnap.exists) {
                throw new BackendError('not-found', 'Friend request not found.', {
                    publicMessage: 'Friend request not found.'
                });
            }
            const reqDoc = reqSnap.data || {};
            if (reqDoc.senderUid !== actorUid) {
                throw new BackendError('permission-denied', 'Only the sender can cancel this request.', {
                    publicMessage: 'Only the sender can cancel this request.'
                });
            }
            if (reqDoc.status !== 'pending') {
                throw new BackendError('failed-precondition', 'Only pending requests can be cancelled.', {
                    publicMessage: 'Only pending requests can be cancelled.'
                });
            }

            tx.delete(reqPath, { exists: true });
            return { requestId, status: 'cancelled' };
        });

        return { status: 200, body: { ok: true, ...result } };
    });
}

/**
 * POST /api/removeFriend
 */
export async function handleRemoveFriend(request, env, _ctx, deps = {}) {
    return runWithErrorBoundary(async () => {
        const { uid: actorUid } = await requireAuthenticatedUser(request, env, deps);
        const raw = await readJsonObject(request);
        const partnerUid = typeof raw.partnerUid === 'string' ? raw.partnerUid.trim() : '';
        if (!partnerUid || partnerUid === actorUid) {
            throw new BackendError('invalid-argument', 'Valid partnerUid required.', {
                publicMessage: 'Valid friend identifier required.'
            });
        }

        const firestore = resolveFirestoreClient(env, deps);
        const nowMs = _getNowMs(deps);
        await enforceRateLimit(firestore, actorUid, 'removeFriend', { nowMs });

        const pairId = getPairId(actorUid, partnerUid);
        const friendshipPath = `friendships/${pairId}`;

        const result = await firestore.runTransaction(async (tx) => {
            const snap = await tx.get(friendshipPath);
            if (!snap.exists) {
                throw new BackendError('not-found', 'Friendship not found.', {
                    publicMessage: 'Friendship not found.'
                });
            }
            const doc = snap.data || {};
            const isParticipant = doc.userA === actorUid || doc.userB === actorUid ||
                (Array.isArray(doc.users) && doc.users.includes(actorUid));
            if (!isParticipant) {
                throw new BackendError('permission-denied', 'You are not part of this friendship.', {
                    publicMessage: 'Permission denied.'
                });
            }

            tx.delete(friendshipPath, { exists: true });
            return { friendshipId: pairId, removed: true };
        });

        return { status: 200, body: { ok: true, ...result } };
    });
}

/**
 * POST /api/assignFriendId
 * Preserves existing valid Friend ID or allocates a unique SS-* code using
 * create-only semantics on `friendCodes/{code}`.
 */
export async function handleAssignFriendId(request, env, _ctx, deps = {}) {
    return runWithErrorBoundary(async () => {
        const { uid } = await requireAuthenticatedUser(request, env, deps);
        const firestore = resolveFirestoreClient(env, deps);
        const nowMs = _getNowMs(deps);
        await enforceRateLimit(firestore, uid, 'assignFriendId', { nowMs });

        const userPath = `users/${uid}`;
        const pubPath = `publicProfiles/${uid}`;
        const MAX_ATTEMPTS = 8;

        // Pre-generate candidate codes strictly outside the transaction retry callback.
        const prebuiltCandidates = [];
        for (let i = 0; i < MAX_ATTEMPTS; i++) {
            prebuiltCandidates.push(null); // resolved per displayName once read (deterministic if deps.generateCandidateCode injected)
        }

        const result = await firestore.runTransaction(async (tx) => {
            const [userSnap, pubSnap] = await Promise.all([
                tx.get(userPath),
                tx.get(pubPath)
            ]);
            if (!userSnap.exists) {
                throw new BackendError('not-found', 'Player profile not found.', {
                    publicMessage: 'Player profile not found.'
                });
            }
            const userData = userSnap.data || {};
            const pubData = pubSnap.exists && pubSnap.data ? pubSnap.data : {};

            const existingRaw = userData.friendId || pubData.friendId || '';
            const existingCode = normalizeFriendCode(existingRaw);
            if (existingCode && isValidFriendCode(existingCode)) {
                const idxPath = `friendCodes/${existingCode}`;
                const idxSnap = await tx.get(idxPath);
                if (!idxSnap.exists || idxSnap.data?.uid === uid) {
                    if (!idxSnap.exists) {
                        tx.create(idxPath, {
                            uid,
                            friendId: existingCode,
                            createdAt: serverTimestamp()
                        });
                    }
                    if (userData.friendId !== existingCode) {
                        tx.update(userPath, { friendId: existingCode });
                    }
                    if (pubData.friendId !== existingCode) {
                        tx.set(pubPath, { uid, friendId: existingCode, updatedAt: serverTimestamp() }, { merge: true });
                    }
                    return { friendId: existingCode, preserved: true };
                }
            }

            // Generate candidate codes (keeping unique set across retry attempts)
            const nameSeed = userData.displayName || pubData.displayName || '';
            const candidates = [];
            for (let i = 0; i < MAX_ATTEMPTS; i++) {
                if (!prebuiltCandidates[i]) {
                    prebuiltCandidates[i] = _generateCandidateFriendCode(nameSeed, deps);
                }
                const c = prebuiltCandidates[i];
                if (!candidates.includes(c)) candidates.push(c);
            }

            const idxPaths = candidates.map((c) => `friendCodes/${c}`);
            const idxSnaps = await Promise.all(idxPaths.map((p) => tx.get(p)));
            const freeIdx = idxSnaps.findIndex((s) => !s.exists);
            if (freeIdx === -1) {
                throw new BackendError('aborted', 'Unable to allocate unique Friend ID. Please retry.', {
                    publicMessage: 'Unable to allocate unique Friend ID. Please retry.'
                });
            }

            const assignedCode = candidates[freeIdx];
            tx.create(idxPaths[freeIdx], {
                uid,
                friendId: assignedCode,
                createdAt: serverTimestamp()
            });
            tx.update(userPath, { friendId: assignedCode, updatedAt: serverTimestamp() });
            tx.set(pubPath, {
                uid,
                displayName: String(userData.displayName || pubData.displayName || 'Space Traveller').slice(0, 32),
                photoURL: String(userData.photoURL || pubData.photoURL || ''),
                friendId: assignedCode,
                currentLevel: Math.max(1, Number(userData.level || pubData.currentLevel || 1)),
                updatedAt: serverTimestamp()
            }, { merge: true });

            return { friendId: assignedCode, preserved: false };
        });

        return { status: 200, body: { ok: true, ...result } };
    });
}

/**
 * POST /api/lookupFriendByCode
 * Rate-limited Friend ID lookup returning ONLY minimum public fields.
 * Hides banned accounts identically to missing accounts (no enumeration).
 */
export async function handleLookupFriendByCode(request, env, _ctx, deps = {}) {
    return runWithErrorBoundary(async () => {
        const { uid: callerUid } = await requireAuthenticatedUser(request, env, deps);
        const raw = await readJsonObject(request);
        const code = normalizeFriendCode(raw.friendId || '');
        if (!code || !isValidFriendCode(code)) {
            throw new BackendError('invalid-argument', 'Invalid Friend ID format. Example: SS-ANJALI82', {
                publicMessage: 'Invalid Friend ID format. Example: SS-ANJALI82'
            });
        }

        const firestore = resolveFirestoreClient(env, deps);
        const nowMs = _getNowMs(deps);
        await enforceRateLimit(firestore, callerUid, 'lookupFriendByCode', { nowMs });

        // 1. Check authoritative uniqueness index first
        let targetUid = null;
        let pub = null;

        const idxSnap = await firestore.getDocument(`friendCodes/${code}`);
        if (idxSnap.exists && typeof idxSnap.data?.uid === 'string') {
            targetUid = idxSnap.data.uid;
            const pubSnap = await firestore.getDocument(`publicProfiles/${targetUid}`);
            if (pubSnap.exists) pub = pubSnap.data;
        } else {
            // 2. Legacy fallback on publicProfiles.friendId
            const pubRows = await firestore.runQuery('', {
                from: [{ collectionId: 'publicProfiles' }],
                where: {
                    fieldFilter: {
                        field: { fieldPath: 'friendId' },
                        op: 'EQUAL',
                        value: { stringValue: code }
                    }
                },
                limit: 1
            });
            if (pubRows.length > 0) {
                pub = pubRows[0].data || {};
                targetUid = pub.uid || pubRows[0].id;
            } else {
                // 3. Legacy fallback on friendProfiles.friendCode
                const legacyRows = await firestore.runQuery('', {
                    from: [{ collectionId: 'friendProfiles' }],
                    where: {
                        fieldFilter: {
                            field: { fieldPath: 'friendCode' },
                            op: 'EQUAL',
                            value: { stringValue: code }
                        }
                    },
                    limit: 1
                });
                if (legacyRows.length > 0) {
                    const d = legacyRows[0].data || {};
                    targetUid = d.uid || legacyRows[0].id;
                    pub = {
                        uid: targetUid,
                        displayName: d.displayName,
                        photoURL: '',
                        friendId: d.friendCode,
                        currentLevel: d.level || 1,
                        bestClassicScore: d.bestScore || 0
                    };
                }
            }
        }

        if (!targetUid || !pub) {
            throw new BackendError('not-found', 'No player found with this Friend ID.', {
                publicMessage: 'No player found with this Friend ID.'
            });
        }

        // Hide banned accounts identically to missing accounts (no account enumeration)
        const userSnap = await firestore.getDocument(`users/${targetUid}`);
        if (userSnap.exists && userSnap.data?.banned === true) {
            throw new BackendError('not-found', 'No player found with this Friend ID.', {
                publicMessage: 'No player found with this Friend ID.'
            });
        }

        return {
            status: 200,
            body: {
                ok: true,
                uid: targetUid,
                displayName: String(pub.displayName || 'Space Traveller').slice(0, 32),
                photoURL: typeof pub.photoURL === 'string' ? pub.photoURL : '',
                friendId: String(pub.friendId || code),
                currentLevel: Math.max(1, Number(pub.currentLevel || 1)),
                bestClassicScore: Math.max(0, Number(pub.bestClassicScore || 0))
            }
        };
    });
}
