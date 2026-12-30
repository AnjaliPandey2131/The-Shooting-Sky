/* -------------------------------------------------------------
   SHOOTING SKY — Trusted Social / Friendship Cloud Functions
   Wires functions/lib/socialGuard.js into atomic transactions.
   Preserves existing doc IDs:
     - friendRequests/{senderUid}_{receiverUid}
     - friendships/{sortedPairId}
   ------------------------------------------------------------- */

import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { randomBytes } from 'node:crypto';
import { getTodayKey } from '../config/gameRules.js';
import {
    FRIEND_LIMITS,
    normalizeFriendCode,
    isValidFriendCode,
    getPairId,
    validateFriendRequestCreation,
    validateFriendAccept
} from '../lib/socialGuard.js';
import { getCallableOptions, inspectAppCheckSignal } from '../lib/appCheckConfig.js';
import { enforceRateLimit } from '../lib/rateLimitStore.js';

function _requireAuth(request, operation) {
    const signal = inspectAppCheckSignal(request, operation);
    if (!signal.verified) {
        console.info('[AppCheck:monitor]', JSON.stringify(signal));
    }
    if (!request.auth?.uid) {
        throw new HttpsError('unauthenticated', 'Sign in required.');
    }
    return request.auth.uid;
}

export const sendFriendRequest = onCall(getCallableOptions({ maxInstances: 10 }), async (request) => {
    const senderUid = _requireAuth(request, 'sendFriendRequest');
    const receiverUid = typeof request.data?.receiverUid === 'string' ? request.data.receiverUid.trim() : '';
    if (!receiverUid) {
        throw new HttpsError('invalid-argument', 'Missing receiverUid.');
    }

    const db = getFirestore();
    await enforceRateLimit(db, senderUid, 'sendFriendRequest');

    const pairId = getPairId(senderUid, receiverUid);
    const requestId = `${senderUid}_${receiverUid}`;
    const reverseId = `${receiverUid}_${senderUid}`;
    const today = getTodayKey();

    const senderUserRef = db.collection('users').doc(senderUid);
    const receiverUserRef = db.collection('users').doc(receiverUid);
    const senderPubRef = db.collection('publicProfiles').doc(senderUid);
    const receiverPubRef = db.collection('publicProfiles').doc(receiverUid);
    const friendshipRef = db.collection('friendships').doc(pairId);
    const reqRef = db.collection('friendRequests').doc(requestId);
    const revRef = db.collection('friendRequests').doc(reverseId);
    const dailyRef = db.collection('rateLimits').doc(`${senderUid}_friendReq_${today}`);

    return db.runTransaction(async (tx) => {
        const [senderUserSnap, receiverUserSnap, senderSnap, receiverSnap, frSnap, reqSnap, revSnap, dailySnap] = await Promise.all([
            tx.get(senderUserRef),
            tx.get(receiverUserRef),
            tx.get(senderPubRef),
            tx.get(receiverPubRef),
            tx.get(friendshipRef),
            tx.get(reqRef),
            tx.get(revRef),
            tx.get(dailyRef)
        ]);

        // Authoritative banned-user checks (never expose private account status)
        if (senderUserSnap.exists && senderUserSnap.data().banned === true) {
            throw new HttpsError('permission-denied', 'Your account is restricted from sending friend requests.');
        }
        if (!receiverSnap.exists) {
            throw new HttpsError('not-found', 'Target player profile not found.');
        }
        if (receiverUserSnap.exists && receiverUserSnap.data().banned === true) {
            throw new HttpsError('failed-precondition', 'Unable to send friend request to this player.');
        }

        const dailyCount = dailySnap.exists ? (dailySnap.data().count || 0) : 0;
        const check = validateFriendRequestCreation({
            senderUid,
            receiverUid,
            existingFriendship: frSnap.exists,
            existingRequest: reqSnap.exists ? reqSnap.data() : null,
            reverseRequest: revSnap.exists ? revSnap.data() : null,
            dailyCount,
            nowMs: Date.now()
        });

        if (!check.ok) {
            throw new HttpsError(check.code, check.message);
        }

        const senderPub = senderSnap.exists ? senderSnap.data() : {};
        const receiverPub = receiverSnap.data();

        tx.set(reqRef, {
            requestId: check.requestId,
            senderUid,
            receiverUid,
            senderName: String(senderPub.displayName || 'Space Traveller').slice(0, 32),
            senderFriendId: String(senderPub.friendId || ''),
            receiverName: String(receiverPub.displayName || 'Space Traveller').slice(0, 32),
            receiverFriendId: String(receiverPub.friendId || ''),
            status: 'pending',
            updatedAtMs: Date.now(),
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp()
        });

        tx.set(dailyRef, {
            uid: senderUid,
            operation: 'friendReqDaily',
            day: today,
            count: dailyCount + 1,
            limit: FRIEND_LIMITS.REQUEST_MAX_PER_DAY,
            updatedAt: FieldValue.serverTimestamp()
        }, { merge: true });

        return { ok: true, requestId: check.requestId, friendshipId: check.friendshipId, status: 'pending' };
    });
});

