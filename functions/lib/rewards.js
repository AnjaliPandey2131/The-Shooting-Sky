/* -------------------------------------------------------------
   SHOOTING SKY — Server-Side Reward & Progression Computation
   Mirrors js/progression.js, js/missions.js, js/achievements.js,
   and js/scoring.js exactly (no new invented formulas).
   ------------------------------------------------------------- */

import {
    MODES,
    SEASONAL_EVENT_XP_MULT,
    MISSION_DEFS,
    WEEKLY_MISSION_DEFS,
    ACHIEVEMENTS
} from '../config/gameRules.js';

export function xpForLevel(level) {
    if (level <= 1) return 0;
    return Math.floor(150 * (level - 1) + 50 * (level - 1) * (level - 1));
}

export function getLevelFromXp(totalXp = 0) {
    const xp = Math.max(0, Math.floor(totalXp || 0));
    let level = 1;
    while (level < 99 && xp >= xpForLevel(level + 1)) level++;
    return level;
}

export function calculateTrustedRunXp(run) {
    const modeCfg = MODES[run.mode] || MODES.classic;
    const base = 25;
    const fromScore = Math.floor(run.score / 120);
    const fromTime = Math.floor(run.survivalTime * 1.2);
    const fromCoins = run.coinsCollected * 4;
    const fromNearMiss = run.nearMissCount * 10;
    const fromBoss = run.bossesDefeated * 120;
    const baseXp = Math.max(15, base + fromScore + fromTime + fromCoins + fromNearMiss + fromBoss);
    const completionBonus = run.completionStatus === 'completed' ? (modeCfg.xpCompletionBonus || 0) : 0;
    return Math.max(15, Math.round(baseXp * modeCfg.xpMult * SEASONAL_EVENT_XP_MULT + completionBonus));
}

export function computePerformanceRating(run) {
    const modeCfg = MODES[run.mode] || MODES.classic;
    const isCompleted = run.completionStatus === 'completed';
    if (modeCfg.duration) {
        if (isCompleted && run.energyRemaining >= 40) return 'S';
        if (isCompleted) return 'A';
        return (run.survivalTime / modeCfg.duration) * 100 >= 60 ? 'B' : 'C';
    }
    if (run.survivalTime >= 90 || run.score >= 18000) return 'S';
    if (run.survivalTime >= 50 || run.score >= 8000) return 'A';
    if (run.survivalTime >= 25 || run.score >= 3000) return 'B';
    return 'C';
}

export function evaluateDailyMissionsServer(rawState, todayKey, run) {
    const progress = {};
    const completed = {};
    const isToday = rawState && rawState.date === todayKey;
    for (const m of MISSION_DEFS) {
        progress[m.id] = isToday ? Math.max(0, Math.floor(rawState.progress?.[m.id] || 0)) : 0;
        completed[m.id] = isToday ? Boolean(rawState.completed?.[m.id]) : false;
    }
    let bonusCoinsEarned = 0;
    for (const m of MISSION_DEFS) {
        if (m.type === 'single_run_coins') progress[m.id] = Math.min(m.target, Math.max(progress[m.id], run.coinsCollected));
        else if (m.type === 'single_run_time') progress[m.id] = Math.min(m.target, Math.max(progress[m.id], run.survivalTime));
        else if (m.type === 'daily_games') progress[m.id] = Math.min(m.target, progress[m.id] + 1);
        if (!completed[m.id] && progress[m.id] >= m.target) {
            completed[m.id] = true;
            bonusCoinsEarned += m.reward;
        }
    }
    return { nextMissionsState: { date: todayKey, progress, completed }, bonusCoinsEarned };
}

export function evaluateWeeklyMissionsServer(rawState, weekKey, run) {
    const progress = {};
    const completed = {};
    const sameWeek = rawState && rawState.week === weekKey;
    for (const m of WEEKLY_MISSION_DEFS) {
        progress[m.id] = sameWeek ? Math.max(0, Math.floor(rawState.progress?.[m.id] || 0)) : 0;
        completed[m.id] = sameWeek ? Boolean(rawState.completed?.[m.id]) : false;
    }
    let bonusCoinsEarned = 0;
    let bonusGemsEarned = 0;
    for (const m of WEEKLY_MISSION_DEFS) {
        if (m.type === 'weekly_games') progress[m.id] = Math.min(m.target, progress[m.id] + 1);
        else if (m.type === 'weekly_coins') progress[m.id] = Math.min(m.target, progress[m.id] + run.coinsCollected);
        else if (m.type === 'weekly_nearmiss') progress[m.id] = Math.min(m.target, progress[m.id] + run.nearMissCount);
        if (!completed[m.id] && progress[m.id] >= m.target) {
            completed[m.id] = true;
            bonusCoinsEarned += m.rewardCoins;
            bonusGemsEarned += m.rewardGems;
        }
    }
    return { nextWeeklyState: { week: weekKey, progress, completed }, bonusCoinsEarned, bonusGemsEarned };
}

export function evaluateAchievementsServer(existingUnlocked = [], nextProfile, run) {
    const set = new Set(Array.isArray(existingUnlocked) ? existingUnlocked : []);
    const newlyUnlocked = [];
    let bonusCoins = 0;
    let bonusGems = 0;
    for (const ach of ACHIEVEMENTS) {
        if (set.has(ach.id)) continue;
        if (ach.check(nextProfile, run)) {
            set.add(ach.id);
            newlyUnlocked.push(ach.id);
            bonusCoins += ach.rewardCoins;
            bonusGems += ach.rewardGems;
        }
    }
    return { unlockedAchievements: Array.from(set), newlyUnlocked, bonusCoins, bonusGems };
}
