/* -------------------------------------------------------------
   SHOOTING SKY — Server-Side Rate Limiting Logic (Pure Module)
   Zero Firebase SDK imports so it can be unit-tested in Chrome.
   Used by Cloud Functions transactions against `rateLimits/{key}`.
   ------------------------------------------------------------- */

export const RATE_LIMITS = Object.freeze({
    startGameSession: Object.freeze({ limit: 12, windowMs: 60_000 }),
    submitGameRun: Object.freeze({ limit: 10, windowMs: 60_000 }),
    adminRemoveLeaderboardEntry: Object.freeze({ limit: 20, windowMs: 60_000 }),
    adminSetUserBan: Object.freeze({ limit: 10, windowMs: 60_000 }),
    exportMyAccountData: Object.freeze({ limit: 3, windowMs: 60_000 }),
    deleteMyAccount: Object.freeze({ limit: 2, windowMs: 60_000 }),
    claimDailyReward: Object.freeze({ limit: 6, windowMs: 60_000 }),
    unlockSkin: Object.freeze({ limit: 15, windowMs: 60_000 }),
    unlockAbility: Object.freeze({ limit: 15, windowMs: 60_000 }),
    updateProfile: Object.freeze({ limit: 15, windowMs: 60_000 }),
    sendFriendRequest: Object.freeze({ limit: 10, windowMs: 60_000 }),
    acceptFriendRequest: Object.freeze({ limit: 20, windowMs: 60_000 }),
    declineFriendRequest: Object.freeze({ limit: 20, windowMs: 60_000 }),
    cancelFriendRequest: Object.freeze({ limit: 20, windowMs: 60_000 }),
    removeFriend: Object.freeze({ limit: 20, windowMs: 60_000 }),
    assignFriendId: Object.freeze({ limit: 10, windowMs: 60_000 }),
    lookupFriendByCode: Object.freeze({ limit: 10, windowMs: 60_000 })
});

/**
 * Fixed-window rate limit evaluator.
 * Rejects malformed/excessive request bursts with `resource-exhausted`.
 */
export function evaluateRateLimit({ count = 0, windowStartMs = 0, nowMs, limit, windowMs }) {
    const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
    const safeLimit = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 10;
    const safeWindow = Number.isFinite(windowMs) && windowMs > 0 ? windowMs : 60_000;
    const safeCount = Number.isFinite(count) && count >= 0 ? Math.floor(count) : 0;
    const safeStart = Number.isFinite(windowStartMs) && windowStartMs > 0 ? windowStartMs : 0;

    // Start a fresh window if none exists or the previous window expired
    if (!safeStart || (safeNow - safeStart) >= safeWindow) {
        return {
            ok: true,
            nextCount: 1,
            nextWindowStartMs: safeNow,
            remaining: safeLimit - 1,
            retryAfterMs: 0
        };
    }

    if (safeCount >= safeLimit) {
        const retryAfterMs = Math.max(1000, safeWindow - (safeNow - safeStart));
        return {
            ok: false,
            code: 'resource-exhausted',
            message: 'Too many requests. Please wait a moment and try again.',
            nextCount: safeCount,
            nextWindowStartMs: safeStart,
            remaining: 0,
            retryAfterMs
        };
    }

    const nextCount = safeCount + 1;
    return {
        ok: true,
        nextCount,
        nextWindowStartMs: safeStart,
        remaining: Math.max(0, safeLimit - nextCount),
        retryAfterMs: 0
    };
}
