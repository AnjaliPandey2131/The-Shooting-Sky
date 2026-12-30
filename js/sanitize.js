/* -------------------------------------------------------------
   SHOOTING SKY — Reusable XSS Escaping & Safe URL Helpers
   Use `escapeHtml()` before any untrusted text inside HTML templates,
   and `safeUrl()` before assigning dynamic `src` / `href` attributes.
   Prefer `textContent` (via `setText()`) for plain text updates.
   ------------------------------------------------------------- */

const HTML_ESCAPE_MAP = Object.freeze({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
});

/**
 * Escapes HTML special characters to neutralize reflected/stored XSS.
 */
export function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value).replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch]);
}

/**
 * Validates URLs for `src` / `href` attributes.
 * Permits ONLY https:, http:, or safe relative paths (blocks javascript:, data:, vbscript:).
 */
export function safeUrl(rawUrl, fallback = '') {
    if (typeof rawUrl !== 'string') return fallback;
    const trimmed = rawUrl.trim();
    if (!trimmed) return fallback;

    // Allow relative asset paths without scheme or protocol-relative prefix
    if (
        (trimmed.startsWith('./') || trimmed.startsWith('../') || trimmed.startsWith('assets/') || trimmed.startsWith('/')) &&
        !trimmed.startsWith('//')
    ) {
        return trimmed;
    }

    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
            return parsed.href;
        }
        return fallback;
    } catch {
        return fallback;
    }
}

/**
 * Safely assigns plain text to an element without HTML parsing.
 */
export function setText(el, value) {
    if (!el) return;
    el.textContent = value === null || value === undefined ? '' : String(value);
}
