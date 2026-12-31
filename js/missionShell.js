/* -------------------------------------------------------------
   SHOOTING SKY — Stitch Mission Shell, Dashboard (01) & Profile (02)
   Persistent authenticated SPA shell with desktop sidebar, mobile
   drawer & bottom nav, top pilot telemetry header, and live Firestore
   data bindings.
   ------------------------------------------------------------- */

import { getLevelFromXp } from './progression.js';
import { WORLDS, getWorldById, isWorldUnlocked } from './worlds.js';
import { GAME_MODES, getModeById } from './modes.js';
import { resolveGameConfig } from './gameRegistry.js';
import { getTodaySeedKey } from './seed.js';
import { SKINS, getSkinById } from './skins.js';
import { getAbilityById } from './abilities.js';
import { getArtifactForWorld } from './artifacts.js';
import { ACHIEVEMENTS } from './achievements.js';
import { generateFriendCode } from './social.js';
import { toggleTheme, getTheme } from './theme.js';
import { sound } from './audio.js';
import { escapeHtml } from './sanitize.js';
import {
    VALID_ROUTES,
    ROUTE_PARENTS,
    parseRouteFromHash,
    resolveParentRoute,
    buildParentChain,
    createNavigationController
} from './navigation.js';
import {
    getSocialViewsHTML,
    bindSocialViews,
    setSocialContext,
    selectGlobalLeaderboardMode,
    loadGlobalLeaderboard,
    loadFriendsLeaderboard,
    loadFriendManagement
} from './socialViews.js';
import {
    getProgressionViewsHTML,
    bindProgressionViews,
    setProgressionContext,
    loadStatisticsView,
    loadMissionsView,
    renderArmoryView,
    renderAchievementsView,
    loadHistoryView
} from './progressionViews.js';
import {
    getSystemViewsHTML,
    bindSystemViews,
    setSystemContext,
    syncSettingsView,
    showToast
} from './systemViews.js';

let _root = null;
let _callbacks = {};
let _currentRoute = 'dashboard';
let _lastData = null;
let _latestSaveUpdate = null;

const _nav = createNavigationController({
    isShellVisible: () => Boolean(_root && !_root.classList.contains('hidden')),
    onRender: (route) => _renderRoute(route)
});

export { VALID_ROUTES, ROUTE_PARENTS, parseRouteFromHash, resolveParentRoute, buildParentChain };

export function getInitialRoute() {
    return _nav.getInitialRoute();
}

export function getCurrentRoute() {
    return _nav.getCurrentRoute();
}

export function getRouteStack() {
    return _nav.getRouteStack();
}

export function navigateBack() {
    return _nav.navigateBack();
}

const WORLD_IMAGES = {
    earth: 'assets/stitch/worlds/image_1.png',
    moon:  'assets/stitch/worlds/image_2.png',
    mars:  'assets/stitch/worlds/image_3.png',
    cyber: 'assets/stitch/worlds/image_4.png',
    abyss: 'assets/stitch/worlds/image_5.png'
};

const ROUTE_TO_LEGACY_PANEL = {};

