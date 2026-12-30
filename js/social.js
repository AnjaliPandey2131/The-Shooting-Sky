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
        .slice(0, 4);

    // Stronger deterministic 4-char base36 hash suffix from full UID (1.6M+ space vs old 100)
    // Existing SS-* Friend IDs remain untouched and fully compatible.
    let h1 = 5381;
    let h2 = 2166136261;
    for (let i = 0; i < cleanUid.length; i++) {
        const ch = cleanUid.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 33) >>> 0;
        h2 = Math.imul(h2 ^ ch, 16777619) >>> 0;
    }
    const suffix = ((h1 ^ h2) >>> 0).toString(36).toUpperCase().padStart(4, '0').slice(-4);
    const prefix = cleanName.length >= 2 ? cleanName : cleanUid.slice(0, 4).padEnd(4, 'X');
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
