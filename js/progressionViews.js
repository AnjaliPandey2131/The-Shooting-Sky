/* -------------------------------------------------------------
   SHOOTING SKY — Stitch Progression Views (10, 11, 12, 13, 14)
   Implements 10_player_statistics, 11_missions, 12_armory,
   13_achievements, and 14_game_history using real Firestore data.
   ------------------------------------------------------------- */

import {
    fetchRecentRuns,
    fetchGameStats,
    claimDailyReward,
    fetchCommunityGoal,
    unlockAndEquipSkin,
    equipSkin,
    unlockAndEquipAbility,
    equipAbility
} from './db.js';
import { WORLDS, getWorldById } from './worlds.js';
import { getModeById } from './modes.js';
import { SKINS } from './skins.js';
import { ABILITIES } from './abilities.js';
import { WORLD_ARTIFACTS } from './artifacts.js';
import { ACHIEVEMENTS } from './achievements.js';
import { DAILY_REWARDS, normalizeDailyRewardState } from './rewards.js';
import { MISSION_DEFS, WEEKLY_MISSION_DEFS, SEASONAL_EVENT } from './missions.js';

let _root = null;
let _ctx = { user: null, profile: null, gameStats: [], activeSkinId: 'cyan', activeAbilityId: 'dash' };
let _onProfileMutated = null;

let _armoryTab = 'skins';
let _achFilter = 'all';
let _histModeFilter = 'all';
let _histWorldFilter = 'all';
let _histRuns = [];
let _histLastDoc = null;
let _histHasMore = false;