export function initMissionShell(containerEl, callbacks = {}) {
    _root = containerEl;
    _callbacks = callbacks;

    const isLight = getTheme() === 'light';
    const shell = document.createElement('div');
    shell.id = 'mission-shell-root';
    shell.className = 'min-h-screen flex flex-col lg:flex-row bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface font-body antialiased';
    shell.innerHTML = `
        <!-- Persistent Desktop Sidebar (240px, sticky & scrollable on laptop viewports) -->
        <aside id="app-sidebar" class="hidden lg:flex lg:sticky lg:top-0 lg:h-screen lg:overflow-y-auto z-20 w-60 shrink-0 bg-light-surface-container-low dark:bg-dark-surface-container-low border-r border-light-outline-variant dark:border-dark-outline-variant flex-col justify-between p-5 gap-6">
            <div class="flex flex-col gap-6">
                <a href="#dashboard" data-route="dashboard" class="inline-flex items-center gap-3 px-2">
                    <span class="w-8 h-8 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-center text-light-primary dark:text-dark-primary">
                        <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                            <circle cx="12" cy="12" r="5"></circle>
                            <ellipse cx="12" cy="12" rx="11" ry="4" transform="rotate(-24 12 12)"></ellipse>
                        </svg>
                    </span>
                    <span class="font-display text-title-md tracking-tight text-light-on-surface dark:text-dark-on-surface">SHOOTING SKY</span>
                </a>

                <nav aria-label="Primary Navigation" class="flex flex-col gap-1">
                    ${_navLinkHTML('dashboard', 'Dashboard', 'dashboard')}
                    ${_navLinkHTML('modes', 'Play', 'play')}
                    ${_navLinkHTML('worlds', 'Universe', 'universe')}
                    ${_navLinkHTML('leaderboard', 'Leaderboard', 'leaderboard')}
                    <a href="#friends" data-route="friends" class="ms-nav-link inline-flex items-center justify-between px-3 py-1.5 rounded text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container font-label text-label-lg transition-colors">
                        <span class="inline-flex items-center gap-2.5 min-w-0">
                            ${_navIconHTML('friends', false)}
                            <span class="truncate">Friends</span>
                        </span>
                        <span id="ms-friends-badge" class="hidden px-1.5 py-0.5 rounded-sm bg-cosmic-teal text-dark-surface font-mono text-mono-sm tabular-nums shrink-0">0</span>
                    </a>
                    ${_navLinkHTML('armory', 'Armory', 'armory')}
                    <a href="#missions" data-route="missions" class="ms-nav-link inline-flex items-center justify-between px-3 py-1.5 rounded text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container font-label text-label-lg transition-colors">
                        <span class="inline-flex items-center gap-2.5 min-w-0">
                            ${_navIconHTML('missions', false)}
                            <span class="truncate">Missions</span>
                        </span>
                        <span id="ms-missions-badge" class="hidden px-1.5 py-0.5 rounded-sm bg-solar-amber text-dark-surface font-mono text-mono-sm tabular-nums shrink-0">0</span>
                    </a>
                    ${_navLinkHTML('profile', 'Profile', 'profile')}
                </nav>

                <div class="pt-4 border-t border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-1">
                    <span class="px-3 pb-1 font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase">More</span>
                    ${_subNavLinkHTML('stats', 'Statistics')}
                    ${_subNavLinkHTML('history', 'History')}
                    ${_subNavLinkHTML('achievements', 'Achievements')}
                    ${_subNavLinkHTML('settings', 'Settings')}
                    ${_subNavLinkHTML('how-to-play', 'How to Play')}
                </div>
            </div>

            <div class="flex flex-col gap-2">
                <button type="button" id="ms-theme-btn" data-theme-toggle class="w-full inline-flex items-center justify-between px-3 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors">
                    <span>Theme</span>
                    <span id="ms-theme-label" class="theme-label font-mono text-mono-sm text-light-primary dark:text-dark-primary">${isLight ? 'Solar Sky' : 'Midnight Space'}</span>
                </button>
                <button type="button" id="ms-sound-btn" class="w-full inline-flex items-center justify-between px-3 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors">
                    <span>Audio</span>
                    <span id="ms-sound-label" class="font-mono text-mono-sm text-light-primary dark:text-dark-primary">${sound.muted ? 'Muted' : 'Active'}</span>
                </button>
                <button type="button" id="ms-logout-btn" class="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-label-sm text-dark-error hover:border-dark-error/60 transition-colors">
                    <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" x2="9" y1="12" y2="12"></line></svg>
                    <span>Logout</span>
                </button>
            </div>
        </aside>

        <!-- Main Area -->
        <div class="flex-1 flex flex-col min-w-0 pb-20 lg:pb-0">
            <!-- Top Pilot Profile Header -->
            <header class="w-full px-4 sm:px-6 py-2.5 border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low">
                <div class="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
                    <div class="flex items-center gap-3 min-w-0">
                        <button type="button" id="ms-mobile-menu-btn" aria-label="Toggle navigation menu" aria-expanded="false" class="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface shrink-0">
                            <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><line x1="3" y1="6" x2="21" y2="6"></line><line x1="3" y1="12" x2="21" y2="12"></line><line x1="3" y1="18" x2="21" y2="18"></line></svg>
                        </button>
                        <a href="#profile" data-route="profile" class="relative shrink-0">
                            <img id="ms-header-avatar" src="assets/stitch/dashboard/image_1.png" alt="Pilot avatar" class="w-9 h-9 rounded-full object-cover border-2 border-cosmic-teal">
                            <span class="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-cosmic-teal border-2 border-dark-surface-container-low" aria-hidden="true"></span>
                        </a>
                        <div class="flex flex-col gap-0.5 min-w-0">
                            <div class="flex flex-wrap items-center gap-2">
                                <span id="ms-header-name" class="font-title text-title-md text-light-on-surface dark:text-dark-on-surface truncate">Loading…</span>
                                <span id="ms-header-friend-id" class="hidden sm:inline px-2 py-0.5 rounded-sm bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">SS-XXXXXX</span>
                            </div>
                            <div class="flex items-center gap-3">
                                <span id="ms-header-lvl" class="font-mono text-mono-sm text-solar-amber tabular-nums">LVL 1</span>
                                <div class="w-24 sm:w-36 h-1.5 rounded-full bg-light-surface-container-highest dark:bg-dark-surface-container-highest overflow-hidden" role="progressbar" aria-label="XP progress">
                                    <div id="ms-header-xp-fill" class="h-full bg-solar-amber rounded-full transition-all duration-300" style="width: 0%;"></div>
                                </div>
                                <span id="ms-header-xp-text" class="hidden sm:inline font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">0 / 150 XP</span>
                            </div>
                        </div>
                    </div>

                    <div class="flex items-center gap-2 sm:gap-3 shrink-0">
                        <div class="flex items-center gap-1.5 px-3 py-1.5 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant" title="Total Coins">
                            <svg class="w-4 h-4 text-solar-amber" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><circle cx="12" cy="12" r="8"></circle><path d="M12 8v8M9.5 10.5h5"></path></svg>
                            <span id="ms-header-coins" class="font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface tabular-nums">0</span>
                        </div>
                        <div class="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant" title="Total Gems">
                            <svg class="w-4 h-4 text-cosmic-teal" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M6 3h12l4 6-10 13L2 9Z"></path><path d="M2 9h20"></path></svg>
                            <span id="ms-header-gems" class="font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface tabular-nums">0</span>
                        </div>
                        <button type="button" id="ms-header-theme-btn" data-theme-toggle class="lg:hidden px-2.5 py-1.5 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant" title="Toggle Theme">
                            <span class="theme-icon">🌙</span>
                        </button>
                        <button type="button" id="ms-header-logout-btn" class="lg:hidden px-2.5 py-1.5 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-dark-error">Logout</button>
                    </div>
                </div>

                <!-- Mobile Collapsible Drawer -->
                <div id="ms-mobile-drawer" hidden class="lg:hidden mt-4 pt-4 border-t border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-1">
                    ${_drawerLinkHTML('dashboard', 'Dashboard', 'dashboard')}
                    ${_drawerLinkHTML('modes', 'Play / Modes', 'play')}
                    ${_drawerLinkHTML('worlds', 'Universe', 'universe')}
                    ${_drawerLinkHTML('leaderboard', 'Leaderboard', 'leaderboard')}
                    ${_drawerLinkHTML('friends', 'Friends', 'friends')}
                    ${_drawerLinkHTML('missions', 'Missions &amp; Achievements', 'missions')}
                    ${_drawerLinkHTML('armory', 'Armory', 'armory')}
                    <a href="#history" data-route="history" data-drawer-link class="px-3 py-2 rounded font-label text-label-md">History &amp; Stats</a>
                    ${_drawerLinkHTML('profile', 'Profile', 'profile')}
                    <a href="#settings" data-route="settings" data-drawer-link class="px-3 py-2 rounded font-label text-label-md">Settings</a>
                    <a href="#how-to-play" data-route="how-to-play" data-drawer-link class="px-3 py-2 rounded font-label text-label-md">How to Play</a>
                </div>
            </header>

            <main class="flex-1 p-3 sm:p-4 lg:p-5">
                <!-- ROUTE 1: 01_player_dashboard -->
                <div id="ms-view-dashboard" class="max-w-6xl mx-auto flex flex-col gap-4">
                    <!-- Hero Continue Playing Card -->
                    <section class="relative rounded-lg overflow-hidden bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant">
                        <div class="grid grid-cols-1 md:grid-cols-12 items-center">
                            <div class="md:col-span-7 p-5 lg:p-6 flex flex-col gap-3">
                                <div class="flex items-center gap-2">
                                    <span class="w-2 h-2 rounded-full bg-cosmic-teal" aria-hidden="true"></span>
                                    <span id="ms-dash-sector-badge" class="font-mono text-mono-sm text-light-primary dark:text-dark-primary uppercase">Active Sector · Earth Orbit</span>
                                </div>
                                <h1 id="ms-dash-welcome" class="font-display text-display-md-mobile md:text-display-md text-light-on-surface dark:text-dark-on-surface">Welcome back, Pilot</h1>
                                <p id="ms-dash-summary" class="text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-prose">
                                    Ready for launch. Select your mode and world or jump straight into flight.
                                </p>
                                <div class="pt-1 flex flex-wrap items-center gap-3">
                                    <button type="button" id="ms-launch-game-btn" class="inline-flex items-center gap-2 px-6 py-3 rounded bg-light-primary dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container font-label text-label-lg hover:opacity-95 transition-opacity">
                                        <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polygon points="6 3 20 12 6 21 6 3"></polygon></svg>
                                        <span>Launch Mission</span>
                                    </button>
                                    <a href="#worlds" data-route="worlds" class="inline-flex items-center gap-2 px-4 py-3 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-lg hover:border-cosmic-teal transition-colors">Explore Worlds</a>
                                </div>
                            </div>
                            <div class="md:col-span-5 h-48 md:h-full relative overflow-hidden">
                                <img src="assets/stitch/dashboard/image_2.png" alt="Active cosmic sector" class="w-full h-full object-cover">
                                <div class="absolute inset-0 bg-gradient-to-r from-light-surface-container-low dark:from-dark-surface-container-low via-transparent to-transparent"></div>
                            </div>
                        </div>
                    </section>

                    <!-- 4-Metric Telemetry Strip -->
                    <section aria-label="Player summary metrics" class="grid grid-cols-2 lg:grid-cols-4 gap-4">
                        <article class="p-5 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-1">
                            <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Best Score</span>
                            <span id="ms-metric-best" class="font-mono text-mono-lg text-solar-amber tabular-nums">—</span>
                            <span id="ms-metric-best-sub" class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Earth Orbit · Classic</span>
                        </article>
                        <article class="p-5 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-1">
                            <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Total Coins</span>
                            <span id="ms-metric-coins" class="font-mono text-mono-lg text-light-on-surface dark:text-dark-on-surface tabular-nums">0</span>
                            <span id="ms-metric-gems-sub" class="text-label-sm text-light-primary dark:text-dark-primary">0 Gems Available</span>
                        </article>
                        <article class="p-5 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-1">
                            <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Total Games Played</span>
                            <span id="ms-metric-games" class="font-mono text-mono-lg text-light-on-surface dark:text-dark-on-surface tabular-nums">0</span>
                            <span id="ms-metric-time-sub" class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">0s Total Flight</span>
                        </article>
                        <article class="p-5 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-1">
                            <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Highest Stage</span>
                            <span id="ms-metric-stage" class="font-mono text-mono-lg text-light-primary dark:text-dark-primary tabular-nums">—</span>
                            <span id="ms-metric-streak-sub" class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">0 Day Streak</span>
                        </article>
                    </section>

                    <!-- Quick Launch Modes -->
                    <section class="flex flex-col gap-3">
                        <div class="flex items-center justify-between">
                            <h2 class="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">Quick Launch Modes</h2>
                            <a href="#modes" data-route="modes" class="font-label text-label-sm text-light-primary dark:text-dark-primary hover:underline">Configure Mode &amp; World</a>
                        </div>
                        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                            <button type="button" data-quick-mode="classic" class="text-left p-4 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant hover:border-cosmic-teal transition-colors flex flex-col gap-1.5">
                                <span class="font-mono text-mono-sm text-light-primary dark:text-dark-primary">ENDLESS</span>
                                <span class="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">Classic Survival</span>
                                <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Leaderboard Eligible</span>
                            </button>
                            <button type="button" data-quick-mode="time_attack_60" class="text-left p-4 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-solar-amber/60 hover:border-solar-amber transition-colors flex flex-col gap-1.5">
                                <span class="font-mono text-mono-sm text-solar-amber">60S RUSH</span>
                                <span class="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">Time Attack (60s)</span>
                                <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">1.75x Score Multiplier</span>
                            </button>
                            <button type="button" data-quick-mode="challenge" class="text-left p-4 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant hover:border-nebula-violet transition-colors flex flex-col gap-1.5">
                                <span class="font-mono text-mono-sm text-nebula-violet">NO SHIELD</span>
                                <span class="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">Challenge Mode</span>
                                <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">1.6x Score · High Risk</span>
                            </button>
                            <button type="button" data-quick-mode="daily_seed" class="text-left p-4 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant hover:border-cosmic-teal transition-colors flex flex-col gap-1.5">
                                <span class="font-mono text-mono-sm text-cosmic-teal">TODAY SEED</span>
                                <span class="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">Daily Seed</span>
                                <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Shared Daily Pattern</span>
                            </button>
                        </div>
                    </section>

                    <!-- Asymmetric 2-Column: Recent Activity & Missions/Achievements -->
                    <div class="grid grid-cols-1 lg:grid-cols-12 gap-6">
                        <section class="lg:col-span-7 p-6 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-4">
                            <div class="flex items-center justify-between">
                                <h2 class="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">Recent Gaming Activity</h2>
                                <a href="#history" data-route="history" class="font-label text-label-sm text-light-primary dark:text-dark-primary hover:underline">Full History</a>
                            </div>
                            <div id="ms-dash-recent-list" class="flex flex-col divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
                                <p class="py-4 text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">Loading recent runs…</p>
                            </div>
                        </section>

                        <div class="lg:col-span-5 flex flex-col gap-6">
                            <section class="p-6 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-4">
                                <div class="flex items-center justify-between">
                                    <h2 class="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">Daily Missions</h2>
                                    <a href="#missions" data-route="missions" class="font-label text-label-sm text-light-primary dark:text-dark-primary hover:underline">View All</a>
                                </div>
                                <div id="ms-dash-missions-list" class="flex flex-col gap-3">
                                    <p class="text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">Loading missions…</p>
                                </div>
                            </section>

                            <section class="p-6 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between gap-4">
                                <div class="flex items-center gap-3.5 min-w-0">
                                    <span class="w-11 h-11 rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-nebula-violet/60 flex items-center justify-center text-nebula-violet shrink-0">
                                        <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"></path><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"></path><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"></path></svg>
                                    </span>
                                    <div class="flex flex-col min-w-0">
                                        <span class="font-mono text-mono-sm text-light-on-tertiary-container dark:text-dark-tertiary uppercase">Achievements</span>
                                        <span id="ms-dash-ach-title" class="font-title text-title-md text-light-on-surface dark:text-dark-on-surface truncate">0 / 12 Unlocked</span>
                                    </div>
                                </div>
                                <a href="#achievements" data-route="achievements" class="font-label text-label-sm text-light-primary dark:text-dark-primary hover:underline shrink-0">Gallery</a>
                            </section>
                        </div>
                    </div>
                </div>

                <!-- ROUTE 2: 02_player_profile -->
                <div id="ms-view-profile" class="hidden max-w-5xl mx-auto flex flex-col gap-4">
                    <!-- Profile Identity Card -->
                    <section class="p-5 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-col md:flex-row md:items-center justify-between gap-4">
                        <div class="flex flex-col sm:flex-row sm:items-center gap-5 min-w-0">
                            <img id="ms-prof-avatar" src="assets/stitch/profile/image_1.png" alt="Pilot avatar" class="w-20 h-20 rounded-full object-cover border-2 border-cosmic-teal shrink-0">
                            <div class="flex flex-col gap-2 min-w-0">
                                <div class="flex flex-wrap items-center gap-2">
                                    <input id="profile-display-name-input" type="text" maxlength="18" value="" aria-label="Editable display name" placeholder="Gamer Tag (2-18 chars)" class="bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded px-3 py-1.5 font-display text-headline-md text-light-on-surface dark:text-dark-on-surface focus:border-cosmic-teal focus:outline-none focus-visible:ring-2 focus-visible:ring-cosmic-teal">
                                    <button type="button" id="profile-save-name-btn" class="px-3.5 py-2 rounded bg-light-primary dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container font-label text-label-sm">Save Name</button>
                                </div>
                                <p id="profile-name-status" class="hidden font-mono text-mono-sm"></p>
                                <div class="flex flex-wrap items-center gap-3">
                                    <span id="ms-prof-friend-id" class="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">ID: SS-XXXXXX</span>
                                    <button type="button" id="profile-copy-id-btn" class="px-2 py-0.5 rounded-sm bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-mono text-mono-sm text-light-primary dark:text-dark-primary">Copy ID</button>
                                    <span id="ms-prof-xp-label" class="font-mono text-mono-sm text-solar-amber">LVL 1 · 0 / 150 XP</span>
                                </div>
                                <div class="w-full max-w-sm h-2 rounded-full bg-light-surface-container-highest dark:bg-dark-surface-container-highest overflow-hidden">
                                    <div id="ms-prof-xp-fill" class="h-full bg-solar-amber rounded-full transition-all duration-300" style="width: 0%;"></div>
                                </div>
                            </div>
                        </div>

                        <div class="flex items-center gap-3 shrink-0">
                            <div class="p-4 rounded-md bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant flex flex-col items-end">
                                <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Total Coins</span>
                                <span id="ms-prof-coins" class="font-mono text-mono-lg text-solar-amber tabular-nums">0</span>
                                <span id="ms-prof-gems" class="font-mono text-mono-sm text-cosmic-teal tabular-nums">0 Gems</span>
                            </div>
                        </div>
                    </section>

                    <!-- Identity Highlights -->
                    <section class="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <article class="p-5 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-1">
                            <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Active Loadout</span>
                            <span id="ms-prof-loadout" class="font-title text-title-md text-solar-amber">Classic Survival</span>
                            <span id="ms-prof-world" class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Earth Orbit Sector</span>
                        </article>
                        <article class="p-5 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-1">
                            <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Highest Score</span>
                            <span id="ms-prof-best" class="font-mono text-mono-lg text-light-on-surface dark:text-dark-on-surface tabular-nums">0</span>
                            <span id="ms-prof-stage" class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Highest Stage: —</span>
                        </article>
                        <article class="p-5 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-1">
                            <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Total Games Played</span>
                            <span id="ms-prof-games" class="font-mono text-mono-lg text-light-primary dark:text-dark-primary tabular-nums">0</span>
                            <span id="ms-prof-time" class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">0s Total Flight</span>
                        </article>
                    </section>

                    <!-- Featured Badges & Recent Activity -->
                    <div class="grid grid-cols-1 lg:grid-cols-12 gap-6">
                        <section class="lg:col-span-6 p-6 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-4">
                            <div class="flex items-center justify-between">
                                <h2 class="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">Featured Badges</h2>
                                <a href="#achievements" data-route="achievements" class="font-label text-label-sm text-light-primary dark:text-dark-primary hover:underline">All Badges</a>
                            </div>
                            <div id="ms-prof-badges-grid" class="grid grid-cols-2 gap-3">
                                <p class="col-span-2 text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">Play runs to unlock cosmic badges.</p>
                            </div>
                        </section>

                        <section class="lg:col-span-6 p-6 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-4">
                            <div class="flex items-center justify-between">
                                <h2 class="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">Recent Activity</h2>
                                <a href="#stats" data-route="stats" class="font-label text-label-sm text-light-primary dark:text-dark-primary hover:underline">Full Stats</a>
                            </div>
                            <div id="ms-prof-recent-list" class="flex flex-col divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
                                <p class="py-4 text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">No recorded runs yet.</p>
                            </div>
                        </section>
                    </div>
                </div>

                <!-- ROUTE 3: 03_game_mode_selection -->
                <div id="ms-view-modes" class="hidden max-w-6xl mx-auto flex flex-col gap-3.5">
                    ${_stepperHTML(1)}
                    <div class="flex flex-wrap items-center justify-between gap-3">
                        <div class="flex flex-col">
                            <h1 class="font-display text-2xl sm:text-3xl font-bold text-light-on-surface dark:text-dark-on-surface">Select Game Mode</h1>
                            <p class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Click any mode card to continue to World Selection.</p>
                        </div>
                        <span id="ms-modes-selected-pill" class="px-3 py-1 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-mono text-mono-sm text-solar-amber">Classic Survival</span>
                    </div>

                    <div id="ms-modes-grid" class="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                        <!-- 1. Classic Survival -->
                        <button type="button" data-select-mode="classic" class="ms-mode-card text-left p-4 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant hover:border-cosmic-teal transition-colors flex flex-col justify-between gap-2.5">
                            <div class="flex flex-col gap-1.5">
                                <div class="flex items-center justify-between">
                                    <span class="px-2 py-0.5 rounded-sm bg-light-surface-container dark:bg-dark-surface-container font-mono text-mono-sm text-cosmic-teal">ENDLESS</span>
                                    <span id="ms-mode-pb-classic" class="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">PB: —</span>
                                </div>
                                <h2 class="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">Classic Survival</h2>
                                <p class="text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">Endless survival across 5 escalating stages. Dodge meteors, collect coins, and race your Ghost.</p>
                            </div>
                            <span class="font-label text-label-sm text-light-primary dark:text-dark-primary">Standard Difficulty · 1.0x Score · Leaderboard →</span>
                        </button>

                        <!-- 2. Time Attack (Unified Card with 120s Moderate & 60s Hard) -->
                        <div data-mode-group="time_attack" class="ms-mode-card text-left p-4 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-col justify-between gap-2.5">
                            <div class="flex flex-col gap-1">
                                <div class="flex items-center justify-between">
                                    <span class="px-2 py-0.5 rounded-sm bg-light-surface-container dark:bg-dark-surface-container font-mono text-mono-sm text-solar-amber">TIMED BLITZ</span>
                                    <span id="ms-mode-pb-ta" class="font-mono text-mono-sm text-solar-amber tabular-nums">PB: —</span>
                                </div>
                                <h2 class="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">Time Attack</h2>
                                <p class="text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">Pick a timer tier to continue:</p>
                            </div>
                            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                <button type="button" data-select-mode="time_attack_120" class="ms-ta-tier p-2.5 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant hover:border-cosmic-teal text-left flex flex-col gap-0.5 transition-colors">
                                    <span class="font-mono text-mono-sm text-cosmic-teal">120 SECONDS</span>
                                    <span class="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">MODERATE</span>
                                    <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">1.25x Score · 1.2x XP</span>
                                </button>
                                <button type="button" data-select-mode="time_attack_60" class="ms-ta-tier p-2.5 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant hover:border-solar-amber text-left flex flex-col gap-0.5 transition-colors">
                                    <span class="font-mono text-mono-sm text-solar-amber">60 SECONDS</span>
                                    <span class="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">HARD</span>
                                    <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">1.75x Score · 1.5x XP</span>
                                </button>
                            </div>
                            <div class="pt-2 border-t border-light-outline-variant dark:border-dark-outline-variant flex flex-wrap items-center gap-2">
                                <span class="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase">Leaderboards:</span>
                                <button type="button" data-open-ta-lb="time_attack_120" class="px-2.5 py-1 rounded bg-cosmic-teal/15 border border-cosmic-teal/40 font-label text-label-sm text-cosmic-teal hover:border-cosmic-teal transition-colors">Moderate (120s)</button>
                                <button type="button" data-open-ta-lb="time_attack_60" class="px-2.5 py-1 rounded bg-solar-amber/15 border border-solar-amber/40 font-label text-label-sm text-solar-amber hover:border-solar-amber transition-colors">Hard (60s)</button>
                            </div>
                        </div>

                        <!-- 3. Challenge Mode -->
                        <button type="button" data-select-mode="challenge" class="ms-mode-card text-left p-4 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant hover:border-nebula-violet transition-colors flex flex-col justify-between gap-2.5">
                            <div class="flex flex-col gap-1.5">
                                <div class="flex items-center justify-between">
                                    <span class="px-2 py-0.5 rounded-sm bg-light-surface-container dark:bg-dark-surface-container font-mono text-mono-sm text-nebula-violet">NO SHIELD</span>
                                    <span id="ms-mode-pb-challenge" class="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">PB: —</span>
                                </div>
                                <h2 class="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">Challenge Mode</h2>
                                <p class="text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">Fast hazards, faster energy drain, and zero shields. High stakes with 1.6x score multiplier.</p>
                            </div>
                            <span class="font-label text-label-sm text-nebula-violet">Hardcore · 1.6x Score · 1.35x XP →</span>
                        </button>

                        <!-- 4. Daily Seed -->
                        <button type="button" data-select-mode="daily_seed" class="ms-mode-card text-left p-4 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant hover:border-cosmic-teal transition-colors flex flex-col justify-between gap-2.5">
                            <div class="flex flex-col gap-1.5">
                                <div class="flex items-center justify-between gap-2">
                                    <span id="ms-daily-seed-badge" class="px-2 py-0.5 rounded-sm bg-light-surface-container dark:bg-dark-surface-container font-mono text-mono-sm text-cosmic-teal">TODAY SEED</span>
                                    <span id="ms-mode-pb-daily" class="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">PB: —</span>
                                </div>
                                <h2 class="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">Daily Seed</h2>
                                <p class="text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">Deterministic daily pattern — identical hazards for every player today.</p>
                            </div>
                            <span id="ms-daily-seed-sub" class="font-label text-label-sm text-light-primary dark:text-dark-primary">1.2x Score · Daily Leaderboard →</span>
                        </button>
                    </div>
                </div>

                <!-- ROUTE 4: 04_world_selection -->
                <div id="ms-view-worlds" class="hidden max-w-6xl mx-auto flex flex-col gap-3.5">
                    ${_stepperHTML(2)}
                    <div class="flex flex-wrap items-center justify-between gap-3">
                        <div class="flex flex-col">
                            <h1 class="font-display text-2xl sm:text-3xl font-bold text-light-on-surface dark:text-dark-on-surface">Select World</h1>
                            <p class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Click an unlocked planetary sector to proceed to Pre-Flight Briefing.</p>
                        </div>
                        <a href="#modes" data-route="modes" class="px-3.5 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:border-cosmic-teal">← Change Mode</a>
                    </div>

                    <div id="ms-worlds-grid" class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5"></div>
                </div>

                <!-- ROUTE 5: 05_game_briefing -->
                <div id="ms-view-briefing" class="hidden max-w-5xl w-full mx-auto flex flex-col gap-3.5">
                    ${_stepperHTML(3)}
                    <div class="flex flex-wrap items-center justify-between gap-3">
                        <div class="flex items-center gap-2">
                            <a href="#worlds" data-route="worlds" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:border-cosmic-teal">← Change World</a>
                            <a href="#modes" data-route="modes" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:border-cosmic-teal">← Change Mode</a>
                        </div>
                        <span class="font-mono text-mono-sm text-light-primary dark:text-dark-primary uppercase">Pre-Flight Briefing</span>
                    </div>

                    <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
                        <!-- Left 7 cols: World Banner + Mode/Twist + Compact Controls -->
                        <section class="lg:col-span-7 rounded-lg overflow-hidden bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-col">
                            <div class="relative h-36 overflow-hidden">
                                <img id="ms-brief-img" src="assets/stitch/briefing/image_1.png" alt="Selected sector briefing" class="w-full h-full object-cover">
                                <div class="absolute inset-0 bg-gradient-to-t from-dark-surface-container-low via-dark-surface-container-low/40 to-transparent"></div>
                                <div class="absolute bottom-3 left-4 flex flex-col gap-0.5">
                                    <span id="ms-brief-badge" class="px-2 py-0.5 w-fit rounded-sm bg-solar-amber text-dark-surface font-mono text-mono-sm">CLASSIC</span>
                                    <h1 id="ms-brief-title" class="font-display text-xl sm:text-2xl font-bold text-ice-white">Earth Orbit · Classic Survival</h1>
                                </div>
                            </div>

                            <div class="p-4 flex flex-col gap-3">
                                <div class="grid grid-cols-3 gap-2.5">
                                    <div class="p-2.5 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant">
                                        <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Game Mode</span>
                                        <p id="ms-brief-mode" class="font-title text-label-lg text-light-on-surface dark:text-dark-on-surface truncate">Classic Survival</p>
                                    </div>
                                    <div class="p-2.5 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant">
                                        <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">World</span>
                                        <p id="ms-brief-world" class="font-title text-label-lg text-light-on-surface dark:text-dark-on-surface truncate">Earth Orbit</p>
                                    </div>
                                    <div class="p-2.5 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant">
                                        <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Sector Twist</span>
                                        <p id="ms-brief-twist" class="font-title text-label-lg text-solar-amber truncate">Classic Survival</p>
                                    </div>
                                </div>

                                <div class="flex flex-col gap-1.5 pt-1">
                                    <h2 class="font-headline text-label-lg uppercase tracking-wider text-light-on-surface-variant dark:text-dark-on-surface-variant">Flight Controls &amp; Rules</h2>
                                    <div id="ms-brief-controls">
                                        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                                            <div class="flex items-center gap-2"><kbd class="px-1.5 py-0.5 rounded-sm bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface shrink-0">A / D</kbd><span>Move Left / Right</span></div>
                                            <div class="flex items-center gap-2"><kbd class="px-1.5 py-0.5 rounded-sm bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface shrink-0">SPACE</kbd><span>Jump onto Platforms</span></div>
                                            <div class="flex items-center gap-2"><kbd class="px-1.5 py-0.5 rounded-sm bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface shrink-0">S / ↓</kbd><span>Crouch Under Hazards</span></div>
                                            <div class="flex items-center gap-2"><span class="px-1.5 py-0.5 rounded-sm bg-cosmic-teal/20 font-mono text-mono-sm text-cosmic-teal shrink-0">10 COINS</span><span>Grants 1 Shield</span></div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </section>

                        <!-- Right 5 cols: Skin/Ability Loadout + Prominent START GAME CTA -->
                        <section class="lg:col-span-5 p-4 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-col justify-between gap-4">
                            <div class="flex flex-col gap-3">
                                <div class="flex items-center justify-between">
                                    <span class="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">Character Skin</span>
                                    <a href="#armory" data-route="armory" class="font-label text-label-sm text-light-primary dark:text-dark-primary hover:underline">Open Armory</a>
                                </div>
                                <div id="ms-brief-skins-grid" class="grid grid-cols-2 gap-2"></div>

                                <div class="grid grid-cols-2 gap-2 pt-2 border-t border-light-outline-variant dark:border-dark-outline-variant">
                                    <div class="p-2.5 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-0.5">
                                        <span class="font-mono text-mono-sm text-cosmic-teal uppercase">Ability</span>
                                        <span id="ms-brief-ability" class="font-title text-label-lg text-light-on-surface dark:text-dark-on-surface truncate">Starlight Dash</span>
                                    </div>
                                    <div class="p-2.5 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-0.5">
                                        <span class="font-mono text-mono-sm text-nebula-violet uppercase">Artifact</span>
                                        <span id="ms-brief-artifact" class="font-title text-label-lg text-light-on-surface dark:text-dark-on-surface truncate">Orbital Core</span>
                                    </div>
                                </div>
                            </div>

                            <div class="flex flex-col gap-2 pt-3 border-t border-light-outline-variant dark:border-dark-outline-variant">
                                <button type="button" id="ms-brief-start-btn" class="w-full py-3.5 rounded bg-light-primary dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container font-label text-label-lg font-semibold text-center hover:opacity-95 transition-opacity">START GAME</button>
                                <a href="#worlds" data-route="worlds" class="w-full py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface">Switch Sector</a>
                            </div>
                        </section>
                    </div>
                </div>

                <!-- ROUTE 6: 06_game_result -->
                <div id="ms-view-result" class="hidden max-w-3xl w-full mx-auto">
                    <div class="rounded-lg overflow-hidden bg-light-surface-container-low dark:bg-dark-surface-container-low border border-solar-amber/60 shadow-2xl">
                        <!-- Top Outcome Header -->
                        <div class="p-4 sm:p-5 border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container dark:bg-dark-surface-container flex flex-col items-center text-center gap-1.5">
                            <div class="flex flex-wrap items-center justify-center gap-2">
                                <span id="ms-res-outcome-badge" class="px-2.5 py-0.5 rounded-full bg-solar-amber text-dark-surface font-mono text-mono-sm uppercase">MISSION COMPLETE</span>
                                <span id="ms-res-rating-badge" class="px-2.5 py-0.5 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high border border-cosmic-teal/50 font-mono text-mono-sm text-cosmic-teal uppercase">RATING —</span>
                            </div>
                            <h1 id="ms-res-score" class="font-display text-3xl sm:text-4xl font-bold text-solar-amber tabular-nums leading-tight">0</h1>
                            <p id="ms-res-subtitle" class="text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">Classic Survival · Earth Orbit</p>
                            <p id="ms-res-reason" class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"></p>
                        </div>

                        <!-- Run Telemetry Grid -->
                        <div class="p-4 sm:p-5 flex flex-col gap-3.5">
                            <div class="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                                <div class="p-3 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-0.5">
                                    <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Survival Duration</span>
                                    <span id="ms-res-time" class="font-mono text-lg sm:text-xl font-bold text-light-on-surface dark:text-dark-on-surface tabular-nums">00:00</span>
                                </div>
                                <div class="p-3 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-0.5">
                                    <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Stage Reached</span>
                                    <span id="ms-res-stage" class="font-mono text-lg sm:text-xl font-bold text-light-on-surface dark:text-dark-on-surface tabular-nums">LVL 1</span>
                                </div>
                                <div class="p-3 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-0.5">
                                    <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Coins Collected</span>
                                    <span id="ms-res-coins" class="font-mono text-lg sm:text-xl font-bold text-solar-amber tabular-nums">+0</span>
                                </div>
                                <div class="p-3 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-0.5">
                                    <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">XP Earned</span>
                                    <span id="ms-res-xp" class="font-mono text-lg sm:text-xl font-bold text-cosmic-teal tabular-nums">+0</span>
                                </div>
                                <div class="p-3 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-0.5">
                                    <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Max Combo / Near Miss</span>
                                    <span id="ms-res-combo" class="font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface tabular-nums">x0 · 0</span>
                                </div>
                                <div class="p-3 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-0.5">
                                    <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Sync Status</span>
                                    <div class="flex items-center gap-2">
                                        <span id="ms-res-sync" class="font-mono text-mono-sm text-cosmic-teal uppercase">SAVING…</span>
                                        <button type="button" id="ms-res-retry-save-btn" class="hidden px-2 py-0.5 rounded bg-dark-error/20 border border-dark-error/60 font-mono text-mono-sm text-dark-error">Retry</button>
                                    </div>
                                </div>
                            </div>

                            <!-- Progression Updates (Level Up / Achievements) -->
                            <div id="ms-res-progression" class="hidden grid grid-cols-1 sm:grid-cols-2 gap-2.5"></div>

                            <!-- Action Buttons -->
                            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                                <button type="button" id="ms-res-play-again-btn" class="w-full py-2.5 rounded bg-light-primary dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container font-label text-label-lg text-center hover:opacity-95 transition-opacity">Play Again</button>
                                <button type="button" id="ms-res-dashboard-btn" class="w-full py-2.5 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-lg text-center hover:border-cosmic-teal transition-colors">Return to Dashboard</button>
                                <button type="button" id="ms-res-briefing-btn" class="w-full py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-sm text-center hover:border-cosmic-teal transition-colors">Change Loadout</button>
                                <button type="button" id="ms-res-leaderboard-btn" class="w-full py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-sm text-center hover:border-cosmic-teal transition-colors">View Leaderboard</button>
                            </div>
                        </div>
                    </div>
                </div>

                ${getSocialViewsHTML()}
                ${getProgressionViewsHTML()}
                ${getSystemViewsHTML()}

                <!-- Legacy Host (kept hidden for DOM compatibility) -->
                <div id="stitch-legacy-host" class="hidden max-w-6xl mx-auto"></div>
            </main>
        </div>

        <!-- Mobile Bottom Navigation Bar -->
        <nav aria-label="Mobile Navigation" class="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-light-surface-container-low dark:bg-dark-surface-container-low border-t border-light-outline-variant dark:border-dark-outline-variant px-2 py-1.5 flex items-center justify-around">
            ${_mobileNavLinkHTML('dashboard', 'Home', 'dashboard')}
            ${_mobileNavLinkHTML('modes', 'Play', 'play')}
            ${_mobileNavLinkHTML('leaderboard', 'Ranks', 'leaderboard')}
            ${_mobileNavLinkHTML('armory', 'Armory', 'armory')}
            ${_mobileNavLinkHTML('profile', 'Profile', 'profile')}
        </nav>
    `;

    _root.appendChild(shell);
    _bindShellEvents();
    _nav.bindListeners();
    bindSocialViews(_root, navigateTo);
    bindProgressionViews(_root, _callbacks.onProfileMutated);
    bindSystemViews(_root, {
        onLogout: _callbacks.onLogout,
        onStartTutorial: _callbacks.onStartTutorial
    });
    const initialRoute = _nav.seedInitialHistory();
    _nav.navigateTo(initialRoute, { fromHistory: true });
    return shell.querySelector('#stitch-legacy-host');
}

