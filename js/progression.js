/* -------------------------------------------------------------
   SHOOTING STARS - XP & Player Level Progression
   Deterministic level curve + run XP calculation.
   ------------------------------------------------------------- */

const LEVEL_TITLES = [
    'Cadet',
    'Starlight Runner',
    'Orbital Scout',
    'Meteor Dodger',
    'Solar Pilot',
    'Void Navigator',
    'Nebula Ace',
    'Cosmic Guardian',
    'Astral Legend',
    'Celestial Master'
];

export function xpForLevel(level) {
    if (level <= 1) return 0;
    // Smooth quadratic curve: Lv2=250, Lv3=650, Lv4=1200...
    return Math.floor(150 * (level - 1) + 50 * (level - 1) * (level - 1));
}

export function getLevelFromXp(totalXp = 0) {
    const xp = Math.max(0, Math.floor(totalXp || 0));
    let level = 1;
    while (level < 99 && xp >= xpForLevel(level + 1)) {
        level++;
    }
    const floorXp = xpForLevel(level);
    const nextXp = xpForLevel(level + 1);
    const span = Math.max(1, nextXp - floorXp);
    const progressPct = Math.min(100, Math.max(0, ((xp - floorXp) / span) * 100));
    const title = LEVEL_TITLES[Math.min(LEVEL_TITLES.length - 1, Math.floor((level - 1) / 2))];

    return {
        level,
        xp,
        currentLevelXp: xp - floorXp,
        nextLevelSpan: span,
        progressPct,
        title
    };
}

export function calculateRunXp({ score = 0, survivalTime = 0, coinsCollected = 0, nearMissCount = 0, bossesDefeated = 0 }) {
    const base = 25;
    const fromScore = Math.floor(score / 120);
    const fromTime = Math.floor(survivalTime * 1.2);
    const fromCoins = coinsCollected * 4;
    const fromNearMiss = nearMissCount * 10;
    const fromBoss = bossesDefeated * 120;
    return Math.max(15, base + fromScore + fromTime + fromCoins + fromNearMiss + fromBoss);
}
