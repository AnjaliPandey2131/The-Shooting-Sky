/* -------------------------------------------------------------
   SHOOTING STARS - Unlockable Worlds Configuration
   Single source of truth for the 5 cosmic worlds: unlock thresholds,
   physics twists, visual themes, region mapping, hazards, and boss.
   ------------------------------------------------------------- */

export const WORLD_STORAGE_KEY = 'shooting_stars_world';

export const WORLDS = [
    {
        id: 'earth',
        name: 'Earth Orbit',
        icon: '🌍',
        region: 'earth',
        previewImage: 'assets/stitch/worlds/image_1.png',
        unlockScore: 0,
        unlockCoins: 0,
        twistLabel: 'Classic Survival',
        description: 'Balanced gravity & standard meteor showers.',
        gravityMult: 1.0,
        hazardSpeedMult: 1.0,
        coinMult: 1,
        hasWind: false,
        hasCurrents: false,
        gradient: ['#0b2746', '#001d3d'],
        theme: {
            bgStart: '#0b2746',
            bgEnd: '#001d3d',
            platformFill: '#1e293b',
            platformStroke: '#3b82f6',
            platformRail: '#00f0ff',
            floatingFill: '#172033',
            floatingStroke: '#38bdf8',
            floatingRail: '#00f0ff',
            planetSize: 150,
            planetBase: '#315f9d',
            planetLight: '#77a9d8',
            accent: '#38bdf8'
        },
        hazardOverrides: null,
        boss: {
            name: 'COSMIC SENTINEL',
            style: 'sentinel',
            accent: '#f43f5e',
            core: '#fb923c',
            projectileSpeed: 350
        }
    },
    {
        id: 'moon',
        name: 'Moon Base',
        icon: '🌕',
        region: 'moon',
        previewImage: 'assets/stitch/worlds/image_2.png',
        unlockScore: 5000,
        unlockCoins: 50,
        twistLabel: 'Low Gravity',
        description: 'Higher jumps and floatier lunar descent.',
        gravityMult: 0.72,
        hazardSpeedMult: 1.0,
        coinMult: 1,
        hasWind: false,
        hasCurrents: false,
        gradient: ['#1e2436', '#0d111a'],
        theme: {
            bgStart: '#1e2436',
            bgEnd: '#0d111a',
            platformFill: '#242c3d',
            platformStroke: '#94a3b8',
            platformRail: '#e2e8f0',
            floatingFill: '#1e2536',
            floatingStroke: '#cbd5e1',
            floatingRail: '#f1f5f9',
            planetSize: 140,
            planetBase: '#64748b',
            planetLight: '#e2e8f0',
            accent: '#cbd5e1'
        },
        hazardOverrides: null,
        boss: {
            name: 'COSMIC SENTINEL',
            style: 'sentinel',
            accent: '#f43f5e',
            core: '#fb923c',
            projectileSpeed: 350
        }
    },
    {
        id: 'mars',
        name: 'Mars Storm',
        icon: '🔴',
        region: 'mars',
        previewImage: 'assets/stitch/worlds/image_3.png',
        unlockScore: 15000,
        unlockCoins: 150,
        twistLabel: 'Wind Gusts',
        description: 'Periodic crimson gusts push you sideways.',
        gravityMult: 1.0,
        hazardSpeedMult: 1.05,
        coinMult: 1,
        hasWind: true,
        hasCurrents: false,
        gradient: ['#4a1c18', '#220a09'],
        theme: {
            bgStart: '#4a1c18',
            bgEnd: '#220a09',
            platformFill: '#3b1d1a',
            platformStroke: '#ea580c',
            platformRail: '#fb923c',
            floatingFill: '#331917',
            floatingStroke: '#f97316',
            floatingRail: '#fdba74',
            planetSize: 130,
            planetBase: '#b04c2a',
            planetLight: '#ffa45b',
            accent: '#fb923c'
        },
        hazardOverrides: null,
        boss: {
            name: 'COSMIC SENTINEL',
            style: 'sentinel',
            accent: '#f43f5e',
            core: '#fb923c',
            projectileSpeed: 350
        }
    },
    {
        id: 'cyber',
        name: 'Cyber Void',
        icon: '👾',
        region: 'cyber',
        previewImage: 'assets/stitch/worlds/image_4.png',
        unlockScore: 30000,
        unlockCoins: 300,
        twistLabel: 'Fast + 2x Coins',
        description: 'Faster hazards, neon synth grid, 2x coin value!',
        gravityMult: 1.0,
        hazardSpeedMult: 1.25,
        coinMult: 2,
        hasWind: false,
        hasCurrents: false,
        gradient: ['#2b0b42', '#0e041a'],
        theme: {
            bgStart: '#2b0b42',
            bgEnd: '#0e041a',
            platformFill: '#241138',
            platformStroke: '#c026d3',
            platformRail: '#e879f9',
            floatingFill: '#1f0e33',
            floatingStroke: '#d946ef',
            floatingRail: '#22d3ee',
            planetSize: 145,
            planetBase: '#5a2e8e',
            planetLight: '#e879f9',
            accent: '#e879f9'
        },
        hazardOverrides: null,
        boss: {
            name: 'COSMIC SENTINEL',
            style: 'sentinel',
            accent: '#e879f9',
            core: '#9333ea',
            projectileSpeed: 350
        }
    },
    {
        id: 'abyss',
        name: 'Abyss Ocean',
        icon: '🌊',
        region: 'abyss',
        previewImage: 'assets/stitch/worlds/image_5.png',
        unlockScore: 10000,
        unlockCoins: 80,
        twistLabel: 'Currents + Boss',
        description: 'Bioluminescent deep sea, telegraphed currents & Leviathan boss!',
        gravityMult: 0.82,
        hazardSpeedMult: 0.95,
        coinMult: 1.5,
        hasWind: false,
        hasCurrents: true,
        gradient: ['#042f4b', '#021224'],
        theme: {
            bgStart: '#042f4b',
            bgEnd: '#021224',
            platformFill: '#0b2538',
            platformStroke: '#0ea5e9',
            platformRail: '#22d3ee',
            floatingFill: '#082032',
            floatingStroke: '#06b6d4',
            floatingRail: '#34d399',
            planetSize: 145,
            planetBase: '#0c4a6e',
            planetLight: '#22d3ee',
            accent: '#22d3ee'
        },
        hazardOverrides: {
            chance: 0.55,
            types: [
                { type: 'JELLYFISH', weight: 0.55 },
                { type: 'MINE', weight: 0.45 }
            ]
        },
        boss: {
            name: 'ABYSSAL LEVIATHAN',
            style: 'leviathan',
            accent: '#22d3ee',
            core: '#0ea5e9',
            projectileSpeed: 310
        }
    }
];

