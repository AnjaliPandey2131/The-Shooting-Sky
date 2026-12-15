/* -------------------------------------------------------------
   SHOOTING STARS - Game Modes Configuration
   Phase 1:
     1. Classic Survival (default endless arcade mode)
     2. Time Attack (60s or 120s high-tempo score rush)
     3. Challenge Mode (curated high-stakes modifiers)
   ------------------------------------------------------------- */

export const MODE_STORAGE_KEY = 'shooting_stars_mode';

export const GAME_MODES = [
    {
        id: 'classic',
        name: 'Classic Survival',
        badge: 'CLASSIC',
        desc: 'Endless survival across 5 escalating stages.',
        duration: 0, // 0 = endless
        energyDrainMult: 1.0,
        hazardSpeedMult: 1.0,
        allowShields: true,
        scoreMult: 1.0,
        recordsToLeaderboard: true
    },
    {
        id: 'time_attack_60',
        name: 'Time Attack (60s)',
        badge: '60S RUSH',
        desc: 'Survive 60s of intense action & beat the clock!',
        duration: 60,
        energyDrainMult: 0.9,
        hazardSpeedMult: 1.15,
        allowShields: true,
        scoreMult: 1.35,
        recordsToLeaderboard: false
    },
    {
        id: 'time_attack_120',
        name: 'Time Attack (120s)',
        badge: '120S RUSH',
        desc: '2-minute cosmic sprint with 1.25x score multiplier.',
        duration: 120,
        energyDrainMult: 1.0,
        hazardSpeedMult: 1.1,
        allowShields: true,
        scoreMult: 1.25,
        recordsToLeaderboard: false
    },
    {
        id: 'challenge',
        name: 'Challenge Mode',
        badge: 'NO SHIELD',
        desc: 'Fast hazards, faster energy drain, NO shields. 1.6x score!',
        duration: 0,
        energyDrainMult: 1.35,
        hazardSpeedMult: 1.25,
        allowShields: false,
        scoreMult: 1.6,
        recordsToLeaderboard: false
    },
    {
        id: 'daily_seed',
        name: 'Daily Seed',
        badge: 'TODAY SEED',
        desc: 'Deterministic daily pattern — same hazards for every player!',
        duration: 0,
        energyDrainMult: 1.0,
        hazardSpeedMult: 1.05,
        allowShields: true,
        scoreMult: 1.2,
        recordsToLeaderboard: false
    }
];

export function getModeById(id) {
    return GAME_MODES.find(m => m.id === id) || GAME_MODES[0];
}

export function getSavedModeId() {
    try {
        const id = localStorage.getItem(MODE_STORAGE_KEY);
        return GAME_MODES.some(m => m.id === id) ? id : 'classic';
    } catch (e) {
        return 'classic';
    }
}

export function saveLocalModeId(id) {
    try {
        if (GAME_MODES.some(m => m.id === id)) {
            localStorage.setItem(MODE_STORAGE_KEY, id);
        }
    } catch (e) {}
}