const NAV_ICON_ASSETS = Object.freeze({
    play:        'assets/images/nav-icons/play.png',
    dashboard:   'assets/images/nav-icons/dashboard.png',
    universe:    'assets/images/nav-icons/universe.png',
    leaderboard: 'assets/images/nav-icons/leaderboard.png',
    friends:     'assets/images/nav-icons/friends.png',
    armory:      'assets/images/nav-icons/armory.png',
    missions:    'assets/images/nav-icons/missions.png',
    profile:     'assets/images/nav-icons/profile.png'
});

function _navIconHTML(iconKey, isMobile = false) {
    const src = NAV_ICON_ASSETS[iconKey];
    const size = isMobile ? 24 : 28;
    const wrapCls = isMobile ? 'ms-nav-icon-wrap ms-nav-icon-wrap--mobile' : 'ms-nav-icon-wrap';
    const imgCls = isMobile ? 'ms-nav-icon ms-nav-icon--mobile' : 'ms-nav-icon';
    return `<span class="${wrapCls}" aria-hidden="true"><img src="${src}" width="${size}" height="${size}" alt="" class="${imgCls}" decoding="async" draggable="false" /></span>`;
}

function _navLinkHTML(route, label, iconKey) {
    return `<a href="#${route}" data-route="${route}" class="ms-nav-link inline-flex items-center gap-2.5 px-3 py-1.5 rounded text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container font-label text-label-lg transition-colors">
        ${_navIconHTML(iconKey, false)}
        <span class="truncate">${label}</span>
    </a>`;
}

