/* -------------------------------------------------------------
   SHOOTING STARS - Achievements System (12 Milestones)
   Evaluated atomically at run end; prevents duplicate rewards.
   ------------------------------------------------------------- */

export const ACHIEVEMENTS = [
    { id: 'first_flight',   title: 'First Flight',      desc: 'Complete your first run.',               rewardCoins: 20,  rewardGems: 0, check: (p) => (p.totalGames || 0) >= 1 },
    { id: 'veteran_10',     title: 'Star Veteran',      desc: 'Play 10 total games.',                   rewardCoins: 50,  rewardGems: 1, check: (p) => (p.totalGames || 0) >= 10 },
    { id: 'score_5k',       title: 'Orbit Breaker',     desc: 'Reach 5,000 score in a run.',            rewardCoins: 40,  rewardGems: 0, check: (p, r) => (r.score || 0) >= 5000 || (p.bestScore || 0) >= 5000 },
    { id: 'score_25k',      title: 'Celestial Ace',     desc: 'Reach 25,000 score in a run.',           rewardCoins: 100, rewardGems: 2, check: (p, r) => (r.score || 0) >= 25000 || (p.bestScore || 0) >= 25000 },
    { id: 'coins_100',      title: 'Coin Hoarder',      desc: 'Collect 100 total coins.',               rewardCoins: 35,  rewardGems: 0, check: (p) => (p.totalCoins || 0) >= 100 },
    { id: 'coins_500',      title: 'Treasure Hunter',   desc: 'Collect 500 total coins.',               rewardCoins: 90,  rewardGems: 1, check: (p) => (p.totalCoins || 0) >= 500 },
    { id: 'combo_5',        title: 'Close Shave',       desc: 'Hit a 5x Near-Miss Combo in one run.',   rewardCoins: 45,  rewardGems: 1, check: (p, r) => (r.maxCombo || 0) >= 5 || (p.bestCombo || 0) >= 5 },
    { id: 'nearmiss_25',    title: 'Untouchable',       desc: 'Achieve 25 total near misses.',          rewardCoins: 60,  rewardGems: 1, check: (p) => (p.totalNearMisses || 0) >= 25 },
    { id: 'boss_slayer',    title: 'Boss Slayer',       desc: 'Defeat your first Boss.',                rewardCoins: 75,  rewardGems: 2, check: (p, r) => (r.bossesDefeated || 0) >= 1 || (p.bossesDefeated || 0) >= 1 },
    { id: 'abyss_explorer', title: 'Abyss Explorer',    desc: 'Survive 45s in Abyss Ocean.',            rewardCoins: 60,  rewardGems: 1, check: (p, r) => r.worldId === 'abyss' && (r.survivalTime || 0) >= 45 },
    { id: 'challenge_hero', title: 'Iron Will',         desc: 'Reach 3,000 pts in Challenge Mode.',     rewardCoins: 80,  rewardGems: 1, check: (p, r) => r.mode === 'challenge' && (r.score || 0) >= 3000 },
    { id: 'streak_3',       title: 'Streak Keeper',     desc: 'Reach a 3-day Daily Play Streak.',       rewardCoins: 50,  rewardGems: 1, check: (p) => (p.bestStreak || 0) >= 3 }
];

export function evaluateAchievements(existingUnlocked = [], nextProfile, runStats = {}) {
    const unlockedSet = new Set(Array.isArray(existingUnlocked) ? existingUnlocked : []);
    const newlyUnlocked = [];
    let bonusCoins = 0;
    let bonusGems = 0;

    for (const ach of ACHIEVEMENTS) {
        if (unlockedSet.has(ach.id)) continue;
        if (ach.check(nextProfile, runStats)) {
            unlockedSet.add(ach.id);
            newlyUnlocked.push(ach);
            bonusCoins += ach.rewardCoins;
            bonusGems += ach.rewardGems;
        }
    }

    return {
        unlockedAchievements: Array.from(unlockedSet),
        newlyUnlocked,
        bonusCoins,
        bonusGems
    };
}
