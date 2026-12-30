/* -------------------------------------------------------------
   SHOOTING SKY — Friendship Security, Validation & Rate Limits
   Pure module usable by Cloud Functions and automated unit tests.
   ------------------------------------------------------------- */

export const FRIEND_LIMITS = {
    LOOKUP_MAX_PER_MIN: 10,
    REQUEST_MAX_PER_DAY: 20,
    DECLINED_COOLDOWN_MS: 24 * 60 * 60 * 1000
};

export function normalizeFriendCode(input) {
    const raw = String(input || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (!raw) return '';
    return raw.startsWith('SS-') ? raw : `SS-${raw}`;
}

export function isValidFriendCode(code) {
    return /^SS-[A-Z0-9]{4,10}$/.test(code);
}

export function getPairId(uidA, uidB) {
    return [String(uidA), String(uidB)].sort().join('_');
}

export function validateFriendRequestCreation({
    senderUid,
    receiverUid,
    existingFriendship,
    existingRequest,
    reverseRequest,
    dailyCount = 0,
    nowMs = Date.now()
}) {
    if (!senderUid || !receiverUid) {
        return { ok: false, code: 'invalid-argument', message: 'Invalid player account.' };
    }
    if (senderUid === receiverUid) {
        return { ok: false, code: 'invalid-argument', message: 'You cannot send a friend request to yourself.' };
    }
    if (dailyCount >= FRIEND_LIMITS.REQUEST_MAX_PER_DAY) {
        return { ok: false, code: 'resource-exhausted', message: 'Daily friend request limit reached. Try again tomorrow.' };
    }
    if (existingFriendship) {
        return { ok: false, code: 'already-exists', message: 'You are already friends with this player.' };
    }
    if (existingRequest?.status === 'pending') {
        return { ok: false, code: 'already-exists', message: 'Request already pending.' };
    }
    if (existingRequest?.status === 'declined' && typeof existingRequest.updatedAtMs === 'number') {
        if ((nowMs - existingRequest.updatedAtMs) < FRIEND_LIMITS.DECLINED_COOLDOWN_MS) {
            return { ok: false, code: 'failed-precondition', message: 'Please wait 24 hours before re-sending a declined request.' };
        }
    }
    if (reverseRequest?.status === 'pending') {
        return { ok: false, code: 'already-exists', message: 'This player already sent you a request! Check Received Requests.' };
    }
    const requestId = `${senderUid}_${receiverUid}`;
    return { ok: true, requestId, friendshipId: getPairId(senderUid, receiverUid) };
}

export function validateFriendAccept({ actorUid, requestDoc }) {
    if (!requestDoc) {
        return { ok: false, code: 'not-found', message: 'Friend request not found.' };
    }
    if (requestDoc.receiverUid !== actorUid) {
        return { ok: false, code: 'permission-denied', message: 'Only the intended receiver can accept this request.' };
    }
    if (requestDoc.status !== 'pending') {
        return { ok: false, code: 'failed-precondition', message: 'This request is no longer pending.' };
    }
    if (requestDoc.senderUid === requestDoc.receiverUid) {
        return { ok: false, code: 'invalid-argument', message: 'Invalid self-friendship.' };
    }
    const users = [String(requestDoc.senderUid), String(requestDoc.receiverUid)].sort();
    return {
        ok: true,
        friendshipId: users.join('_'),
        users,
        userA: users[0],
        userB: users[1]
    };
}
