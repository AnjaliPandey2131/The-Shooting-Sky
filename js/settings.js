/* -------------------------------------------------------------
   SHOOTING STARS - Player Settings & Accessibility Module
   Persists mobile touch control presets, opacity, haptics,
   reduced motion, and performance mode in localStorage.
   ------------------------------------------------------------- */

const SETTINGS_KEY = 'shooting_stars_settings_v2';

export const DEFAULT_SETTINGS = {
    touchLayout: 'standard',   // 'standard' | 'compact' | 'wide'
    touchSize: 'normal',       // 'normal' | 'large'
    touchOpacity: 0.65,        // 0.45 | 0.65 | 0.85
    haptics: true,             // true | false
    reducedMotion: false,      // true | false
    performanceMode: false,    // true | false
    navStyle: 'arrows'         // 'arrows' | 'wasd'
};

export function loadSettings() {
    try {
        const raw = localStorage.getItem(SETTINGS_KEY);
        if (!raw) return { ...DEFAULT_SETTINGS };
        const parsed = JSON.parse(raw);
        return {
            touchLayout: ['standard', 'compact', 'wide'].includes(parsed.touchLayout) ? parsed.touchLayout : DEFAULT_SETTINGS.touchLayout,
            touchSize: ['normal', 'large'].includes(parsed.touchSize) ? parsed.touchSize : DEFAULT_SETTINGS.touchSize,
            touchOpacity: [0.45, 0.65, 0.85].includes(Number(parsed.touchOpacity)) ? Number(parsed.touchOpacity) : DEFAULT_SETTINGS.touchOpacity,
            haptics: typeof parsed.haptics === 'boolean' ? parsed.haptics : DEFAULT_SETTINGS.haptics,
            reducedMotion: typeof parsed.reducedMotion === 'boolean' ? parsed.reducedMotion : DEFAULT_SETTINGS.reducedMotion,
            performanceMode: typeof parsed.performanceMode === 'boolean' ? parsed.performanceMode : DEFAULT_SETTINGS.performanceMode,
            navStyle: ['arrows', 'wasd'].includes(parsed.navStyle) ? parsed.navStyle : DEFAULT_SETTINGS.navStyle
        };
    } catch (e) {
        return { ...DEFAULT_SETTINGS };
    }
}

export function saveSettings(nextSettings) {
    const merged = { ...DEFAULT_SETTINGS, ...nextSettings };
    try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(merged));
    } catch (e) {}
    applySettingsToDOM(merged);
    return merged;
}

export function applySettingsToDOM(settings = loadSettings()) {
    const body = document.body;
    if (!body) return;

    body.classList.remove('touch-layout-standard', 'touch-layout-compact', 'touch-layout-wide');
    body.classList.add(`touch-layout-${settings.touchLayout}`);

    body.classList.remove('touch-size-normal', 'touch-size-large');
    body.classList.add(`touch-size-${settings.touchSize}`);

    body.classList.toggle('reduced-motion', Boolean(settings.reducedMotion));
    body.classList.toggle('perf-mode', Boolean(settings.performanceMode));

    document.documentElement.style.setProperty('--touch-opacity', String(settings.touchOpacity ?? 0.65));
}
