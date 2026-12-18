/* -------------------------------------------------------------
   SHOOTING SKY — Stitch System Views & Overlays (15, 16, 17)
   Implements 15_settings, 16_how_to_play, and reusable Stitch
   confirmation modal & toast notifications from 17_overlays_states.
   ------------------------------------------------------------- */

import { DEFAULT_SETTINGS, loadSettings, saveSettings } from './settings.js';
import { getTheme, toggleTheme } from './theme.js';
import { sound } from './audio.js';
import { resetTutorial } from './tutorial.js';

let _root = null;
let _callbacks = {};
let _ctx = { user: null, profile: null };
let _confirmHandler = null;

export function getSystemViewsHTML() {
    return `
        <!-- ROUTE 15: 15_settings -->
        <div id="ms-view-settings" class="hidden max-w-3xl mx-auto flex flex-col gap-4">
            <div class="flex flex-col gap-1">
                <span class="font-mono text-mono-sm text-light-primary dark:text-dark-primary uppercase">System Configuration</span>
                <h1 class="font-display text-display-md-mobile md:text-display-md text-light-on-surface dark:text-dark-on-surface">Settings</h1>
            </div>

            <!-- Theme Selection -->
            <section class="p-6 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-4">
                <h2 class="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">Appearance</h2>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button type="button" id="ms-set-theme-dark" class="p-4 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-left flex flex-col gap-1 transition-colors">
                        <span class="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">Midnight Space</span>
                        <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Deep Space #080D18 (Dark)</span>
                    </button>
                    <button type="button" id="ms-set-theme-light" class="p-4 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-left flex flex-col gap-1 transition-colors">
                        <span class="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">Solar Sky</span>
                        <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">High-Contrast Daylight (Light)</span>
                    </button>
                </div>
            </section>

            <!-- Audio Settings -->
            <section class="p-6 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-4">
                <h2 class="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">Audio</h2>
                <label class="flex items-center justify-between gap-4 cursor-pointer">
                    <span class="text-body-md text-light-on-surface dark:text-dark-on-surface">Master Sound &amp; Cosmic Soundtrack</span>
                    <input id="ms-set-sound-toggle" type="checkbox" class="w-5 h-5 rounded accent-cosmic-teal">
                </label>
            </section>

            <!-- Mobile & Touch Controls -->
            <section class="p-6 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-4">
                <h2 class="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">Mobile &amp; Touch Controls</h2>
                <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <label class="flex flex-col gap-1.5">
                        <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Touch Layout</span>
                        <select id="ms-set-touch-layout" class="px-3 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-body-md">
                            <option value="standard">Standard</option>
                            <option value="compact">Compact</option>
                            <option value="wide">Wide</option>
                        </select>
                    </label>
                    <label class="flex flex-col gap-1.5">
                        <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Touch Button Size</span>
                        <select id="ms-set-touch-size" class="px-3 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-body-md">
                            <option value="normal">Normal</option>
                            <option value="large">Large</option>
                        </select>
                    </label>
                    <label class="flex flex-col gap-1.5">
                        <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Touch Opacity</span>
                        <select id="ms-set-touch-opacity" class="px-3 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-body-md">
                            <option value="0.45">Light (45%)</option>
                            <option value="0.65">Medium (65%)</option>
                            <option value="0.85">Bold (85%)</option>
                        </select>
                    </label>
                </div>
                <label class="flex items-center justify-between gap-4 pt-2 cursor-pointer">
                    <span class="text-body-md text-light-on-surface dark:text-dark-on-surface">Haptics Vibration (Mobile)</span>
                    <input id="ms-set-haptics" type="checkbox" class="w-5 h-5 rounded accent-cosmic-teal">
                </label>
            </section>

            <!-- Accessibility & Performance -->
            <section class="p-6 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-4">
                <h2 class="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">Accessibility &amp; Performance</h2>
                <label class="flex items-center justify-between gap-4 cursor-pointer">
                    <span class="text-body-md text-light-on-surface dark:text-dark-on-surface">Reduced Motion</span>
                    <input id="ms-set-reduced-motion" type="checkbox" class="w-5 h-5 rounded accent-cosmic-teal">
                </label>
                <label class="flex items-center justify-between gap-4 cursor-pointer">
                    <span class="text-body-md text-light-on-surface dark:text-dark-on-surface">Performance Mode (Fewer Particles)</span>
                    <input id="ms-set-perf-mode" type="checkbox" class="w-5 h-5 rounded accent-cosmic-teal">
                </label>
            </section>

            <!-- Account & Reset -->
            <section class="p-6 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-wrap items-center justify-between gap-4">
                <div class="flex flex-col">
                    <span id="ms-set-account-name" class="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">Pilot</span>
                    <span class="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Google Auth · Cloud Synced</span>
                </div>
                <div class="flex flex-wrap items-center gap-2">
                    <button type="button" id="ms-set-reset-btn" class="px-4 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm hover:border-solar-amber">Reset Defaults</button>
                    <button type="button" id="ms-set-logout-btn" class="px-4 py-2 rounded bg-dark-error/20 border border-dark-error/60 text-dark-error font-label text-label-sm">Sign Out</button>
                </div>
            </section>
        </div>

        <!-- ROUTE 16: 16_how_to_play -->
        <div id="ms-view-how-to-play" class="hidden max-w-5xl mx-auto flex flex-col gap-6">
            <div class="flex flex-wrap items-end justify-between gap-4">
                <div class="flex flex-col gap-1">
                    <span class="font-mono text-mono-sm text-light-primary dark:text-dark-primary uppercase">Pilot Training Manual</span>
                    <h1 class="font-display text-display-md-mobile md:text-display-md text-light-on-surface dark:text-dark-on-surface">How To Play</h1>
                </div>
                <button type="button" id="ms-htp-tutorial-btn" class="px-5 py-2.5 rounded bg-light-primary dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container font-label text-label-lg hover:opacity-95">Replay Interactive Tutorial</button>
            </div>

            <!-- 4 Core Controls -->
            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <article class="p-5 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-2">
                    <kbd class="w-fit px-2.5 py-1 rounded bg-light-surface-container dark:bg-dark-surface-container border border-cosmic-teal/60 font-mono text-mono-md text-cosmic-teal">A / ←</kbd>
                    <h2 class="font-title text-title-md">Move Left</h2>
                    <p class="text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">Shift left across the arena (or use on-screen ◀ button) to dodge falling debris.</p>
                </article>
                <article class="p-5 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-2">
                    <kbd class="w-fit px-2.5 py-1 rounded bg-light-surface-container dark:bg-dark-surface-container border border-cosmic-teal/60 font-mono text-mono-md text-cosmic-teal">D / →</kbd>
                    <h2 class="font-title text-title-md">Move Right</h2>
                    <p class="text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">Steer right to line up coin clusters, floating platforms, and magnet orbs.</p>
                </article>
                <article class="p-5 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-2">
                    <kbd class="w-fit px-2.5 py-1 rounded bg-light-surface-container dark:bg-dark-surface-container border border-solar-amber/60 font-mono text-mono-md text-solar-amber">SPACE / W / ↑</kbd>
                    <h2 class="font-title text-title-md">Jump / Vault</h2>
                    <p class="text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">Leap onto floating platforms and evade ground-level cosmic hazards.</p>
                </article>
                <article class="p-5 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-2">
                    <kbd class="w-fit px-2.5 py-1 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-mono text-mono-md">S / ↓</kbd>
                    <h2 class="font-title text-title-md">Crouch / Duck</h2>
                    <p class="text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">Drop low to slip beneath horizontal meteors and plasma sweeps.</p>
                </article>
            </div>

            <!-- Core Mechanics -->
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                <article class="p-5 rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-1.5">
                    <h2 class="font-title text-title-md text-solar-amber">Coins, Energy &amp; Shields</h2>
                    <p class="text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">Collect coins to restore Energy and unlock Skins/Abilities in the Armory. Every 10 coins earns a protective Shield (disabled in Challenge Mode).</p>
                </article>
                <article class="p-5 rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-1.5">
                    <h2 class="font-title text-title-md text-cosmic-teal">Gems &amp; Save Me Revive</h2>
                    <p class="text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">Collect rare Gems mid-run to trigger a 5-second Save Me Revive when defeated, restoring 100% Energy and 2.5s of invulnerability.</p>
                </article>
                <article class="p-5 rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-1.5">
                    <h2 class="font-title text-title-md text-light-on-tertiary-container dark:text-dark-tertiary">5 Cosmic Worlds &amp; Bosses</h2>
                    <p class="text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">Unlock Earth Orbit, Moon Base (Low Gravity), Mars Storm (Wind Gusts), Cyber Void (2x Coins), and Abyss Ocean (Currents &amp; Leviathan Boss).</p>
                </article>
                <article class="p-5 rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-1.5">
                    <h2 class="font-title text-title-md text-dark-error">5 Game Modes</h2>
                    <p class="text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">Play Classic Survival, Time Attack (120s Moderate &amp; 60s Hard), Challenge Mode (No Shields), or Daily Seed for shared global patterns.</p>
                </article>
            </div>
        </div>

        <!-- 17_overlays_states: Reusable Stitch Confirmation Modal -->
        <div id="ms-confirm-modal" class="hidden fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70">
            <div class="max-w-md w-full p-6 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-4 shadow-2xl">
                <div class="flex flex-col gap-1">
                    <span class="font-mono text-mono-sm text-solar-amber uppercase">Confirmation Required</span>
                    <h2 id="ms-confirm-title" class="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">Are you sure?</h2>
                    <p id="ms-confirm-msg" class="text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant"></p>
                </div>
                <div class="flex items-center justify-end gap-2 pt-2">
                    <button type="button" id="ms-confirm-cancel" class="px-4 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm">Cancel</button>
                    <button type="button" id="ms-confirm-ok" class="px-4 py-2 rounded bg-light-primary dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container font-label text-label-sm">Confirm</button>
                </div>
            </div>
        </div>

        <!-- 17_overlays_states: Reusable Stitch Toast Container -->
        <div id="ms-toast-stack" class="fixed top-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0"></div>
    `;
}

