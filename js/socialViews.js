/* -------------------------------------------------------------
   SHOOTING SKY — Stitch Social & Leaderboard Views (07, 08, 09)
   Binds 07_global_leaderboard, 08_friends_leaderboard, and
   09_friend_management directly to existing Firestore helpers in js/db.js.
   ------------------------------------------------------------- */

import {
    fetchLeaderboard,
    fetchTimeAttackLeaderboard,
    fetchDailySeedLeaderboard,
    fetchXpLeaderboard,
    fetchComparableFriendsLeaderboard,
    findPlayerByFriendId,
    sendFriendRequest,
    fetchFriendRequests,
    acceptFriendRequest,
    declineFriendRequest,
    cancelFriendRequest,
    fetchMyFriends,
    removeFriend
} from './db.js';
import { getLevelFromXp } from './progression.js';
import { WORLDS } from './worlds.js';
import { resolveGameConfig } from './gameRegistry.js';
import { getTodaySeedKey } from './seed.js';
import { escapeHtml, safeUrl } from './sanitize.js';
import { generateFriendCode } from './social.js';

let _root = null;
let _navigateTo = null;
let _ctx = { user: null, profile: null };

let _globalMode = 'classic';
let _taTierMode = 'time_attack_120'; // 'time_attack_120' | 'time_attack_60'
let _friendsMode = 'classic';
let _friendsWorld = 'earth';
let _pendingRemoveUid = null;