function _drawerLinkHTML(route, label, iconKey) {
    return `<a href="#${route}" data-route="${route}" data-drawer-link class="inline-flex items-center gap-2.5 px-3 py-1.5 rounded font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition-colors">
        ${_navIconHTML(iconKey, true)}
        <span>${label}</span>
    </a>`;
}

function _subNavLinkHTML(route, label) {
    return `<a href="#${route}" data-route="${route}" class="ms-nav-link px-3 py-1.5 rounded text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors">${label}</a>`;
}

function _mobileNavLinkHTML(route, label, iconKey) {
    return `<a href="#${route}" data-route="${route}" class="ms-mobile-nav-link flex flex-col items-center gap-0.5 text-light-on-surface-variant dark:text-dark-on-surface-variant transition-colors">
        ${_navIconHTML(iconKey, true)}
        <span class="text-label-sm">${label}</span>
    </a>`;
}

function _stepperHTML(activeStep) {
    const steps = [
        { num: 1, route: 'modes', label: '1. Select Mode' },
        { num: 2, route: 'worlds', label: '2. Select World' },
        { num: 3, route: 'briefing', label: '3. Briefing & Start' }
    ];
    return `<nav aria-label="Launch Steps" class="flex flex-wrap items-center gap-2 text-label-sm font-mono">
        ${steps.map((s, idx) => {
            const isActive = s.num === activeStep;
            const isDone = s.num < activeStep;
            const cls = isActive
                ? 'bg-cosmic-teal/15 border-cosmic-teal text-cosmic-teal font-semibold'
                : isDone
                    ? 'bg-light-surface-container dark:bg-dark-surface-container border-cosmic-teal/40 text-light-on-surface dark:text-dark-on-surface hover:border-cosmic-teal'
                    : 'bg-light-surface-container-low dark:bg-dark-surface-container-low border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant hover:border-cosmic-teal/60';
            const arrow = idx < steps.length - 1 ? '<span class="text-light-on-surface-variant dark:text-dark-on-surface-variant select-none">→</span>' : '';
            return `<a href="#${s.route}" data-route="${s.route}" class="px-3 py-1 rounded border ${cls} transition-colors">${isDone ? '✓ ' : ''}${s.label}</a>${arrow}`;
        }).join('')}
    </nav>`;
}

