/* -------------------------------------------------------------
   SHOOTING STARS - Social & Friend Code Helpers
   ------------------------------------------------------------- */

export function generateFriendCode(uid) {
    const clean = String(uid || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    return `SS-${clean.slice(0, 6).padEnd(6, 'X')}`;
}

export function normalizeFriendCode(input) {
    const raw = String(input || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (!raw) return '';
    if (raw.startsWith('SS-')) return raw;
    return `SS-${raw}`;
}