export function getProgressionViewsHTML() {
    return `
        <!-- ROUTE 10: 10_player_statistics -->
        <div id="ms-view-stats" class="hidden max-w-6xl mx-auto flex flex-col gap-6">
            <div class="flex flex-wrap items-end justify-between gap-4">
                <div class="flex flex-col gap-1">
                    <span id="ms-st-sub" class="font-mono text-mono-sm text-light-primary dark:text-dark-primary uppercase">Telemetry &amp; Analytics</span>
                    <h1 class="font-display text-display-md-mobile md:text-display-md text-light-on-surface dark:text-dark-on-surface">Player Statistics</h1>
                </div>
                <button type="button" id="ms-st-refresh-btn" class="px-3.5 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm hover:border-cosmic-teal">Refresh</button>
            </div>

            <!-- 5 Key Lifetime Metrics -->
            <div class="grid grid-cols-2 md:grid-cols-5 gap-4">
                <article class="p-4 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant">
                    <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Total Games</span>
                    <p id="ms-st-games" class="font-mono text-mono-lg text-light-on-surface dark:text-dark-on-surface tabular-nums">0</p>
                </article>
                <article class="p-4 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant">
                    <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Highest Score</span>
                    <p id="ms-st-best" class="font-mono text-mono-lg text-solar-amber tabular-nums">0</p>
                </article>
                <article class="p-4 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant">
                    <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Average Score</span>
                    <p id="ms-st-avg" class="font-mono text-mono-lg text-light-primary dark:text-dark-primary tabular-nums">—</p>
                </article>
                <article class="p-4 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant">
                    <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Total Coins</span>
                    <p id="ms-st-coins" class="font-mono text-mono-lg text-solar-amber tabular-nums">0</p>
                </article>
                <article class="p-4 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant">
                    <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Total Survival Time</span>
                    <p id="ms-st-time" class="font-mono text-mono-lg text-light-on-surface dark:text-dark-on-surface tabular-nums">0s</p>
                </article>
            </div>

            <!-- Secondary Combat & Streak Metrics -->
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <article class="p-4 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant">
                    <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Highest Stage</span>
                    <p id="ms-st-stage" class="font-mono text-mono-md text-cosmic-teal tabular-nums">—</p>
                </article>
                <article class="p-4 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant">
                    <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Best Combo / Near Misses</span>
                    <p id="ms-st-combo" class="font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface tabular-nums">x0 · 0</p>
                </article>
                <article class="p-4 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant">
                    <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Bosses Defeated</span>
                    <p id="ms-st-bosses" class="font-mono text-mono-md text-nebula-violet tabular-nums">0</p>
                </article>
                <article class="p-4 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant">
                    <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Daily Streak (Current / Best)</span>
                    <p id="ms-st-streak" class="font-mono text-mono-md text-solar-amber tabular-nums">0d / 0d</p>
                </article>
            </div>

            <!-- Recent Score Trends Chart -->
            <section class="p-6 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-4">
                <div class="flex items-center justify-between">
                    <h2 class="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">Recent Score Trends (Last 7 Runs)</h2>
                    <span id="ms-st-trend-label" class="font-mono text-mono-sm text-cosmic-teal">—</span>
                </div>
                <div id="ms-st-chart-wrap" class="w-full">
                    <p class="py-6 text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">Play at least 2 runs to visualize score trends.</p>
                </div>
            </section>

            <!-- Mode-wise & World-wise Performance -->
            <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <section class="p-6 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-4">
                    <h2 class="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">Mode-wise Best Scores</h2>
                    <div id="ms-st-modes-bars" class="flex flex-col gap-3"></div>
                </section>
                <section class="p-6 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-4">
                    <h2 class="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">World-wise Best Scores</h2>
                    <div id="ms-st-worlds-bars" class="flex flex-col gap-3"></div>
                </section>
            </div>
        </div>

        <!-- ROUTE 11: 11_missions -->
        <div id="ms-view-missions" class="hidden max-w-5xl mx-auto flex flex-col gap-8">
            <div class="flex flex-wrap items-end justify-between gap-4">
                <div class="flex flex-col gap-1">
                    <span id="ms-mis-sub" class="font-mono text-mono-sm text-solar-amber uppercase">Daily &amp; Weekly Objectives</span>
                    <h1 class="font-display text-display-md-mobile md:text-display-md text-light-on-surface dark:text-dark-on-surface">Missions &amp; Rewards</h1>
                </div>
                <span class="font-mono text-mono-sm text-nebula-violet">${SEASONAL_EVENT.name} · ${SEASONAL_EVENT.subtitle}</span>
            </div>

            <!-- 7-Day Daily Rewards Calendar -->
            <section class="p-6 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-4">
                <div class="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h2 class="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">7-Day Daily Rewards</h2>
                        <p id="ms-mis-reward-msg" class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Claim your daily login bonus once per day.</p>
                    </div>
                    <button type="button" id="ms-mis-claim-btn" class="px-4 py-2 rounded bg-light-primary dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container font-label text-label-sm">Claim Reward</button>
                </div>
                <div id="ms-mis-calendar" class="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5"></div>
            </section>

            <!-- Global Community Challenge -->
            <section class="p-5 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-cosmic-teal/50 flex flex-col gap-2">
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <span class="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">Community Challenge: Collect 25,000 Coins</span>
                    <span id="ms-mis-comm-runs" class="font-mono text-mono-sm text-cosmic-teal">0 Runs</span>
                </div>
                <div class="w-full h-2 rounded-full bg-light-surface-container-highest dark:bg-dark-surface-container-highest overflow-hidden">
                    <div id="ms-mis-comm-fill" class="h-full bg-cosmic-teal rounded-full transition-all" style="width: 0%;"></div>
                </div>
                <span id="ms-mis-comm-count" class="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">0 / 25,000 Coins</span>
            </section>

            <!-- Daily Missions -->
            <section class="flex flex-col gap-4">
                <h2 class="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">Daily Missions</h2>
                <div id="ms-mis-daily-grid" class="grid grid-cols-1 md:grid-cols-2 gap-4"></div>
            </section>

            <!-- Weekly Missions -->
            <section class="flex flex-col gap-4">
                <h2 class="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">Weekly Missions</h2>
                <div id="ms-mis-weekly-grid" class="grid grid-cols-1 md:grid-cols-2 gap-4"></div>
            </section>
        </div>

        <!-- ROUTE 12: 12_armory -->
        <div id="ms-view-armory" class="hidden max-w-6xl mx-auto flex flex-col gap-6">
            <div class="flex flex-wrap items-end justify-between gap-4">
                <div class="flex flex-col gap-1">
                    <span class="font-mono text-mono-sm text-light-primary dark:text-dark-primary uppercase">Customization Hangar</span>
                    <h1 class="font-display text-display-md-mobile md:text-display-md text-light-on-surface dark:text-dark-on-surface">Armory</h1>
                </div>
                <div class="flex items-center gap-3">
                    <div class="px-4 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-solar-amber/50 flex items-center gap-2">
                        <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Coins:</span>
                        <span id="ms-arm-coins" class="font-mono text-mono-lg text-solar-amber tabular-nums">0</span>
                    </div>
                    <div class="px-4 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-cosmic-teal/50 flex items-center gap-2">
                        <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Gems:</span>
                        <span id="ms-arm-gems" class="font-mono text-mono-lg text-cosmic-teal tabular-nums">0</span>
                    </div>
                </div>
            </div>

            <div class="flex flex-wrap items-center gap-2">
                <button type="button" data-arm-tab="skins" class="ms-arm-tab px-4 py-2 rounded bg-light-primary dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container font-label text-label-lg">Character Skins</button>
                <button type="button" data-arm-tab="abilities" class="ms-arm-tab px-4 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-lg">Special Abilities</button>
                <button type="button" data-arm-tab="artifacts" class="ms-arm-tab px-4 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-lg">World Artifacts</button>
            </div>

            <p id="ms-arm-status" class="hidden font-mono text-mono-sm"></p>

            <div id="ms-arm-grid" class="grid grid-cols-1 md:grid-cols-3 gap-5"></div>
        </div>

        <!-- ROUTE 13: 13_achievements -->
        <div id="ms-view-achievements" class="hidden max-w-6xl mx-auto flex flex-col gap-6">
            <div class="flex flex-wrap items-end justify-between gap-4">
                <div class="flex flex-col gap-1">
                    <span id="ms-ach-sub" class="font-mono text-mono-sm text-light-primary dark:text-dark-primary uppercase">0 / 12 Badges Unlocked</span>
                    <h1 class="font-display text-display-md-mobile md:text-display-md text-light-on-surface dark:text-dark-on-surface">Achievements</h1>
                </div>
                <div class="flex items-center gap-2">
                    <button type="button" data-ach-filter="all" class="ms-ach-tab px-3.5 py-1.5 rounded bg-light-primary dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container font-label text-label-sm">All</button>
                    <button type="button" data-ach-filter="unlocked" class="ms-ach-tab px-3.5 py-1.5 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm">Unlocked</button>
                    <button type="button" data-ach-filter="locked" class="ms-ach-tab px-3.5 py-1.5 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm">Locked</button>
                </div>
            </div>

            <div id="ms-ach-grid" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5"></div>
        </div>

        <!-- ROUTE 14: 14_game_history -->
        <div id="ms-view-history" class="hidden max-w-6xl mx-auto flex flex-col gap-6">
            <div class="flex flex-wrap items-end justify-between gap-4">
                <div class="flex flex-col gap-1">
                    <span id="ms-hist-sub" class="font-mono text-mono-sm text-light-primary dark:text-dark-primary uppercase">Session Log</span>
                    <h1 class="font-display text-display-md-mobile md:text-display-md text-light-on-surface dark:text-dark-on-surface">Game History</h1>
                </div>
                <div class="flex items-center gap-2">
                    <select id="ms-hist-world-select" aria-label="Filter history by world" class="px-3 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface dark:text-dark-on-surface">
                        <option value="all">All Worlds</option>
                        ${WORLDS.map((w) => `<option value="${w.id}">${w.name}</option>`).join('')}
                    </select>
                    <button type="button" id="ms-hist-refresh-btn" class="px-3.5 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm hover:border-cosmic-teal">Refresh</button>
                </div>
            </div>

            <div class="flex flex-wrap items-center gap-2">
                <button type="button" data-hist-mode="all" class="ms-hist-tab px-4 py-2 rounded bg-light-primary dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container font-label text-label-sm">All Modes</button>
                <button type="button" data-hist-mode="classic" class="ms-hist-tab px-4 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-sm">Classic Survival</button>
                <button type="button" data-hist-mode="time_attack" class="ms-hist-tab px-4 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-sm">Time Attack</button>
                <button type="button" data-hist-mode="challenge" class="ms-hist-tab px-4 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-sm">Challenge</button>
                <button type="button" data-hist-mode="daily_seed" class="ms-hist-tab px-4 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-sm">Daily Seed</button>
            </div>

            <div class="rounded-lg overflow-x-auto bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant">
                <table class="w-full text-left border-collapse">
                    <thead>
                        <tr class="border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container dark:bg-dark-surface-container">
                            <th class="py-3 px-4 font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">MODE</th>
                            <th class="py-3 px-4 font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">WORLD</th>
                            <th class="py-3 px-4 font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">SCORE</th>
                            <th class="py-3 px-4 font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">DURATION</th>
                            <th class="py-3 px-4 font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">XP / COINS</th>
                            <th class="py-3 px-4 font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-right">DATE</th>
                        </tr>
                    </thead>
                    <tbody id="ms-hist-tbody" class="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
                        <tr><td colspan="6" class="py-8 px-4 text-center text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">Loading history…</td></tr>
                    </tbody>
                </table>
            </div>

            <div class="flex justify-center">
                <button type="button" id="ms-hist-load-more-btn" class="hidden px-5 py-2.5 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm hover:border-cosmic-teal">Load More Runs</button>
            </div>
        </div>
    `;
}