export function getWorldById(id) {
    return WORLDS.find(w => w.id === id) || WORLDS[0];
}

export function getWorldTheme(id) {
    return getWorldById(id).theme || WORLDS[0].theme;
}

export function getWorldRegion(id) {
    return getWorldById(id).region || 'earth';
}

export function isWorldUnlocked(world, bestScore = 0, totalCoins = 0, unlockedList = []) {
    if (world.unlockScore === 0 && world.unlockCoins === 0) return true;
    if (Array.isArray(unlockedList) && unlockedList.includes(world.id)) return true;
    return bestScore >= world.unlockScore || totalCoins >= world.unlockCoins;
}

export function computeUnlockedWorlds(bestScore = 0, totalCoins = 0, existing = []) {
    const set = new Set(Array.isArray(existing) ? existing : ['earth']);
    set.add('earth');
    for (const w of WORLDS) {
        if (bestScore >= w.unlockScore || totalCoins >= w.unlockCoins) {
            set.add(w.id);
        }
    }
    return Array.from(set);
}

export function getSavedWorldId() {
    try {
        const id = localStorage.getItem(WORLD_STORAGE_KEY);
        return WORLDS.some(w => w.id === id) ? id : 'earth';
    } catch (e) {
        return 'earth';
    }
}

export function saveLocalWorldId(id) {
    try {
        if (WORLDS.some(w => w.id === id)) {
            localStorage.setItem(WORLD_STORAGE_KEY, id);
        }
    } catch (e) {}
}