function _bindShellEvents() {
    // Route links (prevent default anchor reload & stop bubbling to parent handlers)
    _root.querySelectorAll('[data-route]').forEach((el) => {
        el.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const route = el.dataset.route;
            navigateTo(route);
            const drawer = _root.querySelector('#ms-mobile-drawer');
            const menuBtn = _root.querySelector('#ms-mobile-menu-btn');
            if (drawer && !drawer.hidden) {
                drawer.hidden = true;
                menuBtn?.setAttribute('aria-expanded', 'false');
            }
        });
    });

    // Mobile drawer toggle
    const mobileBtn = _root.querySelector('#ms-mobile-menu-btn');
    const mobileDrawer = _root.querySelector('#ms-mobile-drawer');
    mobileBtn?.addEventListener('click', () => {
        if (!mobileDrawer) return;
        const expanded = mobileBtn.getAttribute('aria-expanded') === 'true';
        mobileDrawer.hidden = expanded;
        mobileBtn.setAttribute('aria-expanded', String(!expanded));
    });

    // Theme toggles
    _root.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
        btn.addEventListener('click', () => toggleTheme());
    });

    // Sound toggle
    const soundBtn = _root.querySelector('#ms-sound-btn');
    const soundLabel = _root.querySelector('#ms-sound-label');
    soundBtn?.addEventListener('click', () => {
        sound.toggleMute();
        if (soundLabel) soundLabel.textContent = sound.muted ? 'Muted' : 'Active';
    });

    // Logout buttons
    _root.querySelector('#ms-logout-btn')?.addEventListener('click', () => _callbacks.onLogout?.());
    _root.querySelector('#ms-header-logout-btn')?.addEventListener('click', () => _callbacks.onLogout?.());

    // Launch Mission CTA
    _root.querySelector('#ms-launch-game-btn')?.addEventListener('click', () => _callbacks.onStartGame?.());

    // Quick Launch Mode cards (Dashboard)
    _root.querySelectorAll('[data-quick-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const modeId = btn.dataset.quickMode;
            _callbacks.onSelectMode?.(modeId);
            _callbacks.onStartGame?.();
        });
    });

    // Direct Time Attack Leaderboard shortcuts (Moderate 120s vs Hard 60s)
    _root.querySelectorAll('[data-open-ta-lb]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const tier = btn.dataset.openTaLb === 'time_attack_60' ? 'time_attack_60' : 'time_attack_120';
            selectGlobalLeaderboardMode('time_attack', tier);
            navigateTo('leaderboard');
        });
    });

    // Mode Selection (03_game_mode_selection) — auto-advance to Step 2 (worlds)
    _root.querySelectorAll('[data-select-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const modeId = btn.dataset.selectMode;
            _callbacks.onSelectMode?.(modeId);
            setTimeout(() => navigateTo('worlds'), 180);
        });
    });

    // Briefing Start Game CTA (05_game_briefing)
    _root.querySelector('#ms-brief-start-btn')?.addEventListener('click', () => {
        _callbacks.onStartGame?.();
    });

    // Game Result CTAs (06_game_result)
    _root.querySelector('#ms-res-play-again-btn')?.addEventListener('click', () => {
        _callbacks.onStartGame?.();
    });
    _root.querySelector('#ms-res-dashboard-btn')?.addEventListener('click', () => {
        navigateTo('dashboard');
    });
    _root.querySelector('#ms-res-briefing-btn')?.addEventListener('click', () => {
        navigateTo('briefing');
    });
    _root.querySelector('#ms-res-leaderboard-btn')?.addEventListener('click', () => {
        navigateTo('leaderboard');
    });
    _root.querySelector('#ms-res-retry-save-btn')?.addEventListener('click', () => {
        _callbacks.onRetrySave?.();
    });

    // Profile: Copy Friend ID
    _root.querySelector('#profile-copy-id-btn')?.addEventListener('click', async () => {
        const friendId = _lastData?.friendId || '';
        const btn = _root.querySelector('#profile-copy-id-btn');
        if (!friendId) return;
        try {
            await navigator.clipboard?.writeText(friendId);
            showToast({ title: 'Copied', subtitle: `Friend ID ${friendId} copied to clipboard.`, tone: 'teal' });
            if (btn) {
                btn.textContent = 'Copied!';
                setTimeout(() => { btn.textContent = 'Copy ID'; }, 1500);
            }
        } catch (e) {}
    });

    // Profile: Save Gamer Tag
    _root.querySelector('#profile-save-name-btn')?.addEventListener('click', async () => {
        const input = _root.querySelector('#profile-display-name-input');
        const btn = _root.querySelector('#profile-save-name-btn');
        const status = _root.querySelector('#profile-name-status');
        if (!input || !btn || !status) return;

        const clean = input.value.trim().replace(/\s+/g, ' ');
        if (clean.length < 2 || clean.length > 18) {
            status.className = 'font-mono text-mono-sm text-dark-error';
            status.textContent = 'Gamer Tag must be 2–18 characters.';
            return;
        }

        btn.disabled = true;
        btn.textContent = 'Saving…';
        status.className = 'font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant';
        status.textContent = 'Syncing with Firestore…';
        try {
            const updated = await _callbacks.onSaveDisplayName?.(clean);
            if (updated) {
                input.value = updated;
                _setText('#ms-header-name', updated);
                status.className = 'font-mono text-mono-sm text-cosmic-teal';
                status.textContent = 'Gamer Tag updated!';
            }
        } catch (err) {
            status.className = 'font-mono text-mono-sm text-dark-error';
            status.textContent = err?.message || 'Failed to update Gamer Tag.';
        } finally {
            btn.disabled = false;
            btn.textContent = 'Save Name';
        }
    });
}

export function navigateTo(route = 'dashboard', options = {}) {
    if (!_root) return;
    _nav.navigateTo(route, options);
}