export function bindProgressionViews(rootEl, onProfileMutated) {
    _root = rootEl;
    _onProfileMutated = onProfileMutated;

    _root.querySelector('#ms-st-refresh-btn')?.addEventListener('click', loadStatisticsView);
    _root.querySelector('#ms-mis-claim-btn')?.addEventListener('click', _handleClaimDailyReward);

    _root.querySelectorAll('[data-arm-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
            _armoryTab = btn.dataset.armTab;
            _root.querySelectorAll('.ms-arm-tab').forEach((t) => {
                const active = t.dataset.armTab === _armoryTab;
                t.className = active
                    ? 'ms-arm-tab px-4 py-2 rounded bg-light-primary dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container font-label text-label-lg'
                    : 'ms-arm-tab px-4 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-lg';
            });
            renderArmoryView();
        });
    });

    _root.querySelectorAll('[data-ach-filter]').forEach((btn) => {
        btn.addEventListener('click', () => {
            _achFilter = btn.dataset.achFilter;
            _root.querySelectorAll('.ms-ach-tab').forEach((t) => {
                const active = t.dataset.achFilter === _achFilter;
                t.className = active
                    ? 'ms-ach-tab px-3.5 py-1.5 rounded bg-light-primary dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container font-label text-label-sm'
                    : 'ms-ach-tab px-3.5 py-1.5 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm';
            });
            renderAchievementsView();
        });
    });

    _root.querySelectorAll('[data-hist-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
            _histModeFilter = btn.dataset.histMode;
            _root.querySelectorAll('.ms-hist-tab').forEach((t) => {
                const active = t.dataset.histMode === _histModeFilter;
                t.className = active
                    ? 'ms-hist-tab px-4 py-2 rounded bg-light-primary dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container font-label text-label-sm'
                    : 'ms-hist-tab px-4 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-sm';
            });
            _renderHistoryRows();
        });
    });
    _root.querySelector('#ms-hist-world-select')?.addEventListener('change', (e) => {
        _histWorldFilter = e.target.value;
        _renderHistoryRows();
    });
    _root.querySelector('#ms-hist-refresh-btn')?.addEventListener('click', () => loadHistoryView(true));
    _root.querySelector('#ms-hist-load-more-btn')?.addEventListener('click', () => loadHistoryView(false));
}

export function setProgressionContext({ user, profile, gameStats = [], activeSkinId = 'cyan', activeAbilityId = 'dash' }) {
    _ctx = { user, profile, gameStats, activeSkinId, activeAbilityId };
}

