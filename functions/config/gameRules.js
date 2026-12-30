/* -------------------------------------------------------------
   SHOOTING SKY — Server-Side Game Rules & Catalog Mirror
   Mirrors js/gameRegistry.js, js/worlds.js, js/missions.js,
   js/achievements.js, and js/progression.js (exact source of truth).
   ------------------------------------------------------------- */

export const CURRENT_RULESET_VERSION = '2.0.0';

// Server-side session submission windows (does NOT alter gameplay duration or pause mechanics).
export const MAX_OPEN_SESSION_AGE_MS = 4 * 60 * 60 * 1000;   // 4 hours (classic, challenge, daily_seed)
export const MAX_TIMED_SESSION_AGE_MS = 30 * 60 * 1000;      // 30 minutes (time_attack_60, time_attack_120)

export const WORLDS = {
    earth: { id: 'earth', name: 'Earth Orbit',  coinMult: 1 },
    moon:  { id: 'moon',  name: 'Moon Base',    coinMult: 1 },
    mars:  { id: 'mars',  name: 'Mars Storm',   coinMult: 1 },
    cyber: { id: 'cyber', name: 'Cyber Void',   coinMult: 2 },
    abyss: { id: 'abyss', name: 'Abyss Ocean',  coinMult: 1 }
};

export const MODES = {
    classic: {
        modeId: 'classic',
        gameMode: 'CLASSIC_SURVIVAL',
        difficulty: 'NORMAL',
        duration: null,
        maxStage: 5,
        stageStepSec: 30,
        scoreMult: 1.0,
        maxPlausibleScorePerSec: 900,
        maxCoinsPerSec: 1.2,
        xpMult: 1.0,
        xpCompletionBonus: 0,
        coinBonusOnComplete: 0
    },
    time_attack_120: {
        modeId: 'time_attack_120',
        gameMode: 'TIME_ATTACK_MODERATE',
        difficulty: 'MODERATE',
        duration: 120,
        maxStage: 4,
        stageStepSec: 30,
        scoreMult: 1.25,
        maxPlausibleScorePerSec: 1100,
        maxCoinsPerSec: 1.5,
        xpMult: 1.2,
        xpCompletionBonus: 120,
        coinBonusOnComplete: 15
    },
    time_attack_60: {
        modeId: 'time_attack_60',
        gameMode: 'TIME_ATTACK_HARD',
        difficulty: 'HARD',
        duration: 60,
        maxStage: 4,
        stageStepSec: 15,
        scoreMult: 1.75,
        maxPlausibleScorePerSec: 1400,
        maxCoinsPerSec: 1.8,
        xpMult: 1.5,
        xpCompletionBonus: 260,
        coinBonusOnComplete: 40
    },
    challenge: {
        modeId: 'challenge',
        gameMode: 'CHALLENGE_MODE',
        difficulty: 'HARD',
        duration: null,
        maxStage: 6,
        stageStepSec: 30,
        scoreMult: 1.6,
        maxPlausibleScorePerSec: 1200,
        maxCoinsPerSec: 1.35,
        xpMult: 1.35,
        xpCompletionBonus: 0,
        coinBonusOnComplete: 0
    },
    daily_seed: {
        modeId: 'daily_seed',
        gameMode: 'DAILY_SEED',
        difficulty: 'NORMAL',
        duration: null,
        maxStage: 5,
        stageStepSec: 30,
        scoreMult: 1.2,
        maxPlausibleScorePerSec: 1000,
        maxCoinsPerSec: 1.2,
        xpMult: 1.2,
        xpCompletionBonus: 0,
        coinBonusOnComplete: 0
    }
};

export const SEASONAL_EVENT_XP_MULT = 1.2;

export const MISSION_DEFS = [
    { id: 'coins15',   target: 15, reward: 25, type: 'single_run_coins' },
    { id: 'survive45', target: 45, reward: 30, type: 'single_run_time' },
    { id: 'play2',     target: 2,  reward: 20, type: 'daily_games' }
];

export const WEEKLY_MISSION_DEFS = [
    { id: 'weekly_games_10',    target: 10,  rewardCoins: 100, rewardGems: 1, type: 'weekly_games' },
    { id: 'weekly_coins_120',   target: 120, rewardCoins: 120, rewardGems: 1, type: 'weekly_coins' },
    { id: 'weekly_nearmiss_15', target: 15,  rewardCoins: 90,  rewardGems: 2, type: 'weekly_nearmiss' }
];

