/* -------------------------------------------------------------
   SHOOTING SKY — Community Challenge Contribution Guard
   Pure module enforcing unique per-run contribution IDs,
   bounded deltas, and duplicate-contribution prevention.
   ------------------------------------------------------------- */

export const COMMUNITY_EVENT_ID = 'cosmic_surge_s1';
export const COMMUNITY_TARGET_COINS = 25000;
export const MAX_COINS_PER_CONTRIBUTION = 500;

export function getContributionId(uid, runId) {
    if (!uid || !runId) return null;
    const cleanUid = String(uid).replace(/[^a-zA-Z0-9_-]/g, '');
    const cleanRun = String(runId).replace(/[^a-zA-Z0-9_-]/g, '');
    if (!cleanUid || cleanRun.length < 8) return null;
    return `${cleanUid}_${cleanRun}`;
}

export function evaluateCommunityContribution({
    uid,
    runId,
    coinsCollected,
    existingContribution,
    currentTotalCoins = 0,
    currentTotalRuns = 0
}) {
    const contributionId = getContributionId(uid, runId);
    if (!contributionId) {
        return { ok: false, code: 'invalid-argument', reason: 'Valid uid and runId required.' };
    }
    if (existingContribution) {
        return { ok: false, code: 'already-exists', reason: 'Run already contributed to community goal.' };
    }
    if (typeof coinsCollected !== 'number' || !Number.isFinite(coinsCollected) || coinsCollected < 0) {
        return { ok: false, code: 'invalid-argument', reason: 'coinsCollected must be a finite non-negative number.' };
    }

    const boundedCoins = Math.min(MAX_COINS_PER_CONTRIBUTION, Math.floor(coinsCollected));
    return {
        ok: true,
        contributionId,
        coinsDelta: boundedCoins,
        runsDelta: 1,
        nextTotalCoins: Math.max(0, Math.floor(currentTotalCoins) + boundedCoins),
        nextTotalRuns: Math.max(0, Math.floor(currentTotalRuns) + 1)
    };
}