export function bindSystemViews(rootEl, callbacks = {}) {
    _root = rootEl;
    _callbacks = callbacks;

    // Theme buttons in 15_settings
    _root.querySelector('#ms-set-theme-dark')?.addEventListener('click', () => {
        if (getTheme() !== 'dark') toggleTheme();
        syncSettingsView();
    });
    _root.querySelector('#ms-set-theme-light')?.addEventListener('click', () => {
        if (getTheme() !== 'light') toggleTheme();
        syncSettingsView();
    });

    // Sound toggle
    _root.querySelector('#ms-set-sound-toggle')?.addEventListener('change', (e) => {
        const wantOn = Boolean(e.target.checked);
        if (sound.muted === wantOn) {
            sound.toggleMute();
            const soundLabel = _root.querySelector('#ms-sound-label');
            if (soundLabel) soundLabel.textContent = sound.muted ? 'Muted' : 'Active';
        }
    });

    // Touch & Accessibility settings
    const persistFromUI = () => {
        const next = {
            touchLayout: _root.querySelector('#ms-set-touch-layout')?.value || DEFAULT_SETTINGS.touchLayout,
            touchSize: _root.querySelector('#ms-set-touch-size')?.value || DEFAULT_SETTINGS.touchSize,
            touchOpacity: Number(_root.querySelector('#ms-set-touch-opacity')?.value || DEFAULT_SETTINGS.touchOpacity),
            haptics: Boolean(_root.querySelector('#ms-set-haptics')?.checked),
            reducedMotion: Boolean(_root.querySelector('#ms-set-reduced-motion')?.checked),
            performanceMode: Boolean(_root.querySelector('#ms-set-perf-mode')?.checked)
        };
        saveSettings(next);
        showToast({ title: 'Settings Saved', subtitle: 'Preferences updated.', tone: 'teal' });
    };

    ['#ms-set-touch-layout', '#ms-set-touch-size', '#ms-set-touch-opacity', '#ms-set-haptics', '#ms-set-reduced-motion', '#ms-set-perf-mode'].forEach((sel) => {
        _root.querySelector(sel)?.addEventListener('change', persistFromUI);
    });

    // Reset Defaults with Stitch Confirmation Modal
    _root.querySelector('#ms-set-reset-btn')?.addEventListener('click', () => {
        showConfirmModal({
            title: 'Reset Settings to Default?',
            message: 'Touch controls, opacity, haptics, reduced motion, and performance mode will return to default values.',
            confirmLabel: 'Reset Defaults',
            danger: true,
            onConfirm: () => {
                saveSettings({ ...DEFAULT_SETTINGS });
                syncSettingsView();
                showToast({ title: 'Settings Reset', subtitle: 'Default preferences restored.', tone: 'amber' });
            }
        });
    });

    // Sign Out with Confirmation
    _root.querySelector('#ms-set-logout-btn')?.addEventListener('click', () => {
        showConfirmModal({
            title: 'Sign Out of Shooting Sky?',
            message: 'Your progress is synced to Firebase. You can sign back in anytime with Google.',
            confirmLabel: 'Sign Out',
            danger: true,
            onConfirm: () => _callbacks.onLogout?.()
        });
    });

    // 16_how_to_play: Replay Interactive Tutorial
    _root.querySelector('#ms-htp-tutorial-btn')?.addEventListener('click', () => {
        resetTutorial();
        _callbacks.onStartTutorial?.();
    });

    // 17_overlays_states: Confirm Modal bindings
    const modal = _root.querySelector('#ms-confirm-modal');
    _root.querySelector('#ms-confirm-cancel')?.addEventListener('click', () => {
        modal?.classList.add('hidden');
        _confirmHandler = null;
    });
    _root.querySelector('#ms-confirm-ok')?.addEventListener('click', () => {
        const fn = _confirmHandler;
        modal?.classList.add('hidden');
        _confirmHandler = null;
        fn?.();
    });
}

