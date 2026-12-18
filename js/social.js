/* -------------------------------------------------------------
   SHOOTING STARS - Social & Unique Friend ID Helpers
   Generates readable, permanent Friend IDs (e.g. SS-ANJALI82)
   and deterministic request / friendship document IDs.
   ------------------------------------------------------------- */

export function generateFriendCode(uid, displayName = '') {
    const cleanUid = String(uid || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    const cleanName = String(displayName || '')
        .replace(/[^a-zA-Z0-9]/g, '')
        .toUpperCase()
        .slice(0, 6);

    // Deterministic 2-char suffix from UID so same-name players still get unique IDs
    let hash = 0;
    for (let i = 0; i < cleanUid.length; i++) {
        hash = (hash * 31 + cleanUid.charCodeAt(i)) % 100;
    }
    const suffix = String(hash).padStart(2, '0');
    const prefix = cleanName.length >= 2 ? cleanName : cleanUid.slice(0, 6).padEnd(6, 'X');
    return `SS-${prefix}${suffix}`;
}

export function normalizeFriendCode(input) {
    const raw = String(input || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (!raw) return '';
    if (raw.startsWith('SS-')) return raw;
    return `SS-${raw}`;
}

export function getFriendRequestId(senderUid, receiverUid) {
    return `${senderUid}_${receiverUid}`;
}

export function getFriendshipId(uidA, uidB) {
    return [String(uidA), String(uidB)].sort().join('_');
}