export const acceptFriendRequest = onCall(getCallableOptions({ maxInstances: 10 }), async (request) => {
    const actorUid = _requireAuth(request, 'acceptFriendRequest');
    const requestId = typeof request.data?.requestId === 'string' ? request.data.requestId.trim() : '';
    if (!requestId) {
        throw new HttpsError('invalid-argument', 'Missing requestId.');
    }

    const db = getFirestore();
    await enforceRateLimit(db, actorUid, 'acceptFriendRequest');
    const reqRef = db.collection('friendRequests').doc(requestId);

    return db.runTransaction(async (tx) => {
        const reqSnap = await tx.get(reqRef);
        const reqDoc = reqSnap.exists ? reqSnap.data() : null;
        const check = validateFriendAccept({ actorUid, requestDoc: reqDoc });
        if (!check.ok) {
            throw new HttpsError(check.code, check.message);
        }

        const friendshipRef = db.collection('friendships').doc(check.friendshipId);
        const existingFrSnap = await tx.get(friendshipRef);
        if (!existingFrSnap.exists) {
            tx.set(friendshipRef, {
                friendshipId: check.friendshipId,
                users: check.users,
                userA: check.userA,
                userB: check.userB,
                requestId,
                status: 'accepted', // Canonical status matching js/db.js & Firestore rules
                createdAt: FieldValue.serverTimestamp()
            });
        }

        tx.update(reqRef, {
            status: 'accepted',
            updatedAtMs: Date.now(),
            updatedAt: FieldValue.serverTimestamp()
        });

        return { ok: true, friendshipId: check.friendshipId, users: check.users };
    });
});

export const declineFriendRequest = onCall(getCallableOptions({ maxInstances: 10 }), async (request) => {
    const actorUid = _requireAuth(request, 'declineFriendRequest');
    const requestId = typeof request.data?.requestId === 'string' ? request.data.requestId.trim() : '';
    if (!requestId) {
        throw new HttpsError('invalid-argument', 'Missing requestId.');
    }

    const db = getFirestore();
    await enforceRateLimit(db, actorUid, 'declineFriendRequest');
    const reqRef = db.collection('friendRequests').doc(requestId);

    return db.runTransaction(async (tx) => {
        const reqSnap = await tx.get(reqRef);
        if (!reqSnap.exists) {
            throw new HttpsError('not-found', 'Friend request not found.');
        }
        const reqDoc = reqSnap.data();
        if (reqDoc.receiverUid !== actorUid) {
            throw new HttpsError('permission-denied', 'Only the receiver can decline this request.');
        }
        if (reqDoc.status !== 'pending') {
            throw new HttpsError('failed-precondition', 'Only pending requests can be declined.');
        }
        tx.update(reqRef, {
            status: 'declined',
            updatedAtMs: Date.now(),
            updatedAt: FieldValue.serverTimestamp()
        });
        return { ok: true, requestId, status: 'declined' };
    });
});