export function getSocialViewsHTML() {
    return `
        <!-- ROUTE 7: 07_global_leaderboard -->
        <div id="ms-view-leaderboard" class="hidden max-w-5xl mx-auto flex flex-col gap-6">
            <div class="flex flex-wrap items-end justify-between gap-4">
                <div class="flex flex-col gap-1">
                    <span id="ms-glb-subtitle" class="font-mono text-mono-sm text-light-primary dark:text-dark-primary uppercase">Global Top 20 · Separate Mode Rankings</span>
                    <h1 class="font-display text-display-md-mobile md:text-display-md text-light-on-surface dark:text-dark-on-surface">Global Leaderboard</h1>
                </div>
                <div class="flex flex-wrap items-center gap-2">
                    <button type="button" id="ms-glb-refresh-btn" class="px-3.5 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:border-cosmic-teal">Refresh</button>
                    <a href="#friends-leaderboard" data-route="friends-leaderboard" class="px-4 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-primary dark:text-dark-primary hover:border-cosmic-teal">Switch to Friends Leaderboard</a>
                </div>
            </div>

            <!-- Separate Mode Filters -->
            <div class="flex flex-wrap items-center gap-2" role="tablist" aria-label="Leaderboard Mode Filter">
                <button type="button" data-glb-mode="classic" class="ms-glb-tab px-4 py-2 rounded bg-light-primary dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container font-label text-label-lg">Classic</button>
                <button type="button" data-glb-mode="time_attack" class="ms-glb-tab px-4 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-lg">Time Attack</button>
                <button type="button" data-glb-mode="challenge" class="ms-glb-tab px-4 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-lg">Challenge</button>
                <button type="button" data-glb-mode="daily_seed" class="ms-glb-tab px-4 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-lg">Daily Seed</button>
                <button type="button" data-glb-mode="xp" class="ms-glb-tab px-4 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-lg">Levels &amp; XP</button>
            </div>

            <!-- Separate Time Attack Sub-Leaderboard Selector (120s Moderate vs 60s Hard) -->
            <div id="ms-glb-ta-tiers" class="hidden grid grid-cols-1 sm:grid-cols-2 gap-3" role="tablist" aria-label="Time Attack Leaderboard Tier">
                <button type="button" role="tab" data-glb-ta-tier="time_attack_120" class="ms-glb-ta-btn p-4 rounded-lg text-left border-2 border-cosmic-teal bg-cosmic-teal/10 transition-colors flex flex-col gap-1">
                    <div class="flex items-center justify-between gap-2">
                        <span class="font-display text-title-md text-light-on-surface dark:text-dark-on-surface tracking-wide">MODERATE</span>
                        <span class="px-2 py-0.5 rounded-sm bg-cosmic-teal/20 font-mono text-mono-sm text-cosmic-teal">120S</span>
                    </div>
                    <span class="font-mono text-mono-sm text-cosmic-teal uppercase">120-Second Survival</span>
                    <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">View Moderate Rankings →</span>
                </button>
                <button type="button" role="tab" data-glb-ta-tier="time_attack_60" class="ms-glb-ta-btn p-4 rounded-lg text-left border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low hover:border-solar-amber transition-colors flex flex-col gap-1">
                    <div class="flex items-center justify-between gap-2">
                        <span class="font-display text-title-md text-light-on-surface dark:text-dark-on-surface tracking-wide">HARD</span>
                        <span class="px-2 py-0.5 rounded-sm bg-solar-amber/20 font-mono text-mono-sm text-solar-amber">60S</span>
                    </div>
                    <span class="font-mono text-mono-sm text-solar-amber uppercase">60-Second Survival</span>
                    <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">View Hard Rankings →</span>
                </button>
            </div>

            <!-- Highlighted Current Player Position -->
            <div class="p-4 rounded-md bg-light-surface-container dark:bg-dark-surface-container border-2 border-cosmic-teal flex items-center justify-between gap-4">
                <div class="flex items-center gap-4 min-w-0">
                    <span id="ms-glb-your-rank" class="font-mono text-mono-lg text-cosmic-teal tabular-nums shrink-0">—</span>
                    <div class="flex flex-col min-w-0">
                        <span id="ms-glb-your-name" class="font-title text-title-md text-light-on-surface dark:text-dark-on-surface truncate">Pilot (You)</span>
                        <span id="ms-glb-your-mode" class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Classic Survival</span>
                    </div>
                </div>
                <span id="ms-glb-your-score" class="font-mono text-mono-lg text-solar-amber tabular-nums shrink-0">—</span>
            </div>

            <!-- Top 20 Rankings Table -->
            <div class="rounded-lg overflow-hidden bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant">
                <div class="overflow-x-auto">
                    <table class="w-full text-left border-collapse">
                        <thead>
                            <tr class="border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container dark:bg-dark-surface-container">
                                <th class="py-3 px-4 font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">RANK</th>
                                <th class="py-3 px-4 font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">PILOT</th>
                                <th id="ms-glb-col3" class="py-3 px-4 font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hidden sm:table-cell">STAGE</th>
                                <th id="ms-glb-col4" class="py-3 px-4 font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-right">SCORE</th>
                            </tr>
                        </thead>
                        <tbody id="ms-glb-tbody" class="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
                            <tr><td colspan="4" class="py-8 px-4 text-center text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">Loading leaderboard…</td></tr>
                        </tbody>
                    </table>
                </div>
            </div>
        </div>

        <!-- ROUTE 8: 08_friends_leaderboard -->
        <div id="ms-view-friends-leaderboard" class="hidden max-w-5xl mx-auto flex flex-col gap-6">
            <div class="flex flex-wrap items-end justify-between gap-4">
                <div class="flex flex-col gap-1">
                    <span id="ms-flb-subtitle" class="font-mono text-mono-sm text-light-primary dark:text-dark-primary uppercase">Squadron Comparison</span>
                    <h1 class="font-display text-display-md-mobile md:text-display-md text-light-on-surface dark:text-dark-on-surface">Friends Leaderboard</h1>
                </div>
                <div class="flex flex-wrap items-center gap-2">
                    <button type="button" id="ms-flb-refresh-btn" class="px-3.5 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:border-cosmic-teal">Refresh</button>
                    <a href="#leaderboard" data-route="leaderboard" class="px-4 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface dark:text-dark-on-surface">Global Top 20</a>
                    <a href="#friends" data-route="friends" class="px-4 py-2 rounded bg-light-primary dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container font-label text-label-sm">Manage Friends</a>
                </div>
            </div>

            <!-- Mode & World Filters -->
            <div class="flex flex-wrap items-center gap-3">
                <select id="ms-flb-mode-select" aria-label="Filter by mode" class="px-3 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface dark:text-dark-on-surface">
                    <option value="classic">Classic Survival</option>
                    <option value="time_attack_120">Time Attack (120s Moderate)</option>
                    <option value="time_attack_60">Time Attack (60s Hard)</option>
                    <option value="challenge">Challenge Mode</option>
                    <option value="daily_seed">Daily Seed</option>
                </select>
                <select id="ms-flb-world-select" aria-label="Filter by world" class="px-3 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface dark:text-dark-on-surface">
                    ${WORLDS.map((w) => `<option value="${w.id}">${w.name}</option>`).join('')}
                </select>
            </div>

            <div id="ms-flb-list" class="flex flex-col gap-3">
                <p class="py-6 text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">Loading squadron rankings…</p>
            </div>
        </div>

        <!-- ROUTE 9: 09_friend_management -->
        <div id="ms-view-friends" class="hidden max-w-5xl mx-auto flex flex-col gap-6">
            <div class="flex flex-wrap items-end justify-between gap-4">
                <div class="flex flex-col gap-1">
                    <span class="font-mono text-mono-sm text-cosmic-teal uppercase">Firebase Realtime · Connected</span>
                    <h1 class="font-display text-display-md-mobile md:text-display-md text-light-on-surface dark:text-dark-on-surface">Friend Management</h1>
                </div>
                <div class="flex flex-wrap items-center gap-2">
                    <button type="button" id="ms-fr-refresh-btn" class="px-3.5 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:border-cosmic-teal">Refresh</button>
                    <a href="#friends-leaderboard" data-route="friends-leaderboard" class="px-4 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-primary dark:text-dark-primary">Friends Leaderboard</a>
                </div>
            </div>

            <!-- My Friend ID & Add Friend -->
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                <section class="p-5 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between gap-4">
                    <div class="flex flex-col gap-1 min-w-0">
                        <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">My Friend ID</span>
                        <span id="ms-fr-my-id" class="font-mono text-mono-lg text-cosmic-teal truncate">SS-XXXXXX</span>
                    </div>
                    <button type="button" id="ms-fr-copy-id-btn" class="px-4 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-cosmic-teal/60 font-label text-label-sm text-cosmic-teal shrink-0">Copy Friend ID</button>
                </section>

                <section class="p-5 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-2">
                    <label for="ms-fr-add-input" class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Add Friend using Friend ID</label>
                    <div class="flex items-center gap-2">
                        <input id="ms-fr-add-input" type="text" maxlength="16" placeholder="e.g. SS-XXXXXX" class="flex-1 min-w-0 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2 font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface focus:border-cosmic-teal focus:outline-none focus-visible:ring-2 focus-visible:ring-cosmic-teal">
                        <button type="button" id="ms-fr-send-btn" class="px-4 py-2 rounded bg-light-primary dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container font-label text-label-sm shrink-0">Send Request</button>
                    </div>
                    <p id="ms-fr-add-status" class="hidden font-mono text-mono-sm"></p>
                </section>
            </div>

            <!-- Incoming & Sent Requests -->
            <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
                <section class="p-5 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-3">
                    <h2 id="ms-fr-recv-heading" class="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">Incoming Requests (0)</h2>
                    <div id="ms-fr-recv-list" class="flex flex-col gap-2.5">
                        <p class="text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">No incoming requests.</p>
                    </div>
                </section>

                <section class="p-5 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-3">
                    <h2 id="ms-fr-sent-heading" class="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">Sent Requests (0)</h2>
                    <div id="ms-fr-sent-list" class="flex flex-col gap-2.5">
                        <p class="text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">No pending sent requests.</p>
                    </div>
                </section>
            </div>

            <!-- Friends List -->
            <section class="p-6 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-4">
                <h2 id="ms-fr-list-heading" class="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">Friends List (0)</h2>
                <div id="ms-fr-list" class="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
                    <p class="py-4 text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">No friends added yet.</p>
                </div>
            </section>
        </div>
    `;
}