export function setSystemContext(user, profile) {
    _ctx = { user, profile };
    syncSettingsView();
}

export function syncSettingsView() {
    if (!_root) return;
    const s = loadSettings();
    const isDark = getTheme() === 'dark';

    const darkBtn = _root.querySelector('#ms-set-theme-dark');
    const lightBtn = _root.querySelector('#ms-set-theme-light');
    if (darkBtn && lightBtn) {
        darkBtn.className = isDark
            ? 'p-4 rounded bg-light-surface-container dark:bg-dark-surface-container border-2 border-cosmic-teal text-left flex flex-col gap-1 transition-colors'
            : 'p-4 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-left flex flex-col gap-1 transition-colors';
        lightBtn.className = !isDark
            ? 'p-4 rounded bg-light-surface-container dark:bg-dark-surface-container border-2 border-cosmic-teal text-left flex flex-col gap-1 transition-colors'
            : 'p-4 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-left flex flex-col gap-1 transition-colors';
    }

    const soundChk = _root.querySelector('#ms-set-sound-toggle');
    if (soundChk) soundChk.checked = !sound.muted;

    const layoutSel = _root.querySelector('#ms-set-touch-layout');
    if (layoutSel) layoutSel.value = s.touchLayout;
    const sizeSel = _root.querySelector('#ms-set-touch-size');
    if (sizeSel) sizeSel.value = s.touchSize;
    const opSel = _root.querySelector('#ms-set-touch-opacity');
    if (opSel) opSel.value = String(s.touchOpacity);
    const hapChk = _root.querySelector('#ms-set-haptics');
    if (hapChk) hapChk.checked = Boolean(s.haptics);
    const redChk = _root.querySelector('#ms-set-reduced-motion');
    if (redChk) redChk.checked = Boolean(s.reducedMotion);
    const perfChk = _root.querySelector('#ms-set-perf-mode');
    if (perfChk) perfChk.checked = Boolean(s.performanceMode);

    const accName = _root.querySelector('#ms-set-account-name');
    if (accName) accName.textContent = _ctx.profile?.displayName || _ctx.user?.displayName || 'Pilot';
}