export const cancelFriendRequest = onCall(getCallableOptions({ maxInstances: 10 }), async (request) => {
    const actorUid = _requireAuth(request, 'cancelFriendRequest');
    const requestId = typeof request.data?.requestId === 'string' ? request.data.requestId.trim() : '';
    if (!requestId) {
        throw new HttpsError('invalid-argument', 'Missing requestId.');
    }

    const db = getFirestore();
    await enforceRateLimit(db, actorUid, 'cancelFriendRequest');
    const reqRef = db.collection('friendRequests').doc(requestId);

    return db.runTransaction(async (tx) => {
        const reqSnap = await tx.get(reqRef);
        if (!reqSnap.exists) {
            throw new HttpsError('not-found', 'Friend request not found.');
        }
        const reqDoc = reqSnap.data();
        if (reqDoc.senderUid !== actorUid) {
            throw new HttpsError('permission-denied', 'Only the sender can cancel this request.');
        }
        if (reqDoc.status !== 'pending') {
            throw new HttpsError('failed-precondition', 'Only pending requests can be cancelled.');
        }
        tx.delete(reqRef);
        return { ok: true, requestId, status: 'cancelled' };
    });
});

export const removeFriend = onCall(getCallableOptions({ maxInstances: 10 }), async (request) => {
    const actorUid = _requireAuth(request, 'removeFriend');
    const partnerUid = typeof request.data?.partnerUid === 'string' ? request.data.partnerUid.trim() : '';
    if (!partnerUid || partnerUid === actorUid) {
        throw new HttpsError('invalid-argument', 'Valid partnerUid required.');
    }

    const db = getFirestore();
    await enforceRateLimit(db, actorUid, 'removeFriend');
    const pairId = getPairId(actorUid, partnerUid);
    const friendshipRef = db.collection('friendships').doc(pairId);

    return db.runTransaction(async (tx) => {
        const snap = await tx.get(friendshipRef);
        if (!snap.exists) {
            throw new HttpsError('not-found', 'Friendship not found.');
        }
        const doc = snap.data();
        const isParticipant = doc.userA === actorUid || doc.userB === actorUid ||
            (Array.isArray(doc.users) && doc.users.includes(actorUid));
        if (!isParticipant) {
            throw new HttpsError('permission-denied', 'You are not part of this friendship.');
        }
        tx.delete(friendshipRef);
        return { ok: true, friendshipId: pairId, removed: true };
    });
});

function _generateCandidateFriendCode(displayName = '') {
    const cleanName = String(displayName || '')
        .replace(/[^a-zA-Z0-9]/g, '')
        .toUpperCase()
        .slice(0, 4)
        .padEnd(4, 'X');
    const randVal = randomBytes(4).readUInt32BE(0);
    const suffix = randVal.toString(36).toUpperCase().padStart(4, '0').slice(-4);
    return `SS-${cleanName}${suffix}`;
}

/**
 * Authoritatively assigns (or preserves) a globally unique SS-* Friend ID
 * using the server-only `friendCodes/{code}` uniqueness index inside an atomic transaction.
 */