export function bindSocialViews(rootEl, navigateFn) {
    _root = rootEl;
    _navigateTo = navigateFn;

    // 07 Global Leaderboard tabs & refresh
    _root.querySelectorAll('[data-glb-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
            _globalMode = btn.dataset.glbMode;
            _syncGlbTabs();
            loadGlobalLeaderboard();
        });
    });
    _root.querySelectorAll('[data-glb-ta-tier]').forEach((btn) => {
        btn.addEventListener('click', () => {
            _taTierMode = btn.dataset.glbTaTier === 'time_attack_60' ? 'time_attack_60' : 'time_attack_120';
            _syncGlbTabs();
            loadGlobalLeaderboard();
        });
    });
    _root.querySelector('#ms-glb-refresh-btn')?.addEventListener('click', loadGlobalLeaderboard);

    // 08 Friends Leaderboard filters & refresh
    _root.querySelector('#ms-flb-mode-select')?.addEventListener('change', (e) => {
        _friendsMode = e.target.value;
        loadFriendsLeaderboard();
    });
    _root.querySelector('#ms-flb-world-select')?.addEventListener('change', (e) => {
        _friendsWorld = e.target.value;
        loadFriendsLeaderboard();
    });
    _root.querySelector('#ms-flb-refresh-btn')?.addEventListener('click', loadFriendsLeaderboard);

    // 09 Friend Management actions
    _root.querySelector('#ms-fr-refresh-btn')?.addEventListener('click', loadFriendManagement);
    _root.querySelector('#ms-fr-copy-id-btn')?.addEventListener('click', async () => {
        const code = _root.querySelector('#ms-fr-my-id')?.textContent?.trim() || '';
        const btn = _root.querySelector('#ms-fr-copy-id-btn');
        if (!code) return;
        try {
            await navigator.clipboard?.writeText(code);
            if (btn) {
                btn.textContent = 'Copied!';
                setTimeout(() => { btn.textContent = 'Copy Friend ID'; }, 1500);
            }
        } catch (e) {}
    });

    _root.querySelector('#ms-fr-send-btn')?.addEventListener('click', _handleSendFriendRequest);
    _root.querySelector('#ms-fr-add-input')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            _handleSendFriendRequest();
        }
    });
}

export function setSocialContext(user, profile) {
    _ctx = { user, profile };
    if (_root && profile) {
        const code = profile.friendId || (user ? generateFriendCode(user.uid, profile.displayName || user.displayName) : 'SS-XXXXXX');
        const idEl = _root.querySelector('#ms-fr-my-id');
        if (idEl) idEl.textContent = code;
    }
}

export function selectGlobalLeaderboardMode(modeKey = 'classic', taTier = null) {
    _globalMode = modeKey;
    if (taTier === 'time_attack_60' || taTier === 'time_attack_120') {
        _taTierMode = taTier;
    }
    _syncGlbTabs();
}

function _syncGlbTabs() {
    _root?.querySelectorAll('[data-glb-mode]').forEach((btn) => {
        const active = btn.dataset.glbMode === _globalMode;
        btn.className = active
            ? 'ms-glb-tab px-4 py-2 rounded bg-light-primary dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container font-label text-label-lg'
            : 'ms-glb-tab px-4 py-2 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-lg';
    });
    const taWrap = _root?.querySelector('#ms-glb-ta-tiers');
    if (taWrap) {
        taWrap.classList.toggle('hidden', _globalMode !== 'time_attack');
    }
    _root?.querySelectorAll('[data-glb-ta-tier]').forEach((btn) => {
        const tier = btn.dataset.glbTaTier;
        const active = tier === _taTierMode;
        const isHard = tier === 'time_attack_60';
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
        btn.className = active
            ? (isHard
                ? 'ms-glb-ta-btn p-4 rounded-lg text-left border-2 border-solar-amber bg-solar-amber/10 transition-colors flex flex-col gap-1'
                : 'ms-glb-ta-btn p-4 rounded-lg text-left border-2 border-cosmic-teal bg-cosmic-teal/10 transition-colors flex flex-col gap-1')
            : (isHard
                ? 'ms-glb-ta-btn p-4 rounded-lg text-left border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low hover:border-solar-amber transition-colors flex flex-col gap-1'
                : 'ms-glb-ta-btn p-4 rounded-lg text-left border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low hover:border-cosmic-teal transition-colors flex flex-col gap-1');
    });
}

