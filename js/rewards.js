/* -------------------------------------------------------------
   SHOOTING STARS - 7-Day Daily Reward Calendar
   Escalating Coins & Gems claimable once per local YYYY-MM-DD day.
   ------------------------------------------------------------- */

export const DAILY_REWARDS = [
    { day: 1, coins: 20,  gems: 0, label: '20 Coins' },
    { day: 2, coins: 30,  gems: 0, label: '30 Coins' },
    { day: 3, coins: 15,  gems: 1, label: '15 Coins + 1 Gem' },
    { day: 4, coins: 50,  gems: 0, label: '50 Coins' },
    { day: 5, coins: 25,  gems: 2, label: '25 Coins + 2 Gems' },
    { day: 6, coins: 75,  gems: 0, label: '75 Coins' },
    { day: 7, coins: 100, gems: 3, label: '100 Coins + 3 Gems' }
];

export function normalizeDailyRewardState(rawState, todayDate, yesterdayDate) {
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
        // Missed a day or brand new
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