// ── 10_player_statistics ──────────────────────────────────────────────────────
export async function loadStatisticsView() {
    if (!_root || !_ctx.user || !_ctx.profile) return;
    const p = _ctx.profile;
    _setText('#ms-st-sub', `Telemetry & Analytics · ${p.displayName || _ctx.user.displayName || 'Pilot'}`);
    _setText('#ms-st-games', (p.totalGames || 0).toLocaleString());
    _setText('#ms-st-best', (p.bestScore || 0).toLocaleString());
    _setText('#ms-st-coins', (p.totalCoins || 0).toLocaleString());
    _setText('#ms-st-time', _fmtDuration(p.totalSurvivalTime || 0));
    _setText('#ms-st-stage', (p.highestStage || 0) > 0 ? `Stage ${p.highestStage}` : '—');
    _setText('#ms-st-combo', `x${p.bestCombo || 0} · ${(p.totalNearMisses || 0).toLocaleString()}`);
    _setText('#ms-st-bosses', (p.bossesDefeated || 0).toLocaleString());
    _setText('#ms-st-streak', `${p.currentStreak || 0}d / ${p.bestStreak || 0}d`);

    let stats = _ctx.gameStats || [];
    let runs = [];
    try {
        const [sRes, rRes] = await Promise.all([
            fetchGameStats(_ctx.user.uid),
            fetchRecentRuns(_ctx.user.uid, 7)
        ]);
        if (Array.isArray(sRes)) stats = sRes;
        runs = rRes?.runs || [];
    } catch (e) {}

    // Average score
    let totalScoreSum = 0;
    let totalRunCount = 0;
    stats.forEach((st) => {
        totalScoreSum += st.totalScore || 0;
        totalRunCount += st.gamesPlayed || 0;
    });
    if (totalRunCount > 0) {
        _setText('#ms-st-avg', Math.round(totalScoreSum / totalRunCount).toLocaleString());
    } else if (runs.length > 0) {
        const avg = Math.round(runs.reduce((a, r) => a + (r.score || 0), 0) / runs.length);
        _setText('#ms-st-avg', avg.toLocaleString());
    } else {
        _setText('#ms-st-avg', '—');
    }

    // Trend SVG
    const chartWrap = _root.querySelector('#ms-st-chart-wrap');
    const ordered = [...runs].reverse(); // oldest -> newest
    if (chartWrap) {
        if (ordered.length < 2) {
            _setText('#ms-st-trend-label', 'Need 2+ runs');
            chartWrap.innerHTML = `<p class="py-6 text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">Play at least 2 runs to visualize score trends.</p>`;
        } else {
            const scores = ordered.map((r) => r.score || 0);
            const maxS = Math.max(1, ...scores);
            const minS = Math.min(...scores);
            const span = Math.max(1, maxS - minS);
            const pts = scores.map((s, idx) => {
                const x = Math.round(24 + (idx / (scores.length - 1)) * 652);
                const y = Math.round(132 - ((s - minS) / span) * 104);
                return { x, y, s };
            });
            const poly = pts.map((pt) => `${pt.x},${pt.y}`).join(' ');
            const first = scores[0] || 1;
            const last = scores[scores.length - 1] || 0;
            const deltaPct = Math.round(((last - first) / Math.max(1, first)) * 100);
            _setText('#ms-st-trend-label', `${deltaPct >= 0 ? '+' : ''}${deltaPct}% vs 7 runs ago`);
            chartWrap.innerHTML = `<svg class="w-full h-44" viewBox="0 0 700 160" fill="none" aria-label="Score trend line chart">
                <line x1="0" y1="140" x2="700" y2="140" stroke="#263045" stroke-width="1"></line>
                <line x1="0" y1="80" x2="700" y2="80" stroke="#263045" stroke-width="1" stroke-dasharray="4 6"></line>
                <polyline points="${poly}" stroke="#35D6D0" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"></polyline>
                ${pts.map((pt, i) => `<circle cx="${pt.x}" cy="${pt.y}" r="${i === pts.length - 1 ? 6 : 4}" fill="${i === pts.length - 1 ? '#FFBF69' : '#35D6D0'}"><title>${pt.s.toLocaleString()}</title></circle>`).join('')}
            </svg>`;
        }
    }

    // Mode-wise & World-wise bars
    const modeGroups = [
        { label: 'Classic Survival', tags: ['_CLASSIC_'], color: 'bg-cosmic-teal' },
        { label: 'Time Attack', tags: ['_TIME_ATTACK_'], color: 'bg-solar-amber' },
        { label: 'Challenge Mode', tags: ['_CHALLENGE_'], color: 'bg-nebula-violet' },
        { label: 'Daily Seed', tags: ['_DAILY_SEED_'], color: 'bg-cosmic-teal' }
    ];
    const modeBests = modeGroups.map((g) => {
        let best = 0;
        stats.forEach((st) => {
            const gid = String(st.gameId || st.id || '');
            if (g.tags.some((t) => gid.includes(t))) best = Math.max(best, st.bestScore || 0);
        });
        return { ...g, best };
    });
    const maxModeBest = Math.max(1, ...modeBests.map((m) => m.best));
    const modesEl = _root.querySelector('#ms-st-modes-bars');
    if (modesEl) {
        modesEl.innerHTML = modeBests.map((m) => {
            const pct = m.best > 0 ? Math.max(6, Math.round((m.best / maxModeBest) * 100)) : 0;
            return `<div>
                <div class="flex justify-between text-label-sm mb-1"><span>${m.label}</span><span class="font-mono text-solar-amber tabular-nums">${m.best > 0 ? m.best.toLocaleString() : '—'}</span></div>
                <div class="h-2 rounded-full bg-light-surface-container-highest dark:bg-dark-surface-container-highest overflow-hidden"><div class="h-full ${m.color} rounded-full" style="width: ${pct}%;"></div></div>
            </div>`;
        }).join('');
    }

    const worldBests = WORLDS.map((w) => {
        const prefix = `${w.id.toUpperCase()}_`;
        let best = 0;
        stats.forEach((st) => {
            const gid = String(st.gameId || st.id || '');
            if (gid.startsWith(prefix)) best = Math.max(best, st.bestScore || 0);
        });
        return { name: w.name, best };
    });
    const maxWorldBest = Math.max(1, ...worldBests.map((w) => w.best));
    const worldsEl = _root.querySelector('#ms-st-worlds-bars');
    if (worldsEl) {
        worldsEl.innerHTML = worldBests.map((w) => {
            const pct = w.best > 0 ? Math.max(6, Math.round((w.best / maxWorldBest) * 100)) : 0;
            return `<div>
                <div class="flex justify-between text-label-sm mb-1"><span>${w.name}</span><span class="font-mono text-cosmic-teal tabular-nums">${w.best > 0 ? w.best.toLocaleString() : '—'}</span></div>
                <div class="h-2 rounded-full bg-light-surface-container-highest dark:bg-dark-surface-container-highest overflow-hidden"><div class="h-full bg-cosmic-teal rounded-full" style="width: ${pct}%;"></div></div>
            </div>`;
        }).join('');
    }
}