export const ACHIEVEMENTS = [
    { id: 'first_flight',   rewardCoins: 20,  rewardGems: 0, check: (p) => (p.totalGames || 0) >= 1 },
    { id: 'veteran_10',     rewardCoins: 50,  rewardGems: 1, check: (p) => (p.totalGames || 0) >= 10 },
    { id: 'score_5k',       rewardCoins: 40,  rewardGems: 0, check: (p, r) => (r.score || 0) >= 5000 || (p.bestScore || 0) >= 5000 },
    { id: 'score_25k',      rewardCoins: 100, rewardGems: 2, check: (p, r) => (r.score || 0) >= 25000 || (p.bestScore || 0) >= 25000 },
    { id: 'coins_100',      rewardCoins: 35,  rewardGems: 0, check: (p) => (p.totalCoins || 0) >= 100 },
    { id: 'coins_500',      rewardCoins: 90,  rewardGems: 1, check: (p) => (p.totalCoins || 0) >= 500 },
    { id: 'combo_5',        rewardCoins: 45,  rewardGems: 1, check: (p, r) => (r.maxCombo || 0) >= 5 || (p.bestCombo || 0) >= 5 },
    { id: 'nearmiss_25',    rewardCoins: 60,  rewardGems: 1, check: (p) => (p.totalNearMisses || 0) >= 25 },
    { id: 'boss_slayer',    rewardCoins: 75,  rewardGems: 2, check: (p, r) => (r.bossesDefeated || 0) >= 1 || (p.bossesDefeated || 0) >= 1 },
    { id: 'abyss_explorer', rewardCoins: 60,  rewardGems: 1, check: (p, r) => r.worldId === 'abyss' && (r.survivalTime || 0) >= 45 },
    { id: 'challenge_hero', rewardCoins: 80,  rewardGems: 1, check: (p, r) => r.mode === 'challenge' && (r.score || 0) >= 3000 },
    { id: 'streak_3',       rewardCoins: 50,  rewardGems: 1, check: (p) => (p.bestStreak || 0) >= 3 }
];

export function resolveGameId(worldId, modeId) {
    const w = (WORLDS[worldId] ? worldId : 'earth').toUpperCase();
    if (modeId === 'classic') return `${w}_CLASSIC_NORMAL`;
    if (modeId === 'time_attack_120') return `${w}_TIME_ATTACK_120_MODERATE`;
    if (modeId === 'time_attack_60') return `${w}_TIME_ATTACK_60_HARD`;
    if (modeId === 'challenge') return `${w}_CHALLENGE_HARD`;
    if (modeId === 'daily_seed') return `${w}_DAILY_SEED_NORMAL`;
    return null;
}

export function getTodayKey(date = new Date()) {
    const y = date.getUTCFullYear();
    const m = String(date.getUTCMonth() + 1).padStart(2, '0');
    const d = String(date.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

export function getYesterdayKey(date = new Date()) {
    return getTodayKey(new Date(date.getTime() - 86400000));
}

export function getIsoWeekKey(date = new Date()) {
    const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
    const dayNum = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
    return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/* ── Authoritative Economy Catalogs (mirrors js/skins.js, js/abilities.js, js/rewards.js) ── */
export const SKINS = Object.freeze({
    cyan:    Object.freeze({ id: 'cyan',    name: 'Cosmic Cyan',    cost: 0 }),
    gold:    Object.freeze({ id: 'gold',    name: 'Solar Gold',     cost: 50 }),
    crimson: Object.freeze({ id: 'crimson', name: 'Crimson Blaze',  cost: 120 }),
    emerald: Object.freeze({ id: 'emerald', name: 'Matrix Emerald', cost: 200 }),
    violet:  Object.freeze({ id: 'violet',  name: 'Phantom Violet', cost: 350 })
});

export const ABILITIES = Object.freeze({
    dash:        Object.freeze({ id: 'dash',        name: 'Starlight Dash', cost: 0 }),
    aegis:       Object.freeze({ id: 'aegis',       name: 'Aegis Reserve',  cost: 100 }),
    magnet_aura: Object.freeze({ id: 'magnet_aura', name: 'Magnet Aura',    cost: 150 })
});

export const DAILY_REWARDS = Object.freeze([
    Object.freeze({ day: 1, coins: 20,  gems: 0 }),
    Object.freeze({ day: 2, coins: 30,  gems: 0 }),
    Object.freeze({ day: 3, coins: 15,  gems: 1 }),
    Object.freeze({ day: 4, coins: 50,  gems: 0 }),
    Object.freeze({ day: 5, coins: 25,  gems: 2 }),
    Object.freeze({ day: 6, coins: 75,  gems: 0 }),
    Object.freeze({ day: 7, coins: 100, gems: 3 })
]);

/**
 * Mirrors js/rewards.js normalizeDailyRewardState().
 * NOTE: Server intentionally uses UTC YYYY-MM-DD (`getTodayKey`/`getYesterdayKey`)
 * to prevent client timezone/clock manipulation for double claims.
 */
export function normalizeDailyRewardStateServer(rawState, todayDate, yesterdayDate) {
    const raw = rawState || {};
    const lastClaimDate = typeof raw.lastClaimDate === 'string' ? raw.lastClaimDate : '';
    let streakDay = Math.max(0, Math.min(7, Math.floor(raw.streakDay || 0)));

    const claimedToday = lastClaimDate === todayDate;
    let nextDay = 1;

    if (claimedToday) {
        nextDay = streakDay;
    } else if (lastClaimDate === yesterdayDate) {
        nextDay = streakDay >= 7 ? 1 : streakDay + 1;
    } else {
        nextDay = 1;
        streakDay = 0;
    }

    return {
        streakDay,
        lastClaimDate,
        claimedToday,
        nextDay,
        reward: DAILY_REWARDS[nextDay - 1]
    };
}