export async function loadGlobalLeaderboard() {
    if (!_root) return;
    const tbody = _root.querySelector('#ms-glb-tbody');
    const subtitle = _root.querySelector('#ms-glb-subtitle');
    const yourRank = _root.querySelector('#ms-glb-your-rank');
    const yourName = _root.querySelector('#ms-glb-your-name');
    const yourMode = _root.querySelector('#ms-glb-your-mode');
    const yourScore = _root.querySelector('#ms-glb-your-score');
    if (!tbody) return;

    const modeLabels = {
        classic: 'Classic Survival',
        time_attack: _taTierMode === 'time_attack_60'
            ? 'Time Attack · Hard (60s)'
            : 'Time Attack · Moderate (120s)',
        challenge: 'Challenge Mode',
        daily_seed: `Daily Seed (${getTodaySeedKey()})`,
        xp: 'Pilot Levels & Total XP'
    };
    const col3 = _root.querySelector('#ms-glb-col3');
    const col4 = _root.querySelector('#ms-glb-col4');
    if (col3) {
        col3.textContent = _globalMode === 'xp'
            ? 'LEVEL & TITLE'
            : (_globalMode === 'time_attack' ? 'COINS / STATUS' : 'STAGE');
    }
    if (col4) {
        col4.textContent = _globalMode === 'xp'
            ? 'TOTAL XP'
            : (_globalMode === 'challenge' ? 'COINS COLLECTED' : (_globalMode === 'time_attack' ? 'BEST SCORE' : 'SCORE'));
    }

    if (subtitle) {
        subtitle.textContent = _globalMode === 'daily_seed'
            ? `Daily Seed Rankings · ${getTodaySeedKey()}`
            : _globalMode === 'xp'
                ? 'Global Top 20 · Pilot Level & XP Rankings'
                : _globalMode === 'challenge'
                    ? 'Global Top 20 · Ranked by Coins Collected (Tie-breaker: Stage)'
                    : _globalMode === 'time_attack'
                        ? (_taTierMode === 'time_attack_60'
                            ? 'Hard Leaderboard · 60-Second Survival Only'
                            : 'Moderate Leaderboard · 120-Second Survival Only')
                        : 'Global Top 20 · Separate Mode Rankings';
    }
    if (yourName) yourName.textContent = `${_ctx.profile?.displayName || _ctx.user?.displayName || 'Pilot'} (You)`;
    if (yourMode) yourMode.textContent = modeLabels[_globalMode] || 'Classic Survival';
    if (yourRank) yourRank.textContent = '—';
    if (yourScore) yourScore.textContent = '—';

    tbody.innerHTML = `<tr><td colspan="4" class="py-8 px-4 text-center text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">Loading rankings…</td></tr>`;

    try {
        const rows = _globalMode === 'daily_seed'
            ? await fetchDailySeedLeaderboard(getTodaySeedKey(), 20)
            : _globalMode === 'xp'
                ? await fetchXpLeaderboard(20)
                : _globalMode === 'time_attack'
                    ? await fetchTimeAttackLeaderboard(_taTierMode, 20)
                    : await fetchLeaderboard(20, _globalMode);

        if (!rows || rows.length === 0) {
            const emptyHint = _globalMode === 'time_attack'
                ? `No completed runs in ${modeLabels[_globalMode]} yet. Launch a ${_taTierMode === 'time_attack_60' ? '60s Hard' : '120s Moderate'} mission to claim #1!`
                : _globalMode === 'challenge'
                    ? 'Coin-based Challenge rankings are live! Complete a Challenge run to record your coin total and claim #1.'
                    : `No entries recorded in ${modeLabels[_globalMode]} yet.`;
            tbody.innerHTML = `<tr><td colspan="4" class="py-8 px-4 text-center text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">${emptyHint}</td></tr>`;
            return;
        }

        const myUid = _ctx.user?.uid;
        let myIdx = -1;
        tbody.innerHTML = rows.map((r, i) => {
            const rankNum = i + 1;
            const isSelf = Boolean(myUid && (r.uid === myUid || r.id === myUid));
            if (isSelf) myIdx = i;
            const rankLabel = rankNum === 1 ? '#01 · GOLD' : rankNum === 2 ? '#02 · SILVER' : rankNum === 3 ? '#03 · BRONZE' : `#${String(rankNum).padStart(2, '0')}`;
            const rankColor = rankNum === 1 ? 'text-solar-amber' : rankNum === 2 ? 'text-light-on-surface dark:text-dark-on-surface' : rankNum === 3 ? 'text-light-primary dark:text-dark-primary' : 'text-light-on-surface-variant dark:text-dark-on-surface-variant';
            const rowBg = isSelf ? 'bg-cosmic-teal/10' : '';
            const pilotName = _esc(r.displayName || 'Space Traveller') + (isSelf ? ' (You)' : '');

            if (_globalMode === 'xp') {
                const totalXp = r.totalXP || 0;
                const lvlInfo = getLevelFromXp(totalXp);
                const levelBadge = `<span class="px-2 py-0.5 rounded-sm bg-solar-amber/15 border border-solar-amber/40 font-mono text-mono-sm text-solar-amber">LVL ${lvlInfo.level}</span> <span class="text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">${_esc(lvlInfo.title)}</span>`;
                return `<tr class="${rowBg}">
                    <td class="py-3 px-4 font-mono text-mono-md ${rankColor} tabular-nums">${rankLabel}</td>
                    <td class="py-3 px-4 font-title text-title-md ${isSelf ? 'text-cosmic-teal' : 'text-light-on-surface dark:text-dark-on-surface'}">${pilotName}</td>
                    <td class="py-3 px-4 hidden sm:table-cell">${levelBadge}</td>
                    <td class="py-3 px-4 font-mono text-mono-md ${rankNum === 1 || isSelf ? 'text-solar-amber' : 'text-light-on-surface dark:text-dark-on-surface'} text-right tabular-nums">${totalXp.toLocaleString()} XP</td>
                </tr>`;
            }

            if (_globalMode === 'time_attack') {
                const coinsTxt = `${(r.coinsCollected || 0).toLocaleString()} coins`;
                const completed = r.completionStatus === 'completed';
                const statusBadge = completed
                    ? `<span class="px-1.5 py-0.5 rounded-sm bg-cosmic-teal/20 font-mono text-mono-sm text-cosmic-teal">SURVIVED</span>`
                    : `<span class="px-1.5 py-0.5 rounded-sm bg-light-surface-container-high dark:bg-dark-surface-container-high font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">FAILED</span>`;
                const initial = _esc((r.displayName || 'P').charAt(0).toUpperCase());
                const avatarHtml = r.photoURL
                    ? `<img src="${_safeUrl(r.photoURL)}" alt="" class="w-7 h-7 rounded-full object-cover shrink-0 border border-light-outline-variant dark:border-dark-outline-variant" onerror="this.style.display='none'">`
                    : `<span class="w-7 h-7 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface flex items-center justify-center shrink-0">${initial}</span>`;
                const accentScore = _taTierMode === 'time_attack_60' ? 'text-solar-amber' : 'text-cosmic-teal';
                return `<tr class="${rowBg}">
                    <td class="py-3 px-4 font-mono text-mono-md ${rankColor} tabular-nums">${rankLabel}</td>
                    <td class="py-3 px-4">
                        <div class="flex items-center gap-2.5 min-w-0">
                            ${avatarHtml}
                            <span class="font-title text-title-md ${isSelf ? 'text-cosmic-teal' : 'text-light-on-surface dark:text-dark-on-surface'} truncate">${pilotName}</span>
                        </div>
                    </td>
                    <td class="py-3 px-4 text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant hidden sm:table-cell">
                        <div class="flex items-center gap-2">${statusBadge}<span class="font-mono text-mono-sm tabular-nums">${coinsTxt}</span></div>
                    </td>
                    <td class="py-3 px-4 font-mono text-mono-md ${rankNum === 1 || isSelf ? accentScore : 'text-light-on-surface dark:text-dark-on-surface'} text-right tabular-nums font-semibold">${(r.bestScore || 0).toLocaleString()}</td>
                </tr>`;
            }

            if (_globalMode === 'challenge') {
                const isCoinRanked = r.rankingMetric === 'coins' && typeof r.bestCoins === 'number';
                const valText = isCoinRanked
                    ? `${(r.bestCoins || 0).toLocaleString()} coins`
                    : `Legacy (${(r.bestScore || 0).toLocaleString()} pts)`;
                const stageTxt = r.highestStage ? `Stage ${r.highestStage}` : '—';
                return `<tr class="${rowBg}">
                    <td class="py-3 px-4 font-mono text-mono-md ${rankColor} tabular-nums">${rankLabel}</td>
                    <td class="py-3 px-4 font-title text-title-md ${isSelf ? 'text-cosmic-teal' : 'text-light-on-surface dark:text-dark-on-surface'}">${pilotName}</td>
                    <td class="py-3 px-4 text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant hidden sm:table-cell">${stageTxt}</td>
                    <td class="py-3 px-4 font-mono text-mono-md ${isCoinRanked && (rankNum === 1 || isSelf) ? 'text-solar-amber' : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'} text-right tabular-nums">${valText}</td>
                </tr>`;
            }

            const stageTxt = r.highestStage ? `Stage ${r.highestStage}` : '—';
            return `<tr class="${rowBg}">
                <td class="py-3 px-4 font-mono text-mono-md ${rankColor} tabular-nums">${rankLabel}</td>
                <td class="py-3 px-4 font-title text-title-md ${isSelf ? 'text-cosmic-teal' : 'text-light-on-surface dark:text-dark-on-surface'}">${pilotName}</td>
                <td class="py-3 px-4 text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant hidden sm:table-cell">${stageTxt}</td>
                <td class="py-3 px-4 font-mono text-mono-md ${rankNum === 1 || isSelf ? 'text-solar-amber' : 'text-light-on-surface dark:text-dark-on-surface'} text-right tabular-nums">${(r.bestScore || 0).toLocaleString()}</td>
            </tr>`;
        }).join('');

        if (myIdx >= 0) {
            if (yourRank) yourRank.textContent = `#${myIdx + 1}`;
            if (_globalMode === 'xp') {
                const myXp = rows[myIdx].totalXP || 0;
                const myLvl = getLevelFromXp(myXp);
                if (yourMode) yourMode.textContent = `LVL ${myLvl.level} · ${myLvl.title}`;
                if (yourScore) yourScore.textContent = `${myXp.toLocaleString()} XP`;
            } else if (_globalMode === 'time_attack') {
                const mine = rows[myIdx];
                if (yourMode) yourMode.textContent = `${modeLabels[_globalMode]} · ${(mine.coinsCollected || 0).toLocaleString()} coins · ${mine.completionStatus === 'completed' ? 'Survived' : 'Attempted'}`;
                if (yourScore) yourScore.textContent = (mine.bestScore || 0).toLocaleString();
            } else if (_globalMode === 'challenge') {
                const mine = rows[myIdx];
                const isCoinRanked = mine.rankingMetric === 'coins' && typeof mine.bestCoins === 'number';
                if (yourScore) yourScore.textContent = isCoinRanked
                    ? `${(mine.bestCoins || 0).toLocaleString()} coins`
                    : `Legacy (${(mine.bestScore || 0).toLocaleString()} pts)`;
            } else {
                if (yourScore) yourScore.textContent = (rows[myIdx].bestScore || 0).toLocaleString();
            }
        } else {
            if (yourRank) yourRank.textContent = _globalMode === 'time_attack' ? 'Unranked' : 'Top 20+';
            if (_globalMode === 'xp') {
                const myXp = _ctx.profile?.xp || 0;
                const myLvl = getLevelFromXp(myXp);
                if (yourMode) yourMode.textContent = `LVL ${myLvl.level} · ${myLvl.title}`;
                if (yourScore) yourScore.textContent = `${myXp.toLocaleString()} XP`;
            } else if (_globalMode === 'time_attack') {
                const tierLabel = _taTierMode === 'time_attack_60' ? 'Hard (60s)' : 'Moderate (120s)';
                if (yourMode) yourMode.textContent = `Complete a ${tierLabel} run to appear on this leaderboard!`;
            } else if (yourScore && _globalMode === 'classic' && (_ctx.profile?.bestScore || 0) > 0) {
                yourScore.textContent = _ctx.profile.bestScore.toLocaleString();
            }
        }
    } catch (err) {
        tbody.innerHTML = `<tr><td colspan="4" class="py-8 px-4 text-center text-body-md text-dark-error">Unable to load leaderboard. Please try refreshing.</td></tr>`;
    }
}

