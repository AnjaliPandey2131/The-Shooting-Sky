/* -------------------------------------------------------------
   SHOOTING SKY — Centralized Admin Authorization & Audit Helper
   Enforces Firebase Auth Custom Claims (`token.admin === true`).
   NEVER trusts frontend flags, display names, or request body fields.
   ------------------------------------------------------------- */

/**
 * Pure verification helper (zero Firebase SDK import for unit testing).
 * Accepts Firebase v2 callable `request.auth` object.
 */
export function verifyAdminContext(auth) {
    if (!auth || typeof auth.uid !== 'string' || !auth.uid.trim()) {
        return { ok: false, code: 'unauthenticated', message: 'Authentication required.' };
    }
    const token = auth.token;
    // Strictly require boolean true on the signed JWT custom claim `admin`
    if (!token || token.admin !== true) {
        return { ok: false, code: 'permission-denied', message: 'Administrator privileges required.' };
    }
    return { ok: true, adminUid: auth.uid };
}

/**
 * Builds an immutable admin audit log document.
 */
export function buildAuditLogEntry({ adminUid, action, target, result, reason = '' }) {
    return {
        adminUid: String(adminUid || ''),
        action: String(action || '').slice(0, 64),
        target: String(target || '').slice(0, 160),
        result: result === 'success' ? 'success' : 'error',
        reason: String(reason || '').slice(0, 240)
    };
}