function _renderRoute(route = 'dashboard') {
    if (!_root) return;
    _currentRoute = route;

    const dashView = _root.querySelector('#ms-view-dashboard');
    const profView = _root.querySelector('#ms-view-profile');
    const modesView = _root.querySelector('#ms-view-modes');
    const worldsView = _root.querySelector('#ms-view-worlds');
    const briefView = _root.querySelector('#ms-view-briefing');
    const resView = _root.querySelector('#ms-view-result');
    const lbView = _root.querySelector('#ms-view-leaderboard');
    const flbView = _root.querySelector('#ms-view-friends-leaderboard');
    const frView = _root.querySelector('#ms-view-friends');
    const stView = _root.querySelector('#ms-view-stats');
    const misView = _root.querySelector('#ms-view-missions');
    const armView = _root.querySelector('#ms-view-armory');
    const achView = _root.querySelector('#ms-view-achievements');
    const histView = _root.querySelector('#ms-view-history');
    const setView = _root.querySelector('#ms-view-settings');
    const htpView = _root.querySelector('#ms-view-how-to-play');
    const legacyHost = _root.querySelector('#stitch-legacy-host');

    dashView?.classList.toggle('hidden', route !== 'dashboard');
    profView?.classList.toggle('hidden', route !== 'profile');
    modesView?.classList.toggle('hidden', route !== 'modes');
    worldsView?.classList.toggle('hidden', route !== 'worlds');
    briefView?.classList.toggle('hidden', route !== 'briefing');
    resView?.classList.toggle('hidden', route !== 'result');
    lbView?.classList.toggle('hidden', route !== 'leaderboard');
    flbView?.classList.toggle('hidden', route !== 'friends-leaderboard');
    frView?.classList.toggle('hidden', route !== 'friends');
    stView?.classList.toggle('hidden', route !== 'stats');
    misView?.classList.toggle('hidden', route !== 'missions');
    armView?.classList.toggle('hidden', route !== 'armory');
    achView?.classList.toggle('hidden', route !== 'achievements');
    histView?.classList.toggle('hidden', route !== 'history');
    setView?.classList.toggle('hidden', route !== 'settings');
    htpView?.classList.toggle('hidden', route !== 'how-to-play');

    const nativeRoutes = new Set(['dashboard', 'profile', 'modes', 'worlds', 'briefing', 'result', 'leaderboard', 'friends-leaderboard', 'friends', 'stats', 'missions', 'armory', 'achievements', 'history', 'settings', 'how-to-play']);
    const legacyPanel = ROUTE_TO_LEGACY_PANEL[route];
    const isLegacy = Boolean(legacyPanel) && !nativeRoutes.has(route);
    legacyHost?.classList.toggle('hidden', !isLegacy);

    if (route === 'leaderboard') loadGlobalLeaderboard();
    else if (route === 'friends-leaderboard') loadFriendsLeaderboard();
    else if (route === 'friends') loadFriendManagement();
    else if (route === 'stats') loadStatisticsView();
    else if (route === 'missions') loadMissionsView();
    else if (route === 'armory') renderArmoryView();
    else if (route === 'achievements') renderAchievementsView();
    else if (route === 'history') loadHistoryView(true);
    else if (route === 'settings') syncSettingsView();

    if (isLegacy) {
        _callbacks.onActivateLegacyPanel?.(legacyPanel, route);
    }

    // Update active nav styles
    _root.querySelectorAll('.ms-nav-link').forEach((a) => {
        const active = a.dataset.route === route;
        a.classList.toggle('is-nav-active', active);
        if (active) a.setAttribute('aria-current', 'page');
        else a.removeAttribute('aria-current');
        a.classList.toggle('bg-light-surface-container', active);
        a.classList.toggle('dark:bg-dark-surface-container', active);
        a.classList.toggle('text-light-primary', active);
        a.classList.toggle('dark:text-dark-primary', active);
        a.classList.toggle('border-l-2', active);
        a.classList.toggle('border-cosmic-teal', active);
        a.classList.toggle('text-light-on-surface-variant', !active);
        a.classList.toggle('dark:text-dark-on-surface-variant', !active);
    });

    _root.querySelectorAll('.ms-mobile-nav-link').forEach((a) => {
        const active = a.dataset.route === route;
        a.classList.toggle('is-nav-active', active);
        if (active) a.setAttribute('aria-current', 'page');
        else a.removeAttribute('aria-current');
        a.classList.toggle('text-light-primary', active);
        a.classList.toggle('dark:text-dark-primary', active);
        a.classList.toggle('text-light-on-surface-variant', !active);
        a.classList.toggle('dark:text-dark-on-surface-variant', !active);
    });

    _root.querySelectorAll('[data-drawer-link]').forEach((a) => {
        const active = a.dataset.route === route;
        a.classList.toggle('is-nav-active', active);
        if (active) a.setAttribute('aria-current', 'page');
        else a.removeAttribute('aria-current');
        a.classList.toggle('bg-light-surface-container', active);
        a.classList.toggle('dark:bg-dark-surface-container', active);
    });

    window.scrollTo({ top: 0, behavior: 'auto' });
}

export function updateMissionShellData({ user, profile, recentRuns = [], gameStats = [], activeWorldId = 'earth', activeModeId = 'classic', activeSkinId = 'cyan', activeAbilityId = 'dash' }) {
    if (!_root || !profile) return;
    setSocialContext(user, profile);
    setProgressionContext({ user, profile, gameStats, activeSkinId, activeAbilityId });
    setSystemContext(user, profile);

    const displayName = profile.displayName || user?.displayName || 'Space Traveller';
    const firstName = displayName.split(' ')[0];
    const friendId = profile.friendId || (user ? generateFriendCode(user.uid, displayName) : 'SS-XXXXXX');
    const lvl = getLevelFromXp(profile.xp || 0);
    const world = getWorldById(activeWorldId);
    const mode = getModeById(activeModeId);
    const totalCoins = profile.totalCoins || 0;
    const totalGems = profile.totalGems || 0;
    const bestScore = profile.bestScore || 0;
    const totalGames = profile.totalGames || 0;
    const highestStage = profile.highestStage || 0;
    const currentStreak = profile.currentStreak || 0;
    const totalTime = _fmtTime(profile.totalSurvivalTime || 0);

    _lastData = { friendId, displayName };

    // Header
    const avatarSrc = user?.photoURL || profile.photoURL || 'assets/stitch/dashboard/image_1.png';
    const hAvatar = _root.querySelector('#ms-header-avatar');
    if (hAvatar) {
        hAvatar.src = avatarSrc;
        hAvatar.onerror = () => { hAvatar.src = 'assets/stitch/dashboard/image_1.png'; };
    }
    _setText('#ms-header-name', displayName);
    _setText('#ms-header-friend-id', friendId);
    _setText('#ms-header-lvl', `LVL ${lvl.level}`);
    _setText('#ms-header-xp-text', `${lvl.currentLevelXp.toLocaleString()} / ${lvl.nextLevelSpan.toLocaleString()} XP`);
    const hXpFill = _root.querySelector('#ms-header-xp-fill');
    if (hXpFill) hXpFill.style.width = `${lvl.progressPct.toFixed(1)}%`;
    _setText('#ms-header-coins', totalCoins.toLocaleString());
    _setText('#ms-header-gems', totalGems.toLocaleString());

    // Dashboard (01)
    _setText('#ms-dash-sector-badge', `Active Sector · ${world.name}`);
    _setText('#ms-dash-welcome', `Welcome back, ${firstName}`);
    if (totalGames > 0 && recentRuns.length > 0) {
        const last = recentRuns[0];
        const lastWorld = getWorldById(last.worldId || activeWorldId).name;
        const lastMode = getModeById(last.mode || activeModeId).name;
        _setText('#ms-dash-summary', `Your last ${lastMode} run scored ${(last.score || 0).toLocaleString()} in ${lastWorld}. Ready for another expedition?`);
    } else {
        _setText('#ms-dash-summary', `Active loadout: ${mode.name} in ${world.name}. Launch your first expedition to record cloud telemetry.`);
    }

    _setText('#ms-metric-best', bestScore > 0 ? bestScore.toLocaleString() : '—');
    _setText('#ms-metric-best-sub', `${world.name} · ${mode.name}`);
    _setText('#ms-metric-coins', totalCoins.toLocaleString());
    _setText('#ms-metric-gems-sub', `${totalGems.toLocaleString()} ${totalGems === 1 ? 'Gem' : 'Gems'} Available`);
    _setText('#ms-metric-games', totalGames.toLocaleString());
    _setText('#ms-metric-time-sub', `${totalTime} Total Flight`);
    _setText('#ms-metric-stage', highestStage > 0 ? `Stage ${highestStage}` : '—');
    _setText('#ms-metric-streak-sub', `${currentStreak} Day Streak`);

    // Recent Runs (Dashboard + Profile)
    const recentHTML = recentRuns.length > 0
        ? recentRuns.slice(0, 3).map((r) => {
            const rWorld = getWorldById(r.worldId || 'earth').name;
            const rMode = getModeById(r.mode || 'classic').name;
            const xpStr = r.xpEarned ? ` · +${r.xpEarned} XP` : '';
            return `<div class="py-3 flex items-center justify-between gap-4">
                <div class="flex flex-col min-w-0">
                    <span class="font-title text-title-md text-light-on-surface dark:text-dark-on-surface truncate">${rMode} · ${rWorld}</span>
                    <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Stage ${r.stageReached || 1} · ${r.coinsCollected || 0} Coins${xpStr}</span>
                </div>
                <span class="font-mono text-mono-md text-solar-amber tabular-nums shrink-0">${(r.score || 0).toLocaleString()}</span>
            </div>`;
        }).join('')
        : `<p class="py-4 text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">No recorded runs yet. Launch a mission to log your first flight.</p>`;

    const dashRecent = _root.querySelector('#ms-dash-recent-list');
    if (dashRecent) dashRecent.innerHTML = recentHTML;
    const profRecent = _root.querySelector('#ms-prof-recent-list');
    if (profRecent) profRecent.innerHTML = recentHTML;

    // Daily Missions preview
    const missions = Array.isArray(profile.dailyMissions?.items) ? profile.dailyMissions.items : [];
    const activeCount = missions.filter((m) => !m.completed).length;
    const badgeEl = _root.querySelector('#ms-missions-badge');
    if (badgeEl) {
        badgeEl.textContent = String(activeCount);
        badgeEl.classList.toggle('hidden', activeCount === 0);
    }
    const missionsEl = _root.querySelector('#ms-dash-missions-list');
    if (missionsEl) {
        missionsEl.innerHTML = missions.length > 0
            ? missions.slice(0, 2).map((m) => {
                const target = Math.max(1, m.target || 1);
                const prog = Math.min(target, m.progress || 0);
                const pct = Math.min(100, Math.round((prog / target) * 100));
                return `<div class="p-3.5 rounded bg-light-surface-container dark:bg-dark-surface-container border ${m.completed ? 'border-cosmic-teal/50' : 'border-light-outline-variant dark:border-dark-outline-variant'} flex flex-col gap-2">
                    <div class="flex items-center justify-between gap-2">
                        <span class="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">${m.label || 'Daily Mission'}</span>
                        <span class="font-mono text-mono-sm ${m.completed ? 'text-cosmic-teal' : 'text-solar-amber'} tabular-nums shrink-0">${m.completed ? 'DONE' : `${prog} / ${target}`}</span>
                    </div>
                    <div class="w-full h-1.5 rounded-full bg-light-surface-container-highest dark:bg-dark-surface-container-highest overflow-hidden">
                        <div class="h-full ${m.completed ? 'bg-cosmic-teal' : 'bg-solar-amber'} rounded-full" style="width: ${pct}%;"></div>
                    </div>
                </div>`;
            }).join('')
            : `<p class="text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">Daily missions sync after your first run.</p>`;
    }

    // Achievements count
    const unlockedIds = Array.isArray(profile.achievements) ? profile.achievements : [];
    _setText('#ms-dash-ach-title', `${unlockedIds.length} / ${ACHIEVEMENTS.length} Unlocked`);

    // Profile (02)
    const pAvatar = _root.querySelector('#ms-prof-avatar');
    if (pAvatar) {
        pAvatar.src = user?.photoURL || profile.photoURL || 'assets/stitch/profile/image_1.png';
        pAvatar.onerror = () => { pAvatar.src = 'assets/stitch/profile/image_1.png'; };
    }
    const nameInput = _root.querySelector('#profile-display-name-input');
    if (nameInput && document.activeElement !== nameInput) {
        nameInput.value = displayName;
    }
    _setText('#ms-prof-friend-id', `ID: ${friendId}`);
    _setText('#ms-prof-xp-label', `LVL ${lvl.level} · ${lvl.currentLevelXp.toLocaleString()} / ${lvl.nextLevelSpan.toLocaleString()} XP`);
    const pXpFill = _root.querySelector('#ms-prof-xp-fill');
    if (pXpFill) pXpFill.style.width = `${lvl.progressPct.toFixed(1)}%`;
    _setText('#ms-prof-coins', totalCoins.toLocaleString());
    _setText('#ms-prof-gems', `${totalGems.toLocaleString()} ${totalGems === 1 ? 'Gem' : 'Gems'}`);
    _setText('#ms-prof-loadout', mode.name);
    _setText('#ms-prof-world', `${world.name} Sector`);
    _setText('#ms-prof-best', bestScore.toLocaleString());
    _setText('#ms-prof-stage', highestStage > 0 ? `Highest Stage: ${highestStage}` : 'Highest Stage: —');
    _setText('#ms-prof-games', totalGames.toLocaleString());
    _setText('#ms-prof-time', `${totalTime} Total Flight`);

    const badgesGrid = _root.querySelector('#ms-prof-badges-grid');
    if (badgesGrid) {
        const unlockedDefs = ACHIEVEMENTS.filter((a) => unlockedIds.includes(a.id)).slice(0, 4);
        badgesGrid.innerHTML = unlockedDefs.length > 0
            ? unlockedDefs.map((a) => `<div class="p-3.5 rounded bg-light-surface-container dark:bg-dark-surface-container border border-solar-amber/50 flex flex-col gap-1">
                <span class="font-title text-title-md text-solar-amber">${escapeHtml(a.title)}</span>
                <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">${escapeHtml(a.desc || '')}</span>
            </div>`).join('')
            : `<p class="col-span-2 text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">No badges unlocked yet. Complete runs and missions to earn achievements.</p>`;
    }

    // Mode Selection (03_game_mode_selection)
    _renderModesView(activeModeId, gameStats);

    // World Selection (04_world_selection)
    _renderWorldsView(profile, gameStats, activeWorldId);

    // Game Briefing (05_game_briefing)
    _renderBriefingView(profile, activeWorldId, activeModeId, activeSkinId, activeAbilityId);
}