export const assignFriendId = onCall(getCallableOptions({ maxInstances: 10 }), async (request) => {
    const uid = _requireAuth(request, 'assignFriendId');
    const db = getFirestore();
    await enforceRateLimit(db, uid, 'assignFriendId');

    const userRef = db.collection('users').doc(uid);
    const pubRef = db.collection('publicProfiles').doc(uid);
    const MAX_ATTEMPTS = 8;

    return db.runTransaction(async (tx) => {
        const [userSnap, pubSnap] = await Promise.all([tx.get(userRef), tx.get(pubRef)]);
        if (!userSnap.exists) {
            throw new HttpsError('not-found', 'Player profile not found.');
        }
        const userData = userSnap.data();
        const pubData = pubSnap.exists ? pubSnap.data() : {};

        // Preserve any existing valid Friend ID (never silently regenerate).
        const existingRaw = userData.friendId || pubData.friendId || '';
        const existingCode = normalizeFriendCode(existingRaw);
        if (existingCode && isValidFriendCode(existingCode)) {
            const idxRef = db.collection('friendCodes').doc(existingCode);
            const idxSnap = await tx.get(idxRef);
            if (!idxSnap.exists) {
                tx.set(idxRef, {
                    uid,
                    friendId: existingCode,
                    createdAt: FieldValue.serverTimestamp()
                });
            }
            if (idxSnap.exists && idxSnap.data().uid !== uid) {
                // Existing user somehow shares a legacy colliding code -> fall through to issue a fresh unique code
            } else {
                if (userData.friendId !== existingCode) {
                    tx.update(userRef, { friendId: existingCode });
                }
                if (pubData.friendId !== existingCode) {
                    tx.set(pubRef, { uid, friendId: existingCode, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
                }
                return { ok: true, friendId: existingCode, preserved: true };
            }
        }

        // Allocate a new globally unique code with bounded retries.
        const candidates = [];
        for (let i = 0; i < MAX_ATTEMPTS; i++) {
            candidates.push(_generateCandidateFriendCode(userData.displayName || pubData.displayName || ''));
        }
        const idxRefs = candidates.map((code) => db.collection('friendCodes').doc(code));
        const idxSnaps = await Promise.all(idxRefs.map((ref) => tx.get(ref)));
        const freeIdx = idxSnaps.findIndex((s) => !s.exists);
        if (freeIdx === -1) {
            throw new HttpsError('aborted', 'Unable to allocate unique Friend ID. Please retry.');
        }

        const assignedCode = candidates[freeIdx];
        tx.set(idxRefs[freeIdx], {
            uid,
            friendId: assignedCode,
            createdAt: FieldValue.serverTimestamp()
        });
        tx.update(userRef, { friendId: assignedCode, updatedAt: FieldValue.serverTimestamp() });
        tx.set(pubRef, {
            uid,
            displayName: String(userData.displayName || pubData.displayName || 'Space Traveller').slice(0, 32),
            photoURL: String(userData.photoURL || pubData.photoURL || ''),
            friendId: assignedCode,
            currentLevel: Math.max(1, Number(userData.level || pubData.currentLevel || 1)),
            updatedAt: FieldValue.serverTimestamp()
        }, { merge: true });

        return { ok: true, friendId: assignedCode, preserved: false };
    });
});

/**
 * Authenticated, server-side rate-limited Friend ID lookup.
 * Returns ONLY minimum public fields; hides banned/missing accounts identically.
 */
export const lookupFriendByCode = onCall(getCallableOptions({ maxInstances: 10 }), async (request) => {
    const callerUid = _requireAuth(request, 'lookupFriendByCode');
    const code = normalizeFriendCode(request.data?.friendId || '');
    if (!code || !isValidFriendCode(code)) {
        throw new HttpsError('invalid-argument', 'Invalid Friend ID format. Example: SS-ANJALI82');
    }

    const db = getFirestore();
    await enforceRateLimit(db, callerUid, 'lookupFriendByCode');

    // 1. Check authoritative uniqueness index first
    let targetUid = null;
    const idxSnap = await db.collection('friendCodes').doc(code).get();
    if (idxSnap.exists && typeof idxSnap.data()?.uid === 'string') {
        targetUid = idxSnap.data().uid;
    }

    let pub = null;
    if (targetUid) {
        const pubSnap = await db.collection('publicProfiles').doc(targetUid).get();
        if (pubSnap.exists) pub = pubSnap.data();
    } else {
        // 2. Legacy fallback on publicProfiles.friendId
        const qPub = await db.collection('publicProfiles').where('friendId', '==', code).limit(1).get();
        if (!qPub.empty) {
            pub = qPub.docs[0].data();
            targetUid = pub.uid || qPub.docs[0].id;
        } else {
            // 3. Legacy fallback on friendProfiles.friendCode
            const qLegacy = await db.collection('friendProfiles').where('friendCode', '==', code).limit(1).get();
            if (!qLegacy.empty) {
                const d = qLegacy.docs[0].data();
                targetUid = d.uid || qLegacy.docs[0].id;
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
        throw new HttpsError('not-found', 'No player found with this Friend ID.');
    }

    // Hide banned accounts identically to missing accounts (no enumeration)
    const userSnap = await db.collection('users').doc(targetUid).get();
    if (userSnap.exists && userSnap.data().banned === true) {
        throw new HttpsError('not-found', 'No player found with this Friend ID.');
    }

    return {
        uid: targetUid,
        displayName: String(pub.displayName || 'Space Traveller').slice(0, 32),
        photoURL: typeof pub.photoURL === 'string' ? pub.photoURL : '',
        friendId: String(pub.friendId || code),
        currentLevel: Math.max(1, Number(pub.currentLevel || 1)),
        bestClassicScore: Math.max(0, Number(pub.bestClassicScore || 0))
    };
});