// ── 11_missions ───────────────────────────────────────────────────────────────
export async function loadMissionsView() {
    if (!_root || !_ctx.profile) return;
    const p = _ctx.profile;

    // 7-Day Rewards Calendar
    const now = new Date();
    const today = _fmtLocalDate(now);
    const yest = _fmtLocalDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
    const rewardState = normalizeDailyRewardState(p.dailyRewards, today, yest);

    const claimBtn = _root.querySelector('#ms-mis-claim-btn');
    const rewardMsg = _root.querySelector('#ms-mis-reward-msg');
    if (claimBtn) {
        claimBtn.disabled = rewardState.claimedToday;
        claimBtn.textContent = rewardState.claimedToday ? 'Claimed Today' : `Claim Day ${rewardState.nextDay}`;
        claimBtn.classList.toggle('opacity-50', rewardState.claimedToday);
    }
    if (rewardMsg) {
        rewardMsg.textContent = rewardState.claimedToday
            ? `Day ${rewardState.streakDay} reward claimed! Come back tomorrow.`
            : `Day ${rewardState.nextDay} ready: ${rewardState.reward.label}`;
    }

    const calEl = _root.querySelector('#ms-mis-calendar');
    if (calEl) {
        calEl.innerHTML = DAILY_REWARDS.map((r) => {
            const isClaimed = r.day <= rewardState.streakDay && (rewardState.claimedToday || r.day < rewardState.nextDay);
            const isNext = !rewardState.claimedToday && r.day === rewardState.nextDay;
            const cls = isNext
                ? 'border-2 border-cosmic-teal bg-light-surface-container dark:bg-dark-surface-container'
                : isClaimed
                    ? 'border border-solar-amber/50 bg-light-surface-container dark:bg-dark-surface-container opacity-80'
                    : 'border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-dim';
            return `<div class="p-3 rounded ${cls} flex flex-col gap-1 text-center">
                <span class="font-mono text-mono-sm ${isNext ? 'text-cosmic-teal' : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'}">DAY ${r.day}</span>
                <span class="font-title text-label-lg text-solar-amber">${r.coins}c${r.gems ? ` + ${r.gems}g` : ''}</span>
                <span class="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">${isClaimed ? 'CLAIMED' : isNext ? 'READY' : 'LOCKED'}</span>
            </div>`;
        }).join('');
    }

    // Daily & Weekly Missions
    const dailyItems = Array.isArray(p.dailyMissions?.items) && p.dailyMissions.items.length
        ? p.dailyMissions.items
        : MISSION_DEFS.map((d) => ({ ...d, progress: 0, completed: false }));
    const readyCount = dailyItems.filter((m) => m.completed).length;
    _setText('#ms-mis-sub', `${readyCount} / ${dailyItems.length} Daily Missions Completed`);

    const dailyGrid = _root.querySelector('#ms-mis-daily-grid');
    if (dailyGrid) {
        dailyGrid.innerHTML = dailyItems.map((m) => {
            const target = Math.max(1, m.target || 1);
            const prog = Math.min(target, m.progress || 0);
            const pct = Math.min(100, Math.round((prog / target) * 100));
            return `<article class="p-5 rounded-md ${m.completed ? 'bg-light-surface-container dark:bg-dark-surface-container border-2 border-cosmic-teal' : 'bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant'} flex flex-col justify-between gap-3">
                <div class="flex flex-col gap-1.5">
                    <div class="flex items-center justify-between gap-2">
                        <span class="font-mono text-mono-sm ${m.completed ? 'text-cosmic-teal' : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'} tabular-nums">${m.completed ? 'COMPLETED' : `${prog} / ${target}`}</span>
                        <span class="font-mono text-mono-sm text-solar-amber">+${m.rewardCoins || 0} Coins${m.rewardGems ? ` · +${m.rewardGems} Gems` : ''}</span>
                    </div>
                    <h3 class="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">${m.label || 'Daily Mission'}</h3>
                    <div class="w-full h-2 rounded-full bg-light-surface-container-highest dark:bg-dark-surface-container-highest overflow-hidden"><div class="h-full ${m.completed ? 'bg-cosmic-teal' : 'bg-solar-amber'} rounded-full" style="width: ${pct}%;"></div></div>
                </div>
            </article>`;
        }).join('');
    }

    const weeklyItems = Array.isArray(p.weeklyMissions?.items) && p.weeklyMissions.items.length
        ? p.weeklyMissions.items
        : WEEKLY_MISSION_DEFS.map((d) => ({ ...d, progress: 0, completed: false }));
    const weeklyGrid = _root.querySelector('#ms-mis-weekly-grid');
    if (weeklyGrid) {
        weeklyGrid.innerHTML = weeklyItems.map((m) => {
            const target = Math.max(1, m.target || 1);
            const prog = Math.min(target, m.progress || 0);
            const pct = Math.min(100, Math.round((prog / target) * 100));
            return `<article class="p-5 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border ${m.completed ? 'border-nebula-violet' : 'border-light-outline-variant dark:border-dark-outline-variant'} flex flex-col gap-2">
                <div class="flex items-center justify-between gap-2">
                    <span class="font-mono text-mono-sm text-nebula-violet tabular-nums">${m.completed ? 'COMPLETED' : `${prog} / ${target}`}</span>
                    <span class="font-mono text-mono-sm text-solar-amber">+${m.rewardCoins || 0} Coins · +${m.rewardGems || 0} Gems</span>
                </div>
                <h3 class="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">${m.label || 'Weekly Mission'}</h3>
                <div class="w-full h-2 rounded-full bg-light-surface-container-highest dark:bg-dark-surface-container-highest overflow-hidden"><div class="h-full bg-nebula-violet rounded-full" style="width: ${pct}%;"></div></div>
            </article>`;
        }).join('');
    }

    // Community Challenge
    try {
        const comm = await fetchCommunityGoal();
        const totalCoins = comm?.totalCoins || 0;
        const target = comm?.targetCoins || 25000;
        const pct = Math.min(100, Math.round((totalCoins / Math.max(1, target)) * 100));
        _setText('#ms-mis-comm-runs', `${(comm?.totalRuns || 0).toLocaleString()} Runs`);
        _setText('#ms-mis-comm-count', `${totalCoins.toLocaleString()} / ${target.toLocaleString()} Coins (${pct}%)`);
        const fill = _root.querySelector('#ms-mis-comm-fill');
        if (fill) fill.style.width = `${pct}%`;
    } catch (e) {}
}