function _bestForMode(gameStats, modeIds) {
    let best = 0;
    for (const st of gameStats || []) {
        const gid = String(st.gameId || st.id || '');
        if (modeIds.some((tag) => gid.includes(tag))) {
            best = Math.max(best, st.bestScore || 0);
        }
    }
    return best;
}

function _bestForWorld(gameStats, worldId) {
    const tag = `${String(worldId || 'earth').toUpperCase()}_`;
    let best = 0;
    for (const st of gameStats || []) {
        const gid = String(st.gameId || st.id || '');
        if (gid.startsWith(tag)) {
            best = Math.max(best, st.bestScore || 0);
        }
    }
    return best;
}

function _getMidnightCountdown() {
    const now = new Date();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const diffMs = Math.max(0, midnight - now);
    const hrs = Math.floor(diffMs / 3600000);
    const mins = Math.floor((diffMs % 3600000) / 60000);
    return `${String(hrs).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m`;
}

function _renderModesView(activeModeId, gameStats) {
    const mode = getModeById(activeModeId);
    const pillLabel = activeModeId === 'time_attack_120'
        ? 'Time Attack · 120s Moderate'
        : activeModeId === 'time_attack_60'
            ? 'Time Attack · 60s Hard'
            : mode.name;
    _setText('#ms-modes-selected-pill', pillLabel);

    const pbClassic = _bestForMode(gameStats, ['_CLASSIC_']);
    const pbTA = _bestForMode(gameStats, ['_TIME_ATTACK_']);
    const pbChallenge = _bestForMode(gameStats, ['_CHALLENGE_']);
    const pbDaily = _bestForMode(gameStats, ['_DAILY_SEED_']);

    _setText('#ms-mode-pb-classic', pbClassic > 0 ? `PB: ${pbClassic.toLocaleString()}` : 'PB: —');
    _setText('#ms-mode-pb-ta', pbTA > 0 ? `PB: ${pbTA.toLocaleString()}` : 'PB: —');
    _setText('#ms-mode-pb-challenge', pbChallenge > 0 ? `PB: ${pbChallenge.toLocaleString()}` : 'PB: —');
    _setText('#ms-mode-pb-daily', pbDaily > 0 ? `PB: ${pbDaily.toLocaleString()}` : 'PB: —');

    _setText('#ms-daily-seed-badge', `SEED ${getTodaySeedKey()}`);
    _setText('#ms-daily-seed-sub', `1.2x Score · Resets in ${_getMidnightCountdown()}`);

    const isTimeAttack = activeModeId === 'time_attack_120' || activeModeId === 'time_attack_60';
    _root.querySelectorAll('.ms-mode-card').forEach((card) => {
        const cardMode = card.dataset.selectMode || (card.dataset.modeGroup === 'time_attack' ? 'time_attack' : '');
        const selected = cardMode === activeModeId || (cardMode === 'time_attack' && isTimeAttack);
        card.classList.toggle('border-2', selected);
        card.classList.toggle('border-cosmic-teal', selected);
        card.classList.toggle('bg-light-surface-container', selected);
        card.classList.toggle('dark:bg-dark-surface-container', selected);
        card.classList.toggle('border-light-outline-variant', !selected);
        card.classList.toggle('dark:border-dark-outline-variant', !selected);
    });

    _root.querySelectorAll('.ms-ta-tier').forEach((tierBtn) => {
        const mId = tierBtn.dataset.selectMode;
        const selected = mId === activeModeId;
        tierBtn.classList.toggle('border-2', selected);
        tierBtn.classList.toggle('border-cosmic-teal', selected && mId === 'time_attack_120');
        tierBtn.classList.toggle('border-solar-amber', selected && mId === 'time_attack_60');
    });
}

function _renderWorldsView(profile, gameStats, activeWorldId) {
    const grid = _root.querySelector('#ms-worlds-grid');
    if (!grid) return;

    const bestScore = profile.bestScore || 0;
    const totalCoins = profile.totalCoins || 0;
    const unlockedList = profile.unlockedWorlds || [];
    const ownedArtifacts = Array.isArray(profile.collectedArtifacts) ? profile.collectedArtifacts : [];

    grid.innerHTML = WORLDS.map((w) => {
        const unlocked = isWorldUnlocked(w, bestScore, totalCoins, unlockedList);
        const isSelected = w.id === activeWorldId;
        const imgSrc = WORLD_IMAGES[w.id] || WORLD_IMAGES.earth;
        const worldBest = _bestForWorld(gameStats, w.id);
        const art = getArtifactForWorld(w.id);
        const hasArt = ownedArtifacts.includes(art.id);

        if (!unlocked) {
            return `<article data-locked-world="${w.id}" class="cursor-not-allowed rounded-lg overflow-hidden bg-light-surface-container-lowest dark:bg-dark-surface-dim border border-dashed border-light-outline-variant dark:border-dark-outline-variant flex flex-col justify-between">
                <div>
                    <div class="relative h-28 overflow-hidden">
                        <img src="${imgSrc}" alt="${w.name}" class="w-full h-full object-cover grayscale opacity-50">
                        <span class="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-sm bg-dark-surface/90 border border-dark-outline-variant font-mono text-mono-sm text-dark-on-surface-variant">LOCKED</span>
                    </div>
                    <div class="p-3.5 flex flex-col gap-1">
                        <h2 class="font-headline text-title-md text-light-on-surface-variant dark:text-dark-on-surface-variant">${w.name}</h2>
                        <p class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">${w.description}</p>
                    </div>
                </div>
                <div class="px-3.5 pb-3 pt-2 border-t border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between gap-2">
                    <span class="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Need ${w.unlockScore.toLocaleString()} Score or ${w.unlockCoins} Coins</span>
                    <span class="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0">Locked</span>
                </div>
            </article>`;
        }

        const borderCls = isSelected
            ? 'bg-light-surface-container dark:bg-dark-surface-container border-2 border-cosmic-teal'
            : 'bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant hover:border-cosmic-teal/70';

        return `<article data-select-world="${w.id}" role="button" tabindex="0" class="cursor-pointer rounded-lg overflow-hidden ${borderCls} flex flex-col justify-between transition-colors">
            <div>
                <div class="relative h-28 overflow-hidden">
                    <img src="${imgSrc}" alt="${w.name}" class="w-full h-full object-cover">
                    ${isSelected ? '<span class="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-sm bg-dark-primary-container font-mono text-mono-sm text-dark-on-primary-container">SELECTED</span>' : ''}
                    <span class="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-sm bg-dark-surface/90 border border-cosmic-teal/50 font-mono text-mono-sm text-cosmic-teal">${w.twistLabel.toUpperCase()}</span>
                </div>
                <div class="p-3.5 flex flex-col gap-1">
                    <h2 class="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">${w.name}</h2>
                    <p class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">${w.description}</p>
                </div>
            </div>
            <div class="px-3.5 pb-3 pt-2 border-t border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between gap-2">
                <span class="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">Best: ${worldBest > 0 ? worldBest.toLocaleString() : '—'}${hasArt ? ` · ★ ${art.name}` : ''}</span>
                <span class="font-label text-label-sm ${isSelected ? 'text-cosmic-teal font-semibold' : 'text-light-primary dark:text-dark-primary'} shrink-0">${isSelected ? 'Active →' : 'Select →'}</span>
            </div>
        </article>`;
    }).join('');

    grid.querySelectorAll('[data-select-world]').forEach((card) => {
        const selectAndAdvance = () => {
            _callbacks.onSelectWorld?.(card.dataset.selectWorld);
            setTimeout(() => navigateTo('briefing'), 180);
        };
        card.addEventListener('click', selectAndAdvance);
        card.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                selectAndAdvance();
            }
        });
    });

    grid.querySelectorAll('[data-locked-world]').forEach((card) => {
        card.addEventListener('click', () => {
            const w = getWorldById(card.dataset.lockedWorld);
            showToast({
                title: `${w.name} Locked`,
                subtitle: `Requires ${w.unlockScore.toLocaleString()} Best Score or ${w.unlockCoins} Coins.`,
                tone: 'amber'
            });
        });
    });
}