export async function loadFriendsLeaderboard() {
    if (!_root || !_ctx.user) return;
    const list = _root.querySelector('#ms-flb-list');
    const sub = _root.querySelector('#ms-flb-subtitle');
    if (!list) return;

    const cfg = resolveGameConfig(_friendsWorld, _friendsMode);
    if (sub) sub.textContent = `Squadron Comparison · ${cfg.worldName} (${cfg.modeId})`;
    list.innerHTML = `<p class="py-6 text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">Loading friends scores…</p>`;

    try {
        const rows = await fetchComparableFriendsLeaderboard(_ctx.user.uid, cfg.gameId);
        if (!rows || rows.length === 0) {
            list.innerHTML = `<div class="p-6 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-dashed border-light-outline-variant dark:border-dark-outline-variant flex flex-col items-center text-center gap-3">
                <h2 class="font-title text-title-md text-light-on-surface dark:text-dark-on-surface">No Comparable Squadron Scores Yet</h2>
                <p class="text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">Add friends by Friend ID and play a run in ${cfg.worldName} to compare scores.</p>
                <button type="button" id="ms-flb-empty-cta" class="px-4 py-2 rounded bg-light-primary dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container font-label text-label-sm">Manage Friends</button>
            </div>`;
            list.querySelector('#ms-flb-empty-cta')?.addEventListener('click', () => _navigateTo?.('friends'));
            return;
        }

        const selfRow = rows.find((r) => r.isSelf);
        const selfScore = selfRow ? selfRow.score : 0;

        list.innerHTML = rows.map((r, i) => {
            const rank = i + 1;
            const avatar = r.photoURL || 'assets/stitch/friends-leaderboard/image_1.png';
            const delta = r.score - selfScore;
            const deltaText = r.isSelf
                ? 'Your Personal Best'
                : delta > 0
                    ? `+${delta.toLocaleString()} ahead of you`
                    : delta < 0
                        ? `You lead by +${Math.abs(delta).toLocaleString()}`
                        : 'Tied with you';
            const borderCls = r.isSelf
                ? 'bg-light-surface-container dark:bg-dark-surface-container border-2 border-cosmic-teal'
                : rank === 1
                    ? 'bg-light-surface-container dark:bg-dark-surface-container border border-solar-amber/60'
                    : 'bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant';

            return `<article class="p-4 rounded-md ${borderCls} flex items-center justify-between gap-4">
                <div class="flex items-center gap-4 min-w-0">
                    <span class="font-mono text-mono-lg ${rank === 1 ? 'text-solar-amber' : r.isSelf ? 'text-cosmic-teal' : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'} tabular-nums shrink-0">#${rank}</span>
                    <img src="${_safeUrl(avatar, 'assets/stitch/friends-leaderboard/image_1.png')}" alt="${_esc(r.displayName)}" onerror="this.src='assets/stitch/friends-leaderboard/image_1.png'" class="w-10 h-10 rounded-full object-cover border ${r.isSelf ? 'border-cosmic-teal' : 'border-light-outline-variant dark:border-dark-outline-variant'} shrink-0">
                    <div class="flex flex-col min-w-0">
                        <span class="font-title text-title-md ${r.isSelf ? 'text-cosmic-teal' : 'text-light-on-surface dark:text-dark-on-surface'} truncate">${_esc(r.displayName)}${r.isSelf ? ' (You)' : ''}</span>
                        <span class="text-label-sm ${!r.isSelf && delta < 0 ? 'text-cosmic-teal' : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'}">${deltaText} · Rating ${r.performanceRating || 'C'}</span>
                    </div>
                </div>
                <span class="font-mono text-mono-lg ${rank === 1 ? 'text-solar-amber' : 'text-light-on-surface dark:text-dark-on-surface'} tabular-nums shrink-0">${(r.score || 0).toLocaleString()}</span>
            </article>`;
        }).join('');
    } catch (err) {
        list.innerHTML = `<p class="py-6 text-body-md text-dark-error">Unable to load friends leaderboard. Please try refreshing.</p>`;
    }
}

