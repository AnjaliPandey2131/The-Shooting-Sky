/* -------------------------------------------------------------
   SHOOTING STARS - Controlled Character Abilities
   Balanced, cooldown-gated perks selectable in Armory.
   ------------------------------------------------------------- */

export const ABILITY_STORAGE_KEY = 'shooting_stars_ability';

export const ABILITIES = [
    {
        id: 'dash',
        name: 'Starlight Dash',
        cost: 0,
        cooldown: 8,
        activeDuration: 0.22,
        desc: 'Press Shift/E (or ⚡ button) for a quick horizontal dash burst (8s CD).'
    },
    {
        id: 'aegis',
        name: 'Aegis Reserve',
        cost: 100,
        cooldown: 0,
        activeDuration: 0,
        desc: 'Start each run with +1 Shield Charge (when shields are enabled).'
    },
    {
        id: 'magnet_aura',
        name: 'Magnet Aura',
        cost: 150,
        cooldown: 0,
        activeDuration: 0,
        desc: 'Gently pulls nearby coins within 75px toward you.'
    }
];

export function getAbilityById(id) {
    return ABILITIES.find(a => a.id === id) || ABILITIES[0];
}

export function getSavedAbilityId() {
    try {
        const id = localStorage.getItem(ABILITY_STORAGE_KEY);
        return ABILITIES.some(a => a.id === id) ? id : 'dash';
    } catch (e) {
        return 'dash';
    }
}

export function saveLocalAbilityId(id) {
    try {
        if (ABILITIES.some(a => a.id === id)) {
            localStorage.setItem(ABILITY_STORAGE_KEY, id);
        }
    } catch (e) {}
}
