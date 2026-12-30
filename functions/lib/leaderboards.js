/* -------------------------------------------------------------
   SHOOTING SKY — Pure Leaderboard Integrity & Separation Logic
   Deterministic doc IDs, mode separation, and monotonic best checks.
   Shared by Cloud Functions (functions/handlers/runs.js) and tests.
   ------------------------------------------------------------- */

export function getLeaderboardTarget(mode, uid, seedKey = null) {
    if (!uid || typeof uid !== 'string') return null;
    if (mode === 'classic') {
        return { collection: 'leaderboard', docId: uid };
    }
    if (mode === 'challenge') {
        return { collection: 'leaderboard_challenge', docId: uid };
    }
    if (mode === 'time_attack_120') {
        return { collection: 'leaderboard_time_attack', docId: `${uid}_120` };
    }
    if (mode === 'time_attack_60') {
        return { collection: 'leaderboard_time_attack', docId: `${uid}_60` };
    }
    if (mode === 'daily_seed') {
        if (!seedKey || !/^\d{4}-\d{2}-\d{2}$/.test(seedKey)) return null;
        return { collection: 'leaderboard_daily_seed', docId: `${seedKey}_${uid}` };
    }
    return null;
}

/**
 * Decides whether a validated run should update the player's single
 * leaderboard document for that mode, and builds the exact sanitized payload.
 * Never allows duplicate entries, downgrades, or cross-mode mixing.
 */
export function computeLeaderboardUpdate(mode, uid, existing, run, displayName, photoURL = '') {
    const target = getLeaderboardTarget(mode, uid, run.seedKey);
    if (!target) return { shouldWrite: false, target: null, payload: null };

    const safeName = String(displayName || 'Space Traveller').slice(0, 32);
    const safePhoto = typeof photoURL === 'string' ? photoURL : '';

    if (mode === 'classic') {
        const prevScore = existing?.bestScore || 0;
        if (run.score <= prevScore && existing) return { shouldWrite: false, target, payload: null };
        return {
            shouldWrite: true,
            target,
            payload: {
                uid,
                displayName: safeName,
                bestScore: run.score,
                highestStage: Math.max(1, Math.min(5, run.highestStageReached))
            }
        };
    }

    if (mode === 'challenge') {
        const hasPrev = existing?.rankingMetric === 'coins' && typeof existing?.bestCoins === 'number';
        const prevCoins = hasPrev ? existing.bestCoins : -1;
        const prevStage = existing?.highestStage || 0;
        const prevScore = existing?.bestScore || 0;
        const isBetter = !hasPrev
            || run.coinsCollected > prevCoins
            || (run.coinsCollected === prevCoins && run.highestStageReached > prevStage)
            || (run.coinsCollected === prevCoins && run.highestStageReached === prevStage && run.score > prevScore);
        if (!isBetter) return { shouldWrite: false, target, payload: null };
        return {
            shouldWrite: true,
            target,
            payload: {
                uid,
                displayName: safeName,
                bestScore: run.score,
                bestCoins: run.coinsCollected,
                highestStage: Math.max(1, Math.min(6, run.highestStageReached)),
                rankingMetric: 'coins'
            }
        };
    }

    if (mode === 'time_attack_120' || mode === 'time_attack_60') {
        const prevScore = existing?.bestScore || 0;
        const prevCoins = existing?.coinsCollected || 0;
        const isBetter = !existing
            || run.score > prevScore
            || (run.score === prevScore && run.coinsCollected > prevCoins);
        if (!isBetter) return { shouldWrite: false, target, payload: null };
        return {
            shouldWrite: true,
            target,
            payload: {
                uid,
                displayName: safeName,
                photoURL: safePhoto,
                bestScore: run.score,
                coinsCollected: run.coinsCollected,
                completionStatus: run.completionStatus === 'completed' ? 'completed' : 'failed',
                highestStage: Math.max(1, Math.min(6, run.highestStageReached)),
                modeId: mode
            }
        };
    }

    if (mode === 'daily_seed') {
        const prevScore = existing?.bestScore || 0;
        if (existing && run.score <= prevScore) return { shouldWrite: false, target, payload: null };
        return {
            shouldWrite: true,
            target,
            payload: {
                uid,
                displayName: safeName,
                bestScore: run.score,
                highestStage: Math.max(1, Math.min(5, run.highestStageReached)),
                seedKey: run.seedKey
            }
        };
    }

    return { shouldWrite: false, target: null, payload: null };
}