export async function loadFriendManagement() {
    if (!_root || !_ctx.user) return;
    const recvList = _root.querySelector('#ms-fr-recv-list');
    const sentList = _root.querySelector('#ms-fr-sent-list');
    const frList = _root.querySelector('#ms-fr-list');
    const recvHead = _root.querySelector('#ms-fr-recv-heading');
    const sentHead = _root.querySelector('#ms-fr-sent-heading');
    const frHead = _root.querySelector('#ms-fr-list-heading');

    try {
        const [{ received, sent }, friends] = await Promise.all([
            fetchFriendRequests(_ctx.user.uid),
            fetchMyFriends(_ctx.user.uid)
        ]);

        const pendingSent = (sent || []).filter((r) => r.status === 'pending');

        // Sidebar incoming requests badge
        const badge = _root.querySelector('#ms-friends-badge');
        if (badge) {
            badge.textContent = String(received.length);
            badge.classList.toggle('hidden', received.length === 0);
        }

        if (recvHead) recvHead.textContent = `Incoming Requests (${received.length})`;
        if (recvList) {
            recvList.innerHTML = received.length > 0
                ? received.map((req) => `<div class="p-3.5 rounded bg-light-surface-container dark:bg-dark-surface-container flex items-center justify-between gap-3">
                    <div class="flex flex-col min-w-0">
                        <span class="font-title text-title-md text-light-on-surface dark:text-dark-on-surface truncate">${_esc(req.senderName || 'Space Traveller')}</span>
                        <span class="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">${_esc(req.senderFriendId || '')}</span>
                    </div>
                    <div class="flex items-center gap-2 shrink-0">
                        <button type="button" data-accept-req="${_esc(req.requestId)}" class="px-3 py-1.5 rounded bg-light-primary dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container font-label text-label-sm">Accept</button>
                        <button type="button" data-decline-req="${_esc(req.requestId)}" class="px-3 py-1.5 rounded bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-sm">Reject</button>
                    </div>
                </div>`).join('')
                : `<p class="text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">No incoming requests.</p>`;

            recvList.querySelectorAll('[data-accept-req]').forEach((btn) => {
                btn.addEventListener('click', async () => {
                    const req = received.find((r) => r.requestId === btn.dataset.acceptReq);
                    if (!req) return;
                    btn.disabled = true;
                    btn.textContent = '…';
                    await acceptFriendRequest(req);
                    await loadFriendManagement();
                });
            });
            recvList.querySelectorAll('[data-decline-req]').forEach((btn) => {
                btn.addEventListener('click', async () => {
                    btn.disabled = true;
                    await declineFriendRequest(btn.dataset.declineReq);
                    await loadFriendManagement();
                });
            });
        }

        if (sentHead) sentHead.textContent = `Sent Requests (${pendingSent.length})`;
        if (sentList) {
            sentList.innerHTML = pendingSent.length > 0
                ? pendingSent.map((req) => `<div class="p-3.5 rounded bg-light-surface-container dark:bg-dark-surface-container flex items-center justify-between gap-3">
                    <div class="flex flex-col min-w-0">
                        <span class="font-title text-title-md text-light-on-surface dark:text-dark-on-surface truncate">${_esc(req.receiverName || 'Space Traveller')}</span>
                        <span class="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">${_esc(req.receiverFriendId || '')}</span>
                    </div>
                    <div class="flex items-center gap-2 shrink-0">
                        <span class="px-2.5 py-1 rounded-sm bg-solar-amber/20 font-mono text-mono-sm text-solar-amber">PENDING</span>
                        <button type="button" data-cancel-req="${_esc(req.requestId)}" class="px-2.5 py-1 rounded bg-light-surface-container-high dark:bg-dark-surface-container-high font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">Cancel</button>
                    </div>
                </div>`).join('')
                : `<p class="text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">No pending sent requests.</p>`;

            sentList.querySelectorAll('[data-cancel-req]').forEach((btn) => {
                btn.addEventListener('click', async () => {
                    btn.disabled = true;
                    await cancelFriendRequest(btn.dataset.cancelReq);
                    await loadFriendManagement();
                });
            });
        }

        if (frHead) frHead.textContent = `Friends List (${friends.length})`;
        if (frList) {
            frList.innerHTML = friends.length > 0
                ? friends.map((f) => {
                    const avatar = f.photoURL || 'assets/stitch/friends/image_1.png';
                    const confirming = _pendingRemoveUid === f.uid;
                    return `<div class="py-3 flex flex-wrap items-center justify-between gap-3">
                        <div class="flex items-center gap-3 min-w-0">
                            <img src="${_safeUrl(avatar, 'assets/stitch/friends/image_1.png')}" alt="${_esc(f.displayName || 'Pilot')}" onerror="this.src='assets/stitch/friends/image_1.png'" class="w-10 h-10 rounded-full object-cover border border-cosmic-teal shrink-0">
                            <div class="flex flex-col min-w-0">
                                <span class="font-title text-title-md text-light-on-surface dark:text-dark-on-surface truncate">${_esc(f.displayName || 'Space Traveller')}</span>
                                <span class="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">${_esc(f.friendId || '')} · Best ${(f.bestScore || 0).toLocaleString()}</span>
                            </div>
                        </div>
                        <div class="flex items-center gap-2 shrink-0">
                            <button type="button" data-compare-friend class="px-3 py-1.5 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-primary dark:text-dark-primary">Compare Scores</button>
                            ${confirming
                                ? `<button type="button" data-confirm-remove="${_esc(f.uid)}" class="px-3 py-1.5 rounded bg-dark-error/20 border border-dark-error/60 font-label text-label-sm text-dark-error">Confirm Remove</button>
                                   <button type="button" data-cancel-remove class="px-3 py-1.5 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm">Cancel</button>`
                                : `<button type="button" data-ask-remove="${_esc(f.uid)}" class="px-3 py-1.5 rounded bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-dark-error">Remove</button>`}
                        </div>
                    </div>`;
                }).join('')
                : `<p class="py-4 text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">No friends added yet. Share your Friend ID or send a request above.</p>`;

            frList.querySelectorAll('[data-compare-friend]').forEach((btn) => {
                btn.addEventListener('click', () => _navigateTo?.('friends-leaderboard'));
            });
            frList.querySelectorAll('[data-ask-remove]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    _pendingRemoveUid = btn.dataset.askRemove;
                    loadFriendManagement();
                });
            });
            frList.querySelectorAll('[data-cancel-remove]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    _pendingRemoveUid = null;
                    loadFriendManagement();
                });
            });
            frList.querySelectorAll('[data-confirm-remove]').forEach((btn) => {
                btn.addEventListener('click', async () => {
                    btn.disabled = true;
                    await removeFriend(_ctx.user.uid, btn.dataset.confirmRemove);
                    _pendingRemoveUid = null;
                    await loadFriendManagement();
                });
            });
        }
    } catch (err) {
        if (frList) frList.innerHTML = `<p class="py-4 text-body-md text-dark-error">Unable to load friends data. Please try refreshing.</p>`;
    }
}

