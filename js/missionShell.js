/* -------------------------------------------------------------
   SHOOTING SKY — Stitch Mission Shell, Dashboard (01) & Profile (02)
   Persistent authenticated SPA shell with desktop sidebar, mobile
   drawer & bottom nav, top pilot telemetry header, and live Firestore
   data bindings.
   ------------------------------------------------------------- */

import { getLevelFromXp } from './progression.js';
import { getWorldById } from './worlds.js';
import { getModeById } from './modes.js';
import { ACHIEVEMENTS } from './achievements.js';
import { generateFriendCode } from './social.js';
import { toggleTheme, getTheme } from './theme.js';
import { sound } from './audio.js';

let _root = null;
let _callbacks = {};
let _currentRoute = 'dashboard';
let _lastData = null;

const ROUTE_TO_LEGACY_PANEL = {
    modes: 'stats',
    worlds: 'stats',
    briefing: 'stats',
    stats: 'stats',
    leaderboard: 'leaderboard',
    'friends-leaderboard': 'leaderboard',
    friends: 'leaderboard',
    missions: 'missions',
    achievements: 'missions',
    armory: 'armory',
    history: 'history'
};

export function initMissionShell(containerEl, callbacks = {}) {
    _root = containerEl;
    _callbacks = callbacks;

    const isLight = getTheme() === 'light';
    const shell = document.createElement('div');
    shell.id = 'mission-shell-root';
    shell.className = 'min-h-screen flex flex-col lg:flex-row bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface font-body antialiased';
    shell.innerHTML = `
        <!-- Persistent Desktop Sidebar (240px) -->
        <aside id="app-sidebar" class="hidden lg:flex w-60 lg:min-h-screen shrink-0 bg-light-surface-container-low dark:bg-dark-surface-container-low border-r border-light-outline-variant dark:border-dark-outline-variant flex-col justify-between p-5 gap-6">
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
                    ${_navLinkHTML('dashboard', 'Dashboard', '<rect width="7" height="9" x="3" y="3" rx="1"></rect><rect width="7" height="5" x="14" y="3" rx="1"></rect><rect width="7" height="9" x="14" y="12" rx="1"></rect><rect width="7" height="5" x="3" y="16" rx="1"></rect>')}
                    ${_navLinkHTML('modes', 'Play', '<polygon points="6 3 20 12 6 21 6 3"></polygon>')}
                    ${_navLinkHTML('worlds', 'Universe', '<circle cx="12" cy="12" r="10"></circle><path d="M2 12h20"></path>')}
                    ${_navLinkHTML('leaderboard', 'Leaderboard', '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"></path><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"></path><path d="M4 22h16"></path><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"></path>')}
                    ${_navLinkHTML('friends', 'Friends', '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><path d="M22 21v-2a4 4 0 0 0-3-3.87"></path>')}
                    ${_navLinkHTML('armory', 'Armory', '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>')}
                    <a href="#missions" data-route="missions" class="ms-nav-link inline-flex items-center justify-between px-3 py-2 rounded text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container font-label text-label-lg transition-colors">
                        <span class="inline-flex items-center gap-3">
                            <svg class="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><circle cx="12" cy="12" r="3"></circle></svg>
                            <span>Missions</span>
                        </span>
                        <span id="ms-missions-badge" class="hidden px-1.5 py-0.5 rounded-sm bg-solar-amber text-dark-surface font-mono text-mono-sm tabular-nums">0</span>
                    </a>
                    ${_navLinkHTML('profile', 'Profile', '<circle cx="12" cy="8" r="5"></circle><path d="M20 21a8 8 0 0 0-16 0"></path>')}
                </nav>

                <div class="pt-4 border-t border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-1">
                    <span class="px-3 pb-1 font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase">More</span>
                    ${_subNavLinkHTML('stats', 'Statistics')}
                    ${_subNavLinkHTML('history', 'History')}
                    ${_subNavLinkHTML('achievements', 'Achievements')}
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
            <header class="w-full px-4 sm:px-6 md:px-8 py-4 border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low">
                <div class="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-4">
                    <div class="flex items-center gap-3.5 min-w-0">
                        <button type="button" id="ms-mobile-menu-btn" aria-label="Toggle navigation menu" aria-expanded="false" class="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface shrink-0">
                            <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><line x1="3" y1="6" x2="21" y2="6"></line><line x1="3" y1="12" x2="21" y2="12"></line><line x1="3" y1="18" x2="21" y2="18"></line></svg>
                        </button>
                        <a href="#profile" data-route="profile" class="relative shrink-0">
                            <img id="ms-header-avatar" src="assets/stitch/dashboard/image_1.png" alt="Pilot avatar" class="w-11 h-11 rounded-full object-cover border-2 border-cosmic-teal">
                            <span class="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-cosmic-teal border-2 border-dark-surface-container-low" aria-hidden="true"></span>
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
                    <a href="#dashboard" data-route="dashboard" data-drawer-link class="px-3 py-2 rounded font-label text-label-md">Dashboard</a>
                    <a href="#modes" data-route="modes" data-drawer-link class="px-3 py-2 rounded font-label text-label-md">Game Modes</a>
                    <a href="#worlds" data-route="worlds" data-drawer-link class="px-3 py-2 rounded font-label text-label-md">Worlds</a>
                    <a href="#leaderboard" data-route="leaderboard" data-drawer-link class="px-3 py-2 rounded font-label text-label-md">Leaderboard</a>
                    <a href="#friends" data-route="friends" data-drawer-link class="px-3 py-2 rounded font-label text-label-md">Friends</a>
                    <a href="#missions" data-route="missions" data-drawer-link class="px-3 py-2 rounded font-label text-label-md">Missions &amp; Achievements</a>
                    <a href="#armory" data-route="armory" data-drawer-link class="px-3 py-2 rounded font-label text-label-md">Armory</a>
                    <a href="#history" data-route="history" data-drawer-link class="px-3 py-2 rounded font-label text-label-md">History &amp; Stats</a>
                    <a href="#profile" data-route="profile" data-drawer-link class="px-3 py-2 rounded font-label text-label-md">Profile</a>
                    <a href="#how-to-play" data-route="how-to-play" data-drawer-link class="px-3 py-2 rounded font-label text-label-md">How to Play</a>
                </div>
            </header>

            <main class="flex-1 p-4 sm:p-6 md:p-8">
                <!-- ROUTE 1: 01_player_dashboard -->
                <div id="ms-view-dashboard" class="max-w-6xl mx-auto flex flex-col gap-6">
                    <!-- Hero Continue Playing Card -->
                    <section class="relative rounded-lg overflow-hidden bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant">
                        <div class="grid grid-cols-1 md:grid-cols-12 items-center">
                            <div class="md:col-span-7 p-6 md:p-8 flex flex-col gap-4">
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
                <div id="ms-view-profile" class="hidden max-w-5xl mx-auto flex flex-col gap-6">
                    <!-- Profile Identity Card -->
                    <section class="p-6 md:p-8 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-col md:flex-row md:items-center justify-between gap-6">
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

                <!-- ROUTE BRIDGE: Phases 4-8 Legacy Panels -->
                <div id="stitch-legacy-host" class="hidden max-w-6xl mx-auto"></div>
            </main>
        </div>

        <!-- Mobile Bottom Navigation Bar -->
        <nav aria-label="Mobile Navigation" class="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-light-surface-container-low dark:bg-dark-surface-container-low border-t border-light-outline-variant dark:border-dark-outline-variant px-2 py-2 flex items-center justify-around">
            ${_mobileNavLinkHTML('dashboard', 'Home', '<rect width="7" height="9" x="3" y="3" rx="1"></rect><rect width="7" height="5" x="14" y="3" rx="1"></rect><rect width="7" height="9" x="14" y="12" rx="1"></rect><rect width="7" height="5" x="3" y="16" rx="1"></rect>')}
            ${_mobileNavLinkHTML('modes', 'Play', '<polygon points="6 3 20 12 6 21 6 3"></polygon>')}
            ${_mobileNavLinkHTML('leaderboard', 'Ranks', '<path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"></path><path d="M4 22h16"></path>')}
            ${_mobileNavLinkHTML('armory', 'Armory', '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>')}
            ${_mobileNavLinkHTML('profile', 'Profile', '<circle cx="12" cy="8" r="5"></circle><path d="M20 21a8 8 0 0 0-16 0"></path>')}
        </nav>
    `;

    _root.appendChild(shell);
    _bindShellEvents();
    navigateTo('dashboard');
    return shell.querySelector('#stitch-legacy-host');
}

