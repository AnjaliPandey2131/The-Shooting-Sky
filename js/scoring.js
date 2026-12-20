/* -------------------------------------------------------------
   SHOOTING SKY — GAME-SPECIFIC SCORING & RESULT VALIDATION
   Keeps scoring / rating / sanity validation separate from
   Firestore storage. Associates every run with its rulesetVersion.
   ------------------------------------------------------------- */

import { calculateRunXp } from './progression.js';
import { SEASONAL_EVENT } from './missions.js';

export function computePerformanceRating(cfg, { completionStatus, survivalTime, energyRemaining, score }) {
    const isCompleted = completionStatus === 'completed';
    if (cfg.duration) {
        // Time Attack rating based on completion + remaining energy
        if (isCompleted && energyRemaining >= 40) return 'S';
        if (isCompleted) return 'A';
        const prog = (survivalTime / cfg.duration) * 100;
        if (prog >= 60) return 'B';
        return 'C';
    }
    // Endless modes rating based on survival duration & score
    if (survivalTime >= 90 || score >= 18000) return 'S';
    if (survivalTime >= 50 || score >= 8000) return 'A';
    if (survivalTime >= 25 || score >= 3000) return 'B';
    return 'C';
}

/**
 * Validates and normalizes final gameplay results against the game's
 * registered scoringRules & rewardRules before persistence.
 */
export function validateAndNormalizeRunResult(cfg, raw = {}) {
    const durationPlayed = Math.max(0, Math.round(raw.survivalTime || 0));
    const coinsCollected = Math.max(0, Math.min(2000, Math.floor(raw.coinsCollected || 0)));
    const gemsCollected  = Math.max(0, Math.min(25, Math.floor(raw.gemsCollected || 0)));
    const netGemsDelta   = Math.max(-50, Math.min(25, Math.trunc(raw.netGemsDelta || 0)));
    const energyRemaining = Math.max(0, Math.min(100, Math.round(raw.energyRemaining ?? 0)));
    const nearMissCount  = Math.max(0, Math.min(500, Math.floor(raw.nearMissCount || 0)));
    const maxCombo       = Math.max(0, Math.min(200, Math.floor(raw.maxCombo || 0)));
    const bossesDefeated = Math.max(0, Math.min(20, Math.floor(raw.bossesDefeated || 0)));

    // Sanity-bound score by duration & mode ruleset
    const maxRate = cfg.scoringRules?.maxPlausibleScorePerSec || 1000;
    const maxAllowedScore = Math.max(3000, (durationPlayed + 5) * maxRate + (bossesDefeated * 2000));
    const score = Math.max(0, Math.min(maxAllowedScore, Math.floor(raw.score || 0)));

    const completionStatus = raw.gameStatus === 'failed' ? 'failed' : 'completed';

    // Compute XP using registered rewardRules + Seasonal Event multiplier
    const baseXp = calculateRunXp({
        score,
        survivalTime: durationPlayed,
        coinsCollected,
        nearMissCount,
        bossesDefeated
    });
    const xpMult = (cfg.rewardRules?.xpMult || 1.0) * (SEASONAL_EVENT.xpMult || 1.0);
    const completionXp = completionStatus === 'completed' ? (cfg.rewardRules?.xpCompletionBonus || 0) : 0;
    const bonusXp = Math.max(0, Math.min(500, Math.floor(raw.bonusXp || 0)));
    const xpEarned = Math.max(15, Math.round(baseXp * xpMult + completionXp + bonusXp));

    const performanceRating = computePerformanceRating(cfg, {
        completionStatus,
        survivalTime: durationPlayed,
        energyRemaining,
        score
    });

    return {
        gameId: cfg.gameId,
        worldId: cfg.worldId,
        gameMode: cfg.gameMode,
        mode: cfg.modeId,
        difficulty: cfg.difficulty,
        rulesetVersion: cfg.rulesetVersion,
        score,
        coinsCollected,
        gemsCollected,
        netGemsDelta,
        energyRemaining,
        durationPlayed,
        survivalTime: durationPlayed,
        completionStatus,
        gameStatus: completionStatus,
        performanceRating,
        xpEarned,
        nearMissCount,
        maxCombo,
        bossesDefeated
    };
}