async function _handleClaimDailyReward() {
    if (!_ctx.user) return;
    const btn = _root?.querySelector('#ms-mis-claim-btn');
    const msg = _root?.querySelector('#ms-mis-reward-msg');
    if (btn) {
        btn.disabled = true;
        btn.textContent = 'Claiming…';
    }
    try {
        const res = await claimDailyReward(_ctx.user.uid);
        if (msg) msg.textContent = `Claimed Day ${res.day}: +${res.coins} Coins${res.gems ? ` + ${res.gems} Gems` : ''}!`;
        await _onProfileMutated?.();
        await loadMissionsView();
    } catch (err) {
        if (msg) msg.textContent = err?.message || 'Could not claim reward.';
        if (btn) {
            btn.disabled = false;
            btn.textContent = 'Claim Reward';
        }
    }
}

// ── 12_armory ─────────────────────────────────────────────────────────────────
export function renderArmoryView() {
    if (!_root || !_ctx.profile) return;
    const p = _ctx.profile;
    const coins = p.totalCoins || 0;
    const gems = p.totalGems || 0;
    _setText('#ms-arm-coins', coins.toLocaleString());
    _setText('#ms-arm-gems', gems.toLocaleString());

    const grid = _root.querySelector('#ms-arm-grid');
    if (!grid) return;

    if (_armoryTab === 'skins') {
        const unlocked = Array.isArray(p.unlockedSkins) ? p.unlockedSkins : ['cyan'];
        grid.innerHTML = SKINS.map((s) => {
            const isUnlocked = s.cost === 0 || unlocked.includes(s.id);
            const isEquipped = s.id === _ctx.activeSkinId;
            return `<article class="p-6 rounded-lg ${isEquipped ? 'bg-light-surface-container dark:bg-dark-surface-container border-2 border-cosmic-teal' : 'bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant'} flex flex-col justify-between gap-4">
                <div class="h-32 rounded bg-dark-surface-dim flex items-center justify-center">
                    <svg class="w-12 h-16" style="color:${s.glow}" viewBox="0 0 48 64" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" aria-hidden="true"><circle cx="24" cy="12" r="7"></circle><path d="M24 19v18M10 25l14-4 14 4M24 37l-10 17M24 37l10 17"></path></svg>
                </div>
                <div class="flex flex-col gap-1">
                    <div class="flex items-center justify-between gap-2">
                        <h2 class="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">${s.name}</h2>
                        <span class="font-mono text-mono-sm ${isEquipped ? 'text-cosmic-teal' : isUnlocked ? 'text-light-on-surface-variant dark:text-dark-on-surface-variant' : 'text-solar-amber'}">${isEquipped ? 'EQUIPPED' : isUnlocked ? 'UNLOCKED' : `${s.cost} COINS`}</span>
                    </div>
                    <p class="text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">${s.desc}</p>
                </div>
                ${isEquipped
                    ? `<button type="button" disabled class="w-full py-2.5 rounded bg-light-surface-container-high dark:bg-dark-surface-container-high text-cosmic-teal font-label text-label-lg">Equipped</button>`
                    : isUnlocked
                        ? `<button type="button" data-equip-skin="${s.id}" class="w-full py-2.5 rounded bg-light-primary dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container font-label text-label-lg">Equip</button>`
                        : `<button type="button" data-unlock-skin="${s.id}" data-cost="${s.cost}" ${coins < s.cost ? 'disabled' : ''} class="w-full py-2.5 rounded bg-light-surface-container dark:bg-dark-surface-container border border-solar-amber/60 text-solar-amber font-label text-label-lg ${coins < s.cost ? 'opacity-50' : ''}">Unlock · ${s.cost}</button>`}
            </article>`;
        }).join('');

        grid.querySelectorAll('[data-equip-skin]').forEach((btn) => {
            btn.addEventListener('click', () => _handleArmoryAction(() => equipSkin(_ctx.user.uid, btn.dataset.equipSkin), 'Skin equipped!'));
        });
        grid.querySelectorAll('[data-unlock-skin]').forEach((btn) => {
            btn.addEventListener('click', () => _handleArmoryAction(() => unlockAndEquipSkin(_ctx.user.uid, btn.dataset.unlockSkin, Number(btn.dataset.cost)), 'Skin unlocked & equipped!'));
        });
    } else if (_armoryTab === 'abilities') {
        const unlocked = Array.isArray(p.unlockedAbilities) ? p.unlockedAbilities : ['dash'];
        grid.innerHTML = ABILITIES.map((ab) => {
            const isUnlocked = ab.cost === 0 || unlocked.includes(ab.id);
            const isEquipped = ab.id === _ctx.activeAbilityId;
            return `<article class="p-6 rounded-lg ${isEquipped ? 'bg-light-surface-container dark:bg-dark-surface-container border-2 border-cosmic-teal' : 'bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant'} flex flex-col justify-between gap-4">
                <div class="flex flex-col gap-1.5">
                    <div class="flex items-center justify-between gap-2">
                        <h2 class="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">${ab.name}</h2>
                        <span class="font-mono text-mono-sm ${isEquipped ? 'text-cosmic-teal' : isUnlocked ? 'text-light-on-surface-variant dark:text-dark-on-surface-variant' : 'text-solar-amber'}">${isEquipped ? 'EQUIPPED' : isUnlocked ? 'UNLOCKED' : `${ab.cost} COINS`}</span>
                    </div>
                    <p class="text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">${ab.desc}</p>
                </div>
                ${isEquipped
                    ? `<button type="button" disabled class="w-full py-2.5 rounded bg-light-surface-container-high dark:bg-dark-surface-container-high text-cosmic-teal font-label text-label-lg">Equipped</button>`
                    : isUnlocked
                        ? `<button type="button" data-equip-ability="${ab.id}" class="w-full py-2.5 rounded bg-light-primary dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container font-label text-label-lg">Equip</button>`
                        : `<button type="button" data-unlock-ability="${ab.id}" data-cost="${ab.cost}" ${coins < ab.cost ? 'disabled' : ''} class="w-full py-2.5 rounded bg-light-surface-container dark:bg-dark-surface-container border border-solar-amber/60 text-solar-amber font-label text-label-lg ${coins < ab.cost ? 'opacity-50' : ''}">Unlock · ${ab.cost}</button>`}
            </article>`;
        }).join('');

        grid.querySelectorAll('[data-equip-ability]').forEach((btn) => {
            btn.addEventListener('click', () => _handleArmoryAction(() => equipAbility(_ctx.user.uid, btn.dataset.equipAbility), 'Ability equipped!'));
        });
        grid.querySelectorAll('[data-unlock-ability]').forEach((btn) => {
            btn.addEventListener('click', () => _handleArmoryAction(() => unlockAndEquipAbility(_ctx.user.uid, btn.dataset.unlockAbility, Number(btn.dataset.cost)), 'Ability unlocked & equipped!'));
        });
    } else {
        const owned = Array.isArray(p.collectedArtifacts) ? p.collectedArtifacts : [];
        grid.innerHTML = Object.values(WORLD_ARTIFACTS).map((art) => {
            const has = owned.includes(art.id);
            const wName = getWorldById(art.worldId).name;
            return `<article class="p-6 rounded-lg ${has ? 'bg-light-surface-container dark:bg-dark-surface-container border border-cosmic-teal/60' : 'bg-light-surface-container-low dark:bg-dark-surface-container-low border border-dashed border-light-outline-variant dark:border-dark-outline-variant'} flex flex-col gap-2">
                <div class="flex items-center justify-between">
                    <span class="font-title text-title-md" style="color:${art.color}">${art.name}</span>
                    <span class="font-mono text-mono-sm ${has ? 'text-cosmic-teal' : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'}">${has ? 'COLLECTED' : 'UNDISCOVERED'}</span>
                </div>
                <p class="text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">Spawns mid-run in ${wName}. Collect it in-game to add to your permanent collection.</p>
            </article>`;
        }).join('');
    }
}