export function showConfirmModal({ title = 'Confirm', message = '', confirmLabel = 'Confirm', danger = false, onConfirm }) {
    if (!_root) return;
    const modal = _root.querySelector('#ms-confirm-modal');
    const titleEl = _root.querySelector('#ms-confirm-title');
    const msgEl = _root.querySelector('#ms-confirm-msg');
    const okBtn = _root.querySelector('#ms-confirm-ok');

    if (titleEl) titleEl.textContent = title;
    if (msgEl) msgEl.textContent = message;
    if (okBtn) {
        okBtn.textContent = confirmLabel;
        okBtn.className = danger
            ? 'px-4 py-2 rounded bg-dark-error/20 border border-dark-error/60 text-dark-error font-label text-label-sm'
            : 'px-4 py-2 rounded bg-light-primary dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container font-label text-label-sm';
    }
    _confirmHandler = onConfirm || null;
    modal?.classList.remove('hidden');
}

export function showToast({ title = 'Notice', subtitle = '', tone = 'teal' } = {}) {
    if (!_root) return;
    const stack = _root.querySelector('#ms-toast-stack');
    if (!stack) return;

    const border = tone === 'amber'
        ? 'border-solar-amber/60'
        : tone === 'error'
            ? 'border-dark-error/60'
            : 'border-cosmic-teal/60';
    const accent = tone === 'amber'
        ? 'text-solar-amber'
        : tone === 'error'
            ? 'text-dark-error'
            : 'text-cosmic-teal';

    const toast = document.createElement('div');
    toast.className = `pointer-events-auto p-4 rounded-md bg-light-surface-container dark:bg-dark-surface-container border ${border} shadow-xl flex flex-col gap-0.5`;
    toast.innerHTML = `
        <span class="font-mono text-mono-sm ${accent} uppercase"></span>
        <span class="text-body-md text-light-on-surface dark:text-dark-on-surface"></span>
    `;
    const spans = toast.querySelectorAll('span');
    if (spans[0]) spans[0].textContent = title;
    if (spans[1]) spans[1].textContent = subtitle;

    stack.appendChild(toast);
    setTimeout(() => {
        toast.remove();
    }, 3200);
}
