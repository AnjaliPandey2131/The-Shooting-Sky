/* -------------------------------------------------------------
   SHOOTING SKY — Moon Base Astronaut Palette
   Cool white/grey lunar EVA palette (zero Mars-red accents).
   Skins subtly tint only the chest crest, pack dot & motion trail.
   ------------------------------------------------------------- */

export const MOON_ASTRONAUT_COLORS = Object.freeze({
    suitWhite: '#f1f5f9',
    suitWhiteBright: '#f8fafc',
    suitShade: '#cbd5e1',
    lunarDust: '#94a3b8',
    packGrey: '#64748b',
    packDark: '#475569',
    bootSole: '#334155',
    nozzle: '#1e293b',
    outlineDark: '#475569',
    outlineLight: '#1e293b',
    visorTop: '#fef08a',
    visorMid: '#f59e0b',
    visorLow: '#b45309',
    visorDeep: '#78350f',
    visorShine: '#fef9c3',
    crestCyan: '#38bdf8',
    crestCore: '#e0f2fe',
    damageAccent: '#fb7185'
});

/**
 * Resolves theme- and skin-aware colour tokens for the Moon Base astronaut.
 * Preserves crisp white/grey EVA readability in both dark & light themes.
 */
export function getMoonAstronautPalette({ isLightTheme = false, skin = null, damaged = false } = {}) {
    const customAccent = skin && skin.id && skin.id !== 'cyan' ? skin.glow : null;
    const baseOutline = isLightTheme ? MOON_ASTRONAUT_COLORS.outlineLight : MOON_ASTRONAUT_COLORS.outlineDark;

    return {
        suitFront: MOON_ASTRONAUT_COLORS.suitWhite,
        suitFrontBright: MOON_ASTRONAUT_COLORS.suitWhiteBright,
        suitBack: MOON_ASTRONAUT_COLORS.suitShade,
        lunarDust: MOON_ASTRONAUT_COLORS.lunarDust,
        packBody: MOON_ASTRONAUT_COLORS.lunarDust,
        packTrim: MOON_ASTRONAUT_COLORS.packGrey,
        joint: MOON_ASTRONAUT_COLORS.packGrey,
        bootSole: MOON_ASTRONAUT_COLORS.bootSole,
        nozzle: MOON_ASTRONAUT_COLORS.nozzle,
        outline: damaged ? MOON_ASTRONAUT_COLORS.damageAccent : baseOutline,
        visorTop: MOON_ASTRONAUT_COLORS.visorTop,
        visorMid: MOON_ASTRONAUT_COLORS.visorMid,
        visorLow: MOON_ASTRONAUT_COLORS.visorLow,
        visorDeep: MOON_ASTRONAUT_COLORS.visorDeep,
        visorShine: MOON_ASTRONAUT_COLORS.visorShine,
        crestAccent: customAccent || MOON_ASTRONAUT_COLORS.crestCyan,
        crestCore: MOON_ASTRONAUT_COLORS.crestCore,
        thrusterCore: MOON_ASTRONAUT_COLORS.crestCore,
        thrusterEdge: customAccent || MOON_ASTRONAUT_COLORS.crestCyan,
        trail: skin?.trail || MOON_ASTRONAUT_COLORS.crestCyan,
        trailGlow: skin?.glow || MOON_ASTRONAUT_COLORS.crestCyan,
        damageAccent: MOON_ASTRONAUT_COLORS.damageAccent,
        shadowFill: isLightTheme ? 'rgba(15, 23, 42, 0.25)' : 'rgba(2, 6, 23, 0.52)'
    };
}