function _getBriefingControlsHTML(modeId) {
    if (modeId === 'time_attack_60' || modeId === 'time_attack_120') {
        const energyPct = modeId === 'time_attack_60' ? 10 : 8;
        const durationSec = modeId === 'time_attack_60' ? 60 : 120;
        const keyCls = 'px-1.5 py-0.5 rounded-sm bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface shrink-0';
        return `<div class="flex flex-col gap-2">
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                <div class="flex items-center gap-2"><kbd class="${keyCls}">W / ↑</kbd><span>Move Up</span></div>
                <div class="flex items-center gap-2"><kbd class="${keyCls}">S / ↓</kbd><span>Move Down</span></div>
                <div class="flex items-center gap-2"><kbd class="${keyCls}">A / ←</kbd><span>Move Left</span></div>
                <div class="flex items-center gap-2"><kbd class="${keyCls}">D / →</kbd><span>Move Right</span></div>
            </div>
            <div class="flex items-center gap-2 text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                <span class="px-1.5 py-0.5 rounded-sm bg-cosmic-teal/20 font-mono text-mono-sm text-cosmic-teal shrink-0">COINS</span>
                <span>Restore Rocket Energy (+${energyPct}% per coin)</span>
            </div>
            <div class="p-2.5 rounded bg-light-surface-container dark:bg-dark-surface-container border border-cosmic-teal/35 flex flex-col gap-0.5">
                <span class="font-mono text-mono-sm text-cosmic-teal uppercase">Mission Objective · ${durationSec}s</span>
                <p class="text-label-sm text-light-on-surface dark:text-dark-on-surface">Dodge incoming attacks. Move in all four directions and survive until the timer runs out.</p>
            </div>
        </div>`;
    }

    return `<div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
        <div class="flex items-center gap-2"><kbd class="px-1.5 py-0.5 rounded-sm bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface shrink-0">A / D</kbd><span>Move Left / Right</span></div>
        <div class="flex items-center gap-2"><kbd class="px-1.5 py-0.5 rounded-sm bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface shrink-0">SPACE</kbd><span>Jump onto Platforms</span></div>
        <div class="flex items-center gap-2"><kbd class="px-1.5 py-0.5 rounded-sm bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface shrink-0">S / ↓</kbd><span>Crouch Under Hazards</span></div>
        <div class="flex items-center gap-2"><span class="px-1.5 py-0.5 rounded-sm bg-cosmic-teal/20 font-mono text-mono-sm text-cosmic-teal shrink-0">10 COINS</span><span>Grants 1 Shield</span></div>
    </div>`;
}

function _renderBriefingView(profile, activeWorldId, activeModeId, activeSkinId, activeAbilityId) {
    const world = getWorldById(activeWorldId);
    const mode = getModeById(activeModeId);
    const regCfg = resolveGameConfig(activeWorldId, activeModeId);
    const ability = getAbilityById(activeAbilityId);
    const artifact = getArtifactForWorld(world.id);
    const ownedArtifacts = Array.isArray(profile.collectedArtifacts) ? profile.collectedArtifacts : [];
    const hasArt = ownedArtifacts.includes(artifact.id);

    const imgEl = _root.querySelector('#ms-brief-img');
    if (imgEl) {
        imgEl.src = WORLD_IMAGES[world.id] || 'assets/stitch/briefing/image_1.png';
        imgEl.alt = `${world.name} sector briefing`;
    }

    _setText('#ms-brief-badge', `${mode.badge} · ${regCfg.difficulty}`);
    _setText('#ms-brief-title', `${world.name} · ${mode.name}`);
    _setText('#ms-brief-mode', mode.name);
    _setText('#ms-brief-world', world.name);
    _setText('#ms-brief-twist', world.twistLabel);
    _setText('#ms-brief-ability', ability.name);
    _setText('#ms-brief-artifact', hasArt ? `${artifact.name} (Collected)` : `${artifact.name} (Spawns Mid-Run)`);

    const controlsEl = _root.querySelector('#ms-brief-controls');
    if (controlsEl) {
        controlsEl.innerHTML = _getBriefingControlsHTML(mode.id);
    }

    const skinsGrid = _root.querySelector('#ms-brief-skins-grid');
    if (skinsGrid) {
        const unlockedSkinIds = Array.isArray(profile.unlockedSkins) ? profile.unlockedSkins : ['cyan'];
        const unlockedSkins = SKINS.filter((s) => unlockedSkinIds.includes(s.id) || s.cost === 0);
        skinsGrid.innerHTML = unlockedSkins.map((s) => {
            const equipped = s.id === activeSkinId;
            return `<button type="button" data-brief-skin="${s.id}" class="p-3 rounded bg-light-surface-container dark:bg-dark-surface-container ${equipped ? 'border-2 border-cosmic-teal' : 'border border-light-outline-variant dark:border-dark-outline-variant hover:border-cosmic-teal/60'} text-left flex flex-col gap-1 transition-colors">
                <span class="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">${s.name}</span>
                <span class="text-label-sm ${equipped ? 'text-cosmic-teal' : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'}">${equipped ? 'Equipped' : 'Unlocked'}</span>
            </button>`;
        }).join('');

        skinsGrid.querySelectorAll('[data-brief-skin]').forEach((btn) => {
            btn.addEventListener('click', () => {
                _callbacks.onSelectSkin?.(btn.dataset.briefSkin);
            });
        });
    }
}

function _setText(selector, value) {
    const el = _root?.querySelector(selector);
    if (el) el.textContent = value;
}

function _fmtTime(sec) {
    const s = Math.max(0, Math.floor(sec));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const rem = s % 60;
    if (h > 0) return `${h}h ${m}m`;
    if (m > 0) return `${m}m ${rem}s`;
    return `${rem}s`;
}

export function showResultView(payload = {}) {
    if (!_root) return;
    navigateTo('result');

    const world = getWorldById(payload.worldId || 'earth');
    const mode = getModeById(payload.mode || 'classic');
    const isVictory = payload.gameStatus === 'completed' && (mode.duration > 0 || payload.isExpedition);
    const isFailed = payload.gameStatus === 'failed';

    const badge = _root.querySelector('#ms-res-outcome-badge');
    if (badge) {
        if (isVictory) {
            badge.textContent = 'EXPEDITION SURVIVED';
            badge.className = 'px-3 py-1 rounded-full bg-cosmic-teal text-dark-surface font-mono text-mono-sm uppercase';
        } else if (isFailed) {
            badge.textContent = 'MISSION FAILED';
            badge.className = 'px-3 py-1 rounded-full bg-dark-error/20 border border-dark-error/60 text-dark-error font-mono text-mono-sm uppercase';
        } else {
            badge.textContent = 'RUN CONCLUDED';
            badge.className = 'px-3 py-1 rounded-full bg-solar-amber text-dark-surface font-mono text-mono-sm uppercase';
        }
    }

    _setText('#ms-res-rating-badge', 'RATING —');
    _setText('#ms-res-score', (payload.score || 0).toLocaleString());
    _setText('#ms-res-subtitle', `${mode.name} · ${world.name}`);
    _setText('#ms-res-reason', payload.reason || '');

    const secs = Math.max(0, Math.floor(payload.survivalTime || 0));
    const mm = String(Math.floor(secs / 60)).padStart(2, '0');
    const ss = String(secs % 60).padStart(2, '0');
    _setText('#ms-res-time', `${mm}:${ss}`);
    _setText('#ms-res-stage', `LVL ${payload.highestStageReached || 1}`);
    _setText('#ms-res-coins', `+${(payload.coinsCollected || 0).toLocaleString()}`);
    _setText('#ms-res-xp', '+0');
    _setText('#ms-res-combo', `x${payload.maxCombo || 0} · ${payload.nearMissCount || 0} NM${payload.bossesDefeated ? ` · ${payload.bossesDefeated} Boss` : ''}`);

    const syncEl = _root.querySelector('#ms-res-sync');
    if (syncEl) {
        syncEl.textContent = 'SAVING…';
        syncEl.className = 'font-mono text-mono-sm text-solar-amber uppercase';
    }
    _root.querySelector('#ms-res-retry-save-btn')?.classList.add('hidden');

    const progEl = _root.querySelector('#ms-res-progression');
    if (progEl) {
        progEl.innerHTML = '';
        progEl.classList.add('hidden');
    }

    if (_latestSaveUpdate && _latestSaveUpdate.runData?.runId === payload.runId) {
        updateResultSaveState(_latestSaveUpdate);
    }
}

export function updateResultSaveState(update = {}) {
    _latestSaveUpdate = update;
    if (!_root) return;
    const syncEl = _root.querySelector('#ms-res-sync');
    const retryBtn = _root.querySelector('#ms-res-retry-save-btn');

    if (update.status === 'error') {
        if (syncEl) {
            syncEl.textContent = 'SYNC FAILED';
            syncEl.className = 'font-mono text-mono-sm text-dark-error uppercase';
        }
        retryBtn?.classList.remove('hidden');
        return;
    }

    if (update.status === 'saved' && update.res) {
        const { isNewBest, xpEarned, leveledUp, newLevel, newlyUnlockedAchievements, performanceRating } = update.res;
        if (syncEl) {
            syncEl.textContent = 'SYNCED';
            syncEl.className = 'font-mono text-mono-sm text-cosmic-teal uppercase';
        }
        retryBtn?.classList.add('hidden');
        _setText('#ms-res-rating-badge', `RATING ${performanceRating || 'C'}`);
        _setText('#ms-res-xp', `+${(xpEarned || 0).toLocaleString()}`);

        if (isNewBest) {
            const badge = _root.querySelector('#ms-res-outcome-badge');
            if (badge) {
                badge.textContent = 'NEW PERSONAL BEST!';
                badge.className = 'px-3 py-1 rounded-full bg-solar-amber text-dark-surface font-mono text-mono-sm uppercase';
            }
        }

        const progEl = _root.querySelector('#ms-res-progression');
        if (progEl) {
            const cards = [];
            if (leveledUp) {
                cards.push(`<div class="p-4 rounded bg-light-surface-container dark:bg-dark-surface-container border border-cosmic-teal/50 flex flex-col gap-1">
                    <span class="font-mono text-mono-sm text-cosmic-teal uppercase">Pilot Promoted</span>
                    <span class="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">Level ${newLevel} Reached</span>
                </div>`);
            }
            if (Array.isArray(newlyUnlockedAchievements)) {
                newlyUnlockedAchievements.forEach((a) => {
                    cards.push(`<div class="p-4 rounded bg-light-surface-container dark:bg-dark-surface-container border border-nebula-violet/50 flex flex-col gap-1">
                        <span class="font-mono text-mono-sm text-light-on-tertiary-container dark:text-dark-tertiary uppercase">Achievement Unlocked</span>
                        <span class="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">${escapeHtml(a.title)}</span>
                    </div>`);
                });
            }
            if (cards.length > 0) {
                progEl.innerHTML = cards.join('');
                progEl.classList.remove('hidden');
            }
        }
    }
}