async function _handleArmoryAction(fn, okMsg) {
    const status = _root?.querySelector('#ms-arm-status');
    if (status) {
        status.className = 'font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant';
        status.textContent = 'Updating Armory…';
    }
    try {
        await fn();
        if (status) {
            status.className = 'font-mono text-mono-sm text-cosmic-teal';
            status.textContent = okMsg;
        }
        await _onProfileMutated?.();
        renderArmoryView();
    } catch (err) {
        if (status) {
            status.className = 'font-mono text-mono-sm text-dark-error';
            status.textContent = err?.message || 'Action failed.';
        }
    }
}

// ── 13_achievements ───────────────────────────────────────────────────────────
export function renderAchievementsView() {
    if (!_root || !_ctx.profile) return;
    const unlockedIds = new Set(Array.isArray(_ctx.profile.achievements) ? _ctx.profile.achievements : []);
    const pct = Math.round((unlockedIds.size / ACHIEVEMENTS.length) * 100);
    _setText('#ms-ach-sub', `${unlockedIds.size} / ${ACHIEVEMENTS.length} Badges Unlocked (${pct}%)`);

    const filtered = ACHIEVEMENTS.filter((a) => {
        const has = unlockedIds.has(a.id);
        if (_achFilter === 'unlocked') return has;
        if (_achFilter === 'locked') return !has;
        return true;
    });

    const grid = _root.querySelector('#ms-ach-grid');
    if (!grid) return;
    if (filtered.length === 0) {
        grid.innerHTML = `<p class="col-span-full py-6 text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">No achievements match this filter yet.</p>`;
        return;
    }

    grid.innerHTML = filtered.map((a) => {
        const has = unlockedIds.has(a.id);
        return `<article class="p-5 rounded-lg ${has ? 'bg-light-surface-container dark:bg-dark-surface-container border border-solar-amber/60' : 'bg-light-surface-container-low dark:bg-dark-surface-container-low border border-dashed border-light-outline-variant dark:border-dark-outline-variant opacity-80'} flex flex-col gap-3">
            <div class="flex items-center justify-between">
                <span class="w-10 h-10 rounded-full ${has ? 'bg-solar-amber/20 border border-solar-amber text-solar-amber' : 'bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant'} flex items-center justify-center">
                    <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"></path><path d="M4 22h16"></path></svg>
                </span>
                <span class="font-mono text-mono-sm ${has ? 'text-solar-amber' : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'}">${has ? 'UNLOCKED' : 'LOCKED'}</span>
            </div>
            <h2 class="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">${a.title}</h2>
            <p class="text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">${a.desc}</p>
            <span class="font-mono text-mono-sm text-cosmic-teal">Reward: +${a.rewardCoins} Coins${a.rewardGems ? ` · +${a.rewardGems} Gems` : ''}</span>
        </article>`;
    }).join('');
}