async function _handleSendFriendRequest() {
    if (!_root || !_ctx.user) return;
    const input = _root.querySelector('#ms-fr-add-input');
    const btn = _root.querySelector('#ms-fr-send-btn');
    const status = _root.querySelector('#ms-fr-add-status');
    if (!input || !btn || !status) return;

    const code = input.value.trim();
    if (!code) {
        status.className = 'font-mono text-mono-sm text-dark-error';
        status.textContent = 'Enter a Friend ID (e.g. SS-XXXXXX).';
        return;
    }

    btn.disabled = true;
    btn.textContent = 'Searching…';
    status.className = 'font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant';
    status.textContent = 'Looking up pilot…';

    try {
        const target = await findPlayerByFriendId(code);
        if (!target) {
            status.className = 'font-mono text-mono-sm text-dark-error';
            status.textContent = 'No pilot found with that Friend ID.';
            return;
        }
        const senderProfile = {
            uid: _ctx.user.uid,
            displayName: _ctx.profile?.displayName || _ctx.user.displayName || 'Space Traveller',
            photoURL: _ctx.user.photoURL || _ctx.profile?.photoURL || '',
            friendId: _ctx.profile?.friendId || generateFriendCode(_ctx.user.uid, _ctx.user.displayName)
        };
        await sendFriendRequest(senderProfile, target);
        input.value = '';
        status.className = 'font-mono text-mono-sm text-cosmic-teal';
        status.textContent = `Friend request sent to ${target.displayName || target.friendId}!`;
        await loadFriendManagement();
    } catch (err) {
        status.className = 'font-mono text-mono-sm text-dark-error';
        status.textContent = err?.message || 'Could not send friend request.';
    } finally {
        btn.disabled = false;
        btn.textContent = 'Send Request';
    }
}

function _esc(str) {
    return escapeHtml(str);
}

function _safeUrl(url, fallback = '') {
    return escapeHtml(safeUrl(url, fallback));
}