function _navLinkHTML(route, label, svgPaths) {
    return `<a href="#${route}" data-route="${route}" class="ms-nav-link inline-flex items-center gap-3 px-3 py-2 rounded text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container font-label text-label-lg transition-colors">
        <svg class="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true">${svgPaths}</svg>
        <span>${label}</span>
    </a>`;
}

function _subNavLinkHTML(route, label) {
    return `<a href="#${route}" data-route="${route}" class="ms-nav-link px-3 py-1.5 rounded text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors">${label}</a>`;
}

function _mobileNavLinkHTML(route, label, svgPaths) {
    return `<a href="#${route}" data-route="${route}" class="ms-mobile-nav-link flex flex-col items-center gap-0.5 text-light-on-surface-variant dark:text-dark-on-surface-variant">
        <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75">${svgPaths}</svg>
        <span class="text-label-sm">${label}</span>
    </a>`;
}

function _bindShellEvents() {
    // Route links
    _root.querySelectorAll('[data-route]').forEach((el) => {
        el.addEventListener('click', (e) => {
            e.preventDefault();
            const route = el.dataset.route;
            if (route === 'how-to-play') {
                _callbacks.onHowToPlay?.();
                return;
            }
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

    // Quick Launch Mode cards
    _root.querySelectorAll('[data-quick-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const modeId = btn.dataset.quickMode;
            _callbacks.onSelectMode?.(modeId);
            _callbacks.onStartGame?.();
        });
    });

    // Profile: Copy Friend ID
    _root.querySelector('#profile-copy-id-btn')?.addEventListener('click', async () => {
        const friendId = _lastData?.friendId || '';
        const btn = _root.querySelector('#profile-copy-id-btn');
        if (!friendId) return;
        try {
            await navigator.clipboard?.writeText(friendId);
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

export function navigateTo(route = 'dashboard') {
    if (!_root) return;
    _currentRoute = route;

    const dashView = _root.querySelector('#ms-view-dashboard');
    const profView = _root.querySelector('#ms-view-profile');
    const legacyHost = _root.querySelector('#stitch-legacy-host');

    dashView?.classList.toggle('hidden', route !== 'dashboard');
    profView?.classList.toggle('hidden', route !== 'profile');

    const legacyPanel = ROUTE_TO_LEGACY_PANEL[route];
    const isLegacy = Boolean(legacyPanel) && route !== 'dashboard' && route !== 'profile';
    legacyHost?.classList.toggle('hidden', !isLegacy);

    if (isLegacy) {
        _callbacks.onActivateLegacyPanel?.(legacyPanel, route);
    }

    // Update active nav styles
    _root.querySelectorAll('.ms-nav-link').forEach((a) => {
        const active = a.dataset.route === route;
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
        a.classList.toggle('text-light-primary', active);
        a.classList.toggle('dark:text-dark-primary', active);
        a.classList.toggle('text-light-on-surface-variant', !active);
        a.classList.toggle('dark:text-dark-on-surface-variant', !active);
    });

    window.scrollTo({ top: 0, behavior: 'auto' });
}

export function updateMissionShellData({ user, profile, recentRuns = [], activeWorldId = 'earth', activeModeId = 'classic' }) {
    if (!_root || !profile) return;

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
    _setText('#ms-metric-gems-sub', `${totalGems.toLocaleString()} Gems Available`);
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
    _setText('#ms-prof-gems', `${totalGems.toLocaleString()} Gems`);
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
                <span class="font-title text-title-md text-solar-amber">${a.title}</span>
                <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">${a.desc || ''}</span>
            </div>`).join('')
            : `<p class="col-span-2 text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">No badges unlocked yet. Complete runs and missions to earn achievements.</p>`;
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