// ── 14_game_history ───────────────────────────────────────────────────────────
export async function loadHistoryView(reset = true) {
    if (!_root || !_ctx.user) return;
    _setText('#ms-hist-sub', `Session Log · ${_ctx.profile?.displayName || _ctx.user.displayName || 'Pilot'}`);
    const tbody = _root.querySelector('#ms-hist-tbody');
    if (reset) {
        _histRuns = [];
        _histLastDoc = null;
        _histHasMore = false;
        if (tbody) tbody.innerHTML = `<tr><td colspan="6" class="py-8 px-4 text-center text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">Loading history…</td></tr>`;
    }

    try {
        const res = await fetchRecentRuns(_ctx.user.uid, 12, reset ? null : _histLastDoc);
        _histRuns = reset ? (res.runs || []) : [..._histRuns, ...(res.runs || [])];
        _histLastDoc = res.lastDoc;
        _histHasMore = Boolean(res.hasMore);
        _renderHistoryRows();
    } catch (err) {
        if (tbody) tbody.innerHTML = `<tr><td colspan="6" class="py-8 px-4 text-center text-body-md text-dark-error">Unable to load game history.</td></tr>`;
    }
}

function _renderHistoryRows() {
    const tbody = _root?.querySelector('#ms-hist-tbody');
    const loadMoreBtn = _root?.querySelector('#ms-hist-load-more-btn');
    if (!tbody) return;

    const filtered = _histRuns.filter((r) => {
        const mode = r.mode || 'classic';
        const world = r.worldId || 'earth';
        if (_histModeFilter === 'time_attack' && !mode.startsWith('time_attack')) return false;
        if (_histModeFilter !== 'all' && _histModeFilter !== 'time_attack' && mode !== _histModeFilter) return false;
        if (_histWorldFilter !== 'all' && world !== _histWorldFilter) return false;
        return true;
    });

    if (loadMoreBtn) loadMoreBtn.classList.toggle('hidden', !_histHasMore);

    if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="py-8 px-4 text-center text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">No recorded runs match this filter.</td></tr>`;
        return;
    }

    tbody.innerHTML = filtered.map((r) => {
        const modeName = getModeById(r.mode || 'classic').name;
        const worldName = getWorldById(r.worldId || 'earth').name;
        const dur = _fmtClock(r.durationPlayed ?? r.survivalTime ?? 0);
        const dateStr = r.playedAt?.toDate ? r.playedAt.toDate().toLocaleDateString() : 'Recent';
        const xpTxt = r.xpEarned ? `+${r.xpEarned} XP · ` : '';
        return `<tr>
            <td class="py-3 px-4 font-title text-title-md text-light-on-surface dark:text-dark-on-surface">${modeName}</td>
            <td class="py-3 px-4 text-body-md">${worldName}</td>
            <td class="py-3 px-4 font-mono text-mono-md text-solar-amber tabular-nums">${(r.score || 0).toLocaleString()}</td>
            <td class="py-3 px-4 font-mono text-mono-sm tabular-nums">${dur}</td>
            <td class="py-3 px-4 font-mono text-mono-sm text-cosmic-teal tabular-nums">${xpTxt}+${r.coinsCollected || 0}c</td>
            <td class="py-3 px-4 font-mono text-mono-sm text-right text-light-on-surface-variant dark:text-dark-on-surface-variant">${dateStr}</td>
        </tr>`;
    }).join('');
}

function _setText(sel, val) {
    const el = _root?.querySelector(sel);
    if (el) el.textContent = val;
}

function _fmtDuration(sec) {
    const s = Math.max(0, Math.floor(sec));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const rem = s % 60;
    if (h > 0) return `${h}h ${m}m`;
    if (m > 0) return `${m}m ${rem}s`;
    return `${rem}s`;
}

function _fmtClock(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = String(Math.floor(s / 60)).padStart(2, '0');
    const rem = String(s % 60).padStart(2, '0');
    return `${m}:${rem}`;
}

function _fmtLocalDate(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}
