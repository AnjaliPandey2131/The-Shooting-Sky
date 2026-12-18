/* -------------------------------------------------------------
   SHOOTING SKY — CENTRAL GAME REGISTRY
   Single source of truth for every playable (world, mode, difficulty)
   configuration. Stable gameIds ensure historical records remain valid
   across future worlds, modes, or ruleset updates.
   ------------------------------------------------------------- */

import { WORLDS } from './worlds.js';

export const CURRENT_RULESET_VERSION = '2.0.0';

const MODE_DEFINITIONS = [
    {
        modeId: 'classic',
        gameMode: 'CLASSIC_SURVIVAL',
        difficulty: 'NORMAL',
        duration: null,
        scoringRules: { baseRatePerSec: 100, coinBase: 50, nearMissBase: 50, maxPlausibleScorePerSec: 900 },
        rewardRules: { xpMult: 1.0, coinBonusOnComplete: 0 }
    },
    {
        modeId: 'time_attack_120',
        gameMode: 'TIME_ATTACK_MODERATE',
        difficulty: 'MODERATE',
        duration: 120,
        scoringRules: { baseRatePerSec: 120, coinBase: 100, completionBonus: 1200, scoreMult: 1.25, maxPlausibleScorePerSec: 1100 },
        rewardRules: { xpMult: 1.2, xpCompletionBonus: 120, coinBonusOnComplete: 15 }
    },
    {
        modeId: 'time_attack_60',
        gameMode: 'TIME_ATTACK_HARD',
        difficulty: 'HARD',
        duration: 60,
        scoringRules: { baseRatePerSec: 120, coinBase: 100, completionBonus: 1200, scoreMult: 1.75, maxPlausibleScorePerSec: 1400 },
        rewardRules: { xpMult: 1.5, xpCompletionBonus: 260, coinBonusOnComplete: 40 }
    },
    {
        modeId: 'challenge',
        gameMode: 'CHALLENGE_MODE',
        difficulty: 'HARD',
        duration: null,
        scoringRules: { baseRatePerSec: 100, coinBase: 50, scoreMult: 1.6, maxPlausibleScorePerSec: 1200 },
        rewardRules: { xpMult: 1.35, coinBonusOnComplete: 0 }
    },
    {
        modeId: 'daily_seed',
        gameMode: 'DAILY_SEED',
        difficulty: 'NORMAL',
        duration: null,
        scoringRules: { baseRatePerSec: 100, coinBase: 50, scoreMult: 1.2, maxPlausibleScorePerSec: 1000 },
        rewardRules: { xpMult: 1.2, coinBonusOnComplete: 0 }
    }
];

function _buildGameId(worldId, modeDef) {
    const w = String(worldId || 'earth').toUpperCase();
    if (modeDef.modeId === 'classic') return `${w}_CLASSIC_NORMAL`;
    if (modeDef.modeId === 'time_attack_120') return `${w}_TIME_ATTACK_120_MODERATE`;
    if (modeDef.modeId === 'time_attack_60') return `${w}_TIME_ATTACK_60_HARD`;
    if (modeDef.modeId === 'challenge') return `${w}_CHALLENGE_HARD`;
    if (modeDef.modeId === 'daily_seed') return `${w}_DAILY_SEED_NORMAL`;
    return `${w}_${modeDef.gameMode}_${modeDef.difficulty}`;
}

// Build expandable central registry map
export const GAME_REGISTRY = {};
for (const world of WORLDS) {
    for (const m of MODE_DEFINITIONS) {
        const gameId = _buildGameId(world.id, m);
        GAME_REGISTRY[gameId] = {
            gameId,
            worldId: world.id,
            worldName: world.name,
            modeId: m.modeId,
            gameMode: m.gameMode,
            difficulty: m.difficulty,
            duration: m.duration,
            scoringRules: { ...m.scoringRules, worldCoinMult: world.coinMult || 1 },
            rewardRules: { ...m.rewardRules },
            rulesetVersion: CURRENT_RULESET_VERSION,
            isActive: true
        };
    }
}

export function resolveGameConfig(worldId = 'earth', modeId = 'classic') {
    const m = MODE_DEFINITIONS.find(x => x.modeId === modeId) || MODE_DEFINITIONS[0];
    const w = WORLDS.some(x => x.id === worldId) ? worldId : 'earth';
    const gameId = _buildGameId(w, m);
    return GAME_REGISTRY[gameId] || GAME_REGISTRY.EARTH_CLASSIC_NORMAL;
}

export function getGameConfigById(gameId) {
    return GAME_REGISTRY[gameId] || null;
}

export function listRegistryConfigs() {
    return Object.values(GAME_REGISTRY);
}
