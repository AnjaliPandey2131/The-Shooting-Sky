/* -------------------------------------------------------------
   SHOOTING STARS - Daily Mini-Missions
   3 achievable daily tasks that reset every local YYYY-MM-DD day.
   ------------------------------------------------------------- */

export const MISSION_DEFS = [
    {
        id: 'coins15',
        title: 'Collect 15 Coins in a single run',
        target: 15,
        reward: 25,
        type: 'single_run_coins'
    },
    {
        id: 'survive45',
        title: 'Survive for 45 seconds',
        target: 45,
        reward: 30,
        type: 'single_run_time'
    },
    {
        id: 'play2',
        title: 'Play 2 Games today',
        target: 2,
        reward: 20,
        type: 'daily_games'
    }
];

export function createFreshDailyMissions(dateStr) {
    const progress = {};
    const completed = {};
    for (const m of MISSION_DEFS) {
        progress[m.id] = 0;
        completed[m.id] = false;
    }
    return {
        date: dateStr,
        progress,
        completed
    };
}

export function normalizeDailyMissions(rawState, todayDate) {
    if (!rawState || rawState.date !== todayDate) {
        return createFreshDailyMissions(todayDate);
    }
    const base = createFreshDailyMissions(todayDate);
    for (const m of MISSION_DEFS) {
        base.progress[m.id] = Math.max(0, Math.floor(rawState.progress?.[m.id] || 0));
        base.completed[m.id] = Boolean(rawState.completed?.[m.id]);
    }
    return base;
}

export function evaluateDailyMissions(rawState, todayDate, runStats) {
    const next = normalizeDailyMissions(rawState, todayDate);
    let bonusCoinsEarned = 0;

    const coins = Math.max(0, Math.floor(runStats?.coinsCollected || 0));
    const time = Math.max(0, Math.floor(runStats?.survivalTime || 0));

    for (const m of MISSION_DEFS) {
        if (m.type === 'single_run_coins') {
            next.progress[m.id] = Math.min(m.target, Math.max(next.progress[m.id], coins));
        } else if (m.type === 'single_run_time') {
            next.progress[m.id] = Math.min(m.target, Math.max(next.progress[m.id], time));
        } else if (m.type === 'daily_games') {
            next.progress[m.id] = Math.min(m.target, next.progress[m.id] + 1);
        }

        if (!next.completed[m.id] && next.progress[m.id] >= m.target) {
            next.completed[m.id] = true;
            bonusCoinsEarned += m.reward;
        }
    }

    return { nextMissionsState: next, bonusCoinsEarned };
}

// ── Weekly Missions & Seasonal Event ──────────────────────────────────────────
export const WEEKLY_MISSION_DEFS = [
    {
        id: 'weekly_games_10',
        title: 'Play 10 Games this week',
        target: 10,
        rewardCoins: 100,
        rewardGems: 1,
        type: 'weekly_games'
    },
    {
        id: 'weekly_coins_120',
        title: 'Collect 120 Coins this week',
        target: 120,
        rewardCoins: 120,
        rewardGems: 1,
        type: 'weekly_coins'
    },
    {
        id: 'weekly_nearmiss_15',
        title: 'Trigger 15 Near Misses this week',
        target: 15,
        rewardCoins: 90,
        rewardGems: 2,
        type: 'weekly_nearmiss'
    }
];

export const SEASONAL_EVENT = {
    id: 'cosmic_surge_s1',
    name: 'Cosmic Surge Event',
    subtitle: 'All runs grant +20% bonus XP & weekly gem rewards!',
    xpMult: 1.2
};

export function getIsoWeekKey(date = new Date()) {
    const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    const dayNum = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
    return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function createFreshWeeklyMissions(weekKey) {
    const progress = {};
    const completed = {};
    for (const m of WEEKLY_MISSION_DEFS) {
        progress[m.id] = 0;
        completed[m.id] = false;
    }
    return { week: weekKey, progress, completed };
}

export function normalizeWeeklyMissions(rawState, weekKey) {
    if (!rawState || rawState.week !== weekKey) {
        return createFreshWeeklyMissions(weekKey);
    }
    const base = createFreshWeeklyMissions(weekKey);
    for (const m of WEEKLY_MISSION_DEFS) {
        base.progress[m.id] = Math.max(0, Math.floor(rawState.progress?.[m.id] || 0));
        base.completed[m.id] = Boolean(rawState.completed?.[m.id]);
    }
    return base;
}

export function evaluateWeeklyMissions(rawState, weekKey, runStats) {
    const next = normalizeWeeklyMissions(rawState, weekKey);
    let bonusCoinsEarned = 0;
    let bonusGemsEarned = 0;

    const coins = Math.max(0, Math.floor(runStats?.coinsCollected || 0));
    const nearMiss = Math.max(0, Math.floor(runStats?.nearMissCount || 0));

    for (const m of WEEKLY_MISSION_DEFS) {
        if (m.type === 'weekly_games') {
            next.progress[m.id] = Math.min(m.target, next.progress[m.id] + 1);
        } else if (m.type === 'weekly_coins') {
            next.progress[m.id] = Math.min(m.target, next.progress[m.id] + coins);
        } else if (m.type === 'weekly_nearmiss') {
            next.progress[m.id] = Math.min(m.target, next.progress[m.id] + nearMiss);
        }

        if (!next.completed[m.id] && next.progress[m.id] >= m.target) {
            next.completed[m.id] = true;
            bonusCoinsEarned += m.rewardCoins;
            bonusGemsEarned += m.rewardGems;
        }
    }

    return { nextWeeklyState: next, bonusCoinsEarned, bonusGemsEarned };
}
