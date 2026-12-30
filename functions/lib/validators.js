/* -------------------------------------------------------------
   SHOOTING SKY — Mode-Specific Run Validation (Pure Module)
   Zero Firebase dependency so it can be unit-tested in Node or Chrome.
   Rejects malformed, negative, future-dated, or impossible submissions.
   ------------------------------------------------------------- */

import {
    WORLDS,
    MODES,
    MAX_OPEN_SESSION_AGE_MS,
    MAX_TIMED_SESSION_AGE_MS,
    resolveGameId,
    getTodayKey
} from '../config/gameRules.js';

function isFiniteNonNeg(n) {
    return typeof n === 'number' && Number.isFinite(n) && n >= 0;
}

export function validateRunSubmission(raw, session = null, nowMs = Date.now()) {
    const errors = [];
    if (!raw || typeof raw !== 'object') {
        return { ok: false, code: 'invalid-argument', errors: ['Payload must be an object.'] };
    }

    const runId = typeof raw.runId === 'string' ? raw.runId.trim() : '';
    if (!runId || runId.length < 8 || runId.length > 80 || !/^[a-zA-Z0-9_-]+$/.test(runId)) {
        errors.push('Invalid runId format.');
    }

    const modeId = raw.mode;
    const modeCfg = MODES[modeId];
    if (!modeCfg) {
        errors.push(`Unknown game mode: ${String(modeId)}`);
    }

    const worldId = raw.worldId || 'earth';
    const worldCfg = WORLDS[worldId];
    if (!worldCfg) {
        errors.push(`Unknown worldId: ${String(worldId)}`);
    }

    if (session) {
        if (session.consumed === true) {
            return { ok: false, code: 'already-exists', errors: ['Run session already consumed.'] };
        }
        if (modeCfg && worldCfg && (session.mode !== modeId || session.worldId !== worldId)) {
            errors.push('Run mode/world does not match issued session.');
        }
        // Server-side session timestamp & expiration validation (trusted server clock only).
        if (typeof session.serverStartedAtMs !== 'number' || !Number.isFinite(session.serverStartedAtMs) || session.serverStartedAtMs <= 0) {
            return { ok: false, code: 'failed-precondition', errors: ['Invalid game session start timestamp.'] };
        }
        if (session.serverStartedAtMs > nowMs) {
            return { ok: false, code: 'failed-precondition', errors: ['Game session timestamp is in the future.'] };
        }
        if (modeCfg) {
            const maxAgeMs = modeCfg.duration !== null ? MAX_TIMED_SESSION_AGE_MS : MAX_OPEN_SESSION_AGE_MS;
            if ((nowMs - session.serverStartedAtMs) > maxAgeMs) {
                return { ok: false, code: 'failed-precondition', errors: ['Game session has expired. Please start a new run.'] };
            }
        }
    }

    // Numeric checks (no NaN, Infinity, or negative values)
    const numericFields = [
        ['score', raw.score],
        ['coinsCollected', raw.coinsCollected],
        ['gemsCollected', raw.gemsCollected ?? 0],
        ['survivalTime', raw.survivalTime],
        ['energyRemaining', raw.energyRemaining ?? 0],
        ['nearMissCount', raw.nearMissCount ?? 0],
        ['maxCombo', raw.maxCombo ?? 0],
        ['bossesDefeated', raw.bossesDefeated ?? 0]
    ];
    for (const [name, val] of numericFields) {
        if (!isFiniteNonNeg(val)) errors.push(`Field "${name}" must be a non-negative finite number.`);
    }

    if (errors.length > 0) {
        return { ok: false, code: 'invalid-argument', errors };
    }

    const survivalTime   = Math.round(raw.survivalTime);
    const coinsCollected = Math.floor(raw.coinsCollected);
    const gemsCollected  = Math.floor(raw.gemsCollected ?? 0);
    const energyRemaining = Math.min(100, Math.round(raw.energyRemaining ?? 0));
    const nearMissCount  = Math.floor(raw.nearMissCount ?? 0);
    const maxCombo       = Math.floor(raw.maxCombo ?? 0);
    const bossesDefeated = Math.floor(raw.bossesDefeated ?? 0);
    const rawScore       = Math.floor(raw.score);
    const netGemsDelta   = Math.trunc(raw.netGemsDelta ?? gemsCollected);

    if (netGemsDelta > gemsCollected || netGemsDelta < -50) {
        errors.push('netGemsDelta exceeds collected gems or valid revive spend.');
    }

    // Server wall-clock elapsed check prevents instant / time-skipped submissions
    if (session && typeof session.serverStartedAtMs === 'number') {
        const elapsedServerSec = Math.max(0, (nowMs - session.serverStartedAtMs) / 1000);
        if (survivalTime > elapsedServerSec + 6) {
            errors.push(`survivalTime (${survivalTime}s) exceeds server elapsed time (${elapsedServerSec.toFixed(1)}s).`);
        }
    }

    // Mode-specific bounds
    if (modeCfg.duration !== null) {
        if (survivalTime > modeCfg.duration + 4) {
            errors.push(`survivalTime (${survivalTime}s) exceeds ${modeId} duration (${modeCfg.duration}s).`);
        }
        if (raw.gameStatus === 'completed' && survivalTime < modeCfg.duration - 2) {
            errors.push(`${modeId} cannot be marked completed at ${survivalTime}s.`);
        }
        if (bossesDefeated > 0) {
            errors.push(`${modeId} does not support boss defeats.`);
        }
    }

    // Derive authoritative stage strictly from mode rules + survivalTime
    const highestStageReached = Math.max(
        1,
        Math.min(modeCfg.maxStage, Math.floor(survivalTime / modeCfg.stageStepSec) + 1)
    );

    // Coin plausibility envelope (factoring world multiplier + boss bounty + rare wormhole)
    const wormholeBonusCoins = modeCfg.duration !== null ? 25 : 0;
    const maxCoinsAllowed = Math.ceil((survivalTime + 4) * modeCfg.maxCoinsPerSec)
        + (bossesDefeated * 5)
        + wormholeBonusCoins
        + 10;
    if (coinsCollected > maxCoinsAllowed || coinsCollected > 2000) {
        errors.push(`coinsCollected (${coinsCollected}) exceeds plausible limit (${maxCoinsAllowed}).`);
    }

    // Gem plausibility envelope
    const maxGemsAllowed = Math.min(25, Math.ceil(survivalTime / 20) + bossesDefeated + 3);
    if (gemsCollected > maxGemsAllowed) {
        errors.push(`gemsCollected (${gemsCollected}) exceeds plausible limit (${maxGemsAllowed}).`);
    }

    // Score plausibility envelope (distinct per mode & world)
    const completionBonus = (modeCfg.duration !== null && raw.gameStatus === 'completed')
        ? 1200 * modeCfg.scoreMult
        : 0;
    const maxScoreAllowed = Math.ceil(
        (survivalTime + 6) * modeCfg.maxPlausibleScorePerSec * (worldCfg.coinMult === 2 ? 1.35 : 1.0)
        + (bossesDefeated * 2000)
        + completionBonus
        + 3000
    );
    if (rawScore > maxScoreAllowed) {
        errors.push(`score (${rawScore}) exceeds plausible ${modeId} limit (${maxScoreAllowed}).`);
    }

    // Daily Seed key validation: strictly pin to session.seedKey when a trusted session is present.
    let seedKey = null;
    if (modeId === 'daily_seed') {
        const seedRe = /^\d{4}-\d{2}-\d{2}$/;
        if (session) {
            const sessionSeed = typeof session.seedKey === 'string' ? session.seedKey.trim() : '';
            if (!seedRe.test(sessionSeed)) {
                errors.push('Invalid or missing daily seedKey on issued session.');
            } else {
                const clientSeed = typeof raw.seedKey === 'string' ? raw.seedKey.trim() : '';
                if (clientSeed && clientSeed !== sessionSeed) {
                    errors.push('Daily seedKey does not match issued session.');
                } else {
                    seedKey = sessionSeed;
                }
            }
        } else {
            const today = getTodayKey(new Date(nowMs));
            const requested = typeof raw.seedKey === 'string' ? raw.seedKey.trim() : today;
            if (!seedRe.test(requested)) {
                errors.push('Invalid daily seedKey format.');
            } else {
                seedKey = requested;
            }
        }
    }

    if (errors.length > 0) {
        return { ok: false, code: 'invalid-argument', errors };
    }

    const completionStatus = raw.gameStatus === 'failed' ? 'failed' : 'completed';

    return {
        ok: true,
        normalized: {
            runId,
            gameId: resolveGameId(worldId, modeId),
            mode: modeId,
            gameMode: modeCfg.gameMode,
            difficulty: modeCfg.difficulty,
            worldId,
            seedKey,
            score: rawScore,
            coinsCollected,
            gemsCollected,
            netGemsDelta,
            survivalTime,
            durationPlayed: survivalTime,
            energyRemaining,
            highestStageReached,
            highestStageName: typeof raw.highestStageName === 'string' ? raw.highestStageName.slice(0, 40) : `STAGE ${highestStageReached}`,
            nearMissCount: Math.min(500, nearMissCount),
            maxCombo: Math.min(200, maxCombo),
            bossesDefeated: Math.min(20, bossesDefeated),
            completionStatus,
            gameStatus: completionStatus,
            bonusXp: 0
        }
    };
}
