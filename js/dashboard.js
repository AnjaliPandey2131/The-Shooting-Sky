/* -------------------------------------------------------------
   SHOOTING STARS - Player Dashboard Module
   Displays cloud statistics, game history, and links to the game.
   All data is sourced from the authenticated user's Firestore documents.
   ------------------------------------------------------------- */

import { signOutUser }                from './auth.js';
import { loadUserProfile, fetchRecentRuns, fetchLeaderboard, syncLeaderboardEntry, saveSelectedWorld, unlockAndEquipSkin, equipSkin, unlockAndEquipAbility, equipAbility, claimDailyReward, updatePlayerDisplayName, syncFriendProfile, syncPublicProfile, findPlayerByFriendId, sendFriendRequest, fetchFriendRequests, acceptFriendRequest, declineFriendRequest, cancelFriendRequest, fetchMyFriends, removeFriend, fetchComparableFriendsLeaderboard, fetchDailySeedLeaderboard, fetchCommunityGoal, fetchGameStats } from './db.js';
import { resolveGameConfig } from './gameRegistry.js';
import { toggleTheme, getTheme }      from './theme.js';
import { sound }                      from './audio.js';
import { WORLDS, isWorldUnlocked, getSavedWorldId, saveLocalWorldId } from './worlds.js';
import { GAME_MODES, getSavedModeId, saveLocalModeId } from './modes.js';
import { SKINS, getSavedSkinId, saveLocalSkinId } from './skins.js';
import { ABILITIES, getSavedAbilityId, saveLocalAbilityId } from './abilities.js';
import { MISSION_DEFS, WEEKLY_MISSION_DEFS, SEASONAL_EVENT, getIsoWeekKey, normalizeDailyMissions, normalizeWeeklyMissions } from './missions.js';
import { getLevelFromXp } from './progression.js';
import { ACHIEVEMENTS } from './achievements.js';
import { DAILY_REWARDS, normalizeDailyRewardState } from './rewards.js';
import { getArtifactForWorld } from './artifacts.js';
import { generateFriendCode } from './social.js';
import { getTodaySeedKey } from './seed.js';
import { resetTutorial } from './tutorial.js';
import { loadSettings, saveSettings } from './settings.js';
import { attachAmbientSpace } from './ambientSpace.js';
import { escapeHtml, safeUrl } from './sanitize.js';
import { initMissionShell, updateMissionShellData, navigateTo, getInitialRoute, showResultView, updateResultSaveState } from './missionShell.js';

// ── State ─────────────────────────────────────────────────────────────────────
let _dashScreen     = null;
let _user           = null;
let _lastRunDoc     = null;
let _hasMore        = false;
let _startGameCb    = null;
let _retrySaveCb    = null;
let _selectedWorld  = getSavedWorldId();
let _selectedMode   = getSavedModeId();
let _selectedSkin   = getSavedSkinId();
let _selectedAbility = getSavedAbilityId();
let _ownedArtifacts = [];
let _lbMode         = 'classic';
let _friendsSubTab  = 'leaderboard';
let _currentStreak  = 0;
let _totalGems      = 0;
let _cachedProfile  = null;
let _cachedRecentRuns = [];
let _cachedGameStats  = [];

// ── Public API ────────────────────────────────────────────────────────────────
export function getActiveWorldId() {
    return _selectedWorld;
}

export function getActiveModeId() {
    return _selectedMode;
}

export function getActiveStreak() {
    return _currentStreak;
}

export function getActiveGems() {
    return _totalGems;
}

export function getActiveSkinId() {
    return _selectedSkin;
}

export function getActiveAbilityId() {
    return _selectedAbility;
}

export function getOwnedArtifacts() {
    return _ownedArtifacts;
}

export function setStartGameCallback(cb) {
    _startGameCb = cb;
}

export function setRetrySaveCallback(cb) {
    _retrySaveCb = cb;
}

export function showPostGameResult(payload) {
    showResultView(payload);
}

export function updatePostGameSave(update) {
    updateResultSaveState(update);
}

export async function showDashboard(firebaseUser, opts = {}) {
    _user = firebaseUser;
    const isFirstMount = !_dashScreen;
    if (isFirstMount) _build();
    _dashScreen.classList.remove('hidden');
    const targetRoute = opts.initialRoute || (isFirstMount ? getInitialRoute() : 'dashboard');
    navigateTo(targetRoute);

    _renderProfileSkeleton(firebaseUser);
    await _loadAndRender();
}

export function hideDashboard() {
    if (_dashScreen) _dashScreen.classList.add('hidden');
}

// Update stats card after a game finishes without full reload
export async function refreshDashboardAfterGame() {
    if (!_user) return;
    await _loadAndRender();
}

function _syncMissionShell() {
    if (!_cachedProfile) return;
    updateMissionShellData({
        user: _user,
        profile: _cachedProfile,
        recentRuns: _cachedRecentRuns,
        gameStats: _cachedGameStats,
        activeWorldId: _selectedWorld,
        activeModeId: _selectedMode,
        activeSkinId: _selectedSkin,
        activeAbilityId: _selectedAbility
    });
}

const svg = (paths, size = 16) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

const ICONS = {
    stats:       svg('<path d="M3 3v18h18"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>'),
    leaderboard: svg('<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>'),
    missions:    svg('<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>'),
    armory:      svg('<circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2Z"/>'),
    history:     svg('<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>'),
    play:        svg('<polygon points="6 3 20 12 6 21 6 3"/>', 15),
    logout:      svg('<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" x2="9" y1="12" y2="12"/>', 14),
    crosshair:   svg('<circle cx="12" cy="12" r="10"/><line x1="22" x2="18" y1="12" y2="12"/><line x1="6" x2="2" y1="12" y2="12"/><line x1="12" x2="12" y1="6" y2="2"/><line x1="12" x2="12" y1="22" y2="18"/>'),
    flame:       svg('<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>'),
    gamepad:     svg('<line x1="6" x2="10" y1="12" y2="12"/><line x1="8" x2="8" y1="10" y2="14"/><line x1="15" x2="15.01" y1="13" y2="13"/><line x1="18" x2="18.01" y1="11" y2="11"/><rect width="20" height="12" x="2" y="6" rx="2"/>'),
    coins:       svg('<circle cx="8" cy="8" r="6"/><path d="M18.09 10.37A6 6 0 1 1 10.34 18"/><path d="M7 6h1v4"/><path d="m16.71 13.88.7.71-2.82 2.82"/>'),
    gem:         svg('<path d="M6 3h12l4 6-10 13L2 9Z"/><path d="M11 3 8 9l4 13 4-13-3-6"/><path d="M2 9h20"/>'),
    layers:      svg('<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>'),
    clock:       svg('<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>'),
    globe:       svg('<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>', 14),
    refresh:     svg('<path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/>', 14),
    guide:       svg('<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>', 15),
    pencil:      svg('<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/>', 13)
};

// ── Build DOM ─────────────────────────────────────────────────────────────────
function _build() {
    const isLight = getTheme() === 'light';
    _dashScreen = document.createElement('div');
    _dashScreen.id = 'dashboard-screen';
    _dashScreen.className = 'stitch-shell bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface font-body antialiased';
    _dashScreen.innerHTML = `
        <div class="dash-layout">

            <!-- ── LEFT PANEL ── -->
            <aside class="dash-sidebar glass-panel">
                <div class="profile-section">
                    <img id="dash-avatar" class="profile-avatar" src="" alt="Profile" />
                    <div class="profile-info">
                        <div class="profile-name-row">
                            <div id="dash-name" class="profile-name">Loading…</div>
                            <button id="dash-edit-name-btn" class="edit-name-btn" type="button" title="Edit Gamer Tag" aria-label="Edit Gamer Tag">
                                ${ICONS.pencil}
                            </button>
                        </div>
                        <div id="dash-name-editor" class="name-editor hidden">
                            <input id="dash-name-input" class="name-editor-input" type="text" maxlength="18" placeholder="Gamer Tag (2-18 chars)" autocomplete="off" />
                            <div class="name-editor-actions">
                                <button id="dash-name-save" class="primary-btn name-save-btn" type="button">Save</button>
                                <button id="dash-name-cancel" class="secondary-btn name-cancel-btn" type="button">Cancel</button>
                            </div>
                            <div id="dash-name-error" class="name-editor-error hidden"></div>
                        </div>
                        <div id="dash-email" class="profile-email"></div>
                    </div>
                    <button id="dash-logout" class="logout-btn" title="Sign out">
                        ${ICONS.logout}
                        <span>Logout</span>
                    </button>
                </div>

                <button id="dash-start-btn" class="primary-btn dash-start-btn">
                    <span class="btn-text">${ICONS.play}<span>START GAME</span></span>
                </button>

                <div class="dash-nav">
                    <div class="nav-item active" data-panel="stats">${ICONS.stats}<span>Stats</span></div>
                    <div class="nav-item" data-panel="leaderboard">${ICONS.leaderboard}<span>Top 20</span></div>
                    <div class="nav-item" data-panel="missions">${ICONS.missions}<span>Missions</span></div>
                    <div class="nav-item" data-panel="armory">${ICONS.armory}<span>Armory</span></div>
                    <div class="nav-item" data-panel="history">${ICONS.history}<span>History</span></div>
                </div>

                <div class="dash-controls-row">
                    <button id="dash-theme-btn" class="dash-util-btn" data-theme-toggle type="button" title="Toggle Theme">
                        <span class="theme-icon" data-svg-icon="true"></span>
                        <span class="theme-label">${isLight ? 'Solar Sky' : 'Midnight Space'}</span>
                    </button>
                    <button id="dash-mute-btn" class="dash-util-btn" type="button" title="Toggle Sound">
                        <span data-mute-icon data-svg-icon="true"></span>
                        <span data-mute-label>${sound.muted ? 'Sound Off' : 'Sound On'}</span>
                    </button>
                </div>
                <button id="dash-guide-btn" class="dash-util-btn dash-guide-btn" type="button" title="How to Play">
                    ${ICONS.guide}
                    <span>How to Play</span>
                </button>
            </aside>

            <!-- ── RIGHT PANEL ── -->
            <main class="dash-main">
                <!-- 1. Stats panel (World Selector + Stats ONLY) -->
                <div id="dash-panel-stats" class="dash-panel active">
                    <div class="dash-heading-row">
                        <h2 class="dash-heading">Command Deck</h2>
                        <span id="dash-streak-badge" class="streak-bonus-badge hidden">${ICONS.flame}<span>Streak Bonus +10%</span></span>
                    </div>

                    <!-- Player Level & XP Progress -->
                    <div id="dash-level-strip" class="level-strip glass-panel">
                        <div class="level-strip-top">
                            <span id="dash-level-title" class="level-title">Lv.1 — Cadet</span>
                            <span id="dash-xp-text" class="level-xp-text">0 / 150 XP</span>
                        </div>
                        <div class="mission-bar-outer">
                            <div id="dash-xp-fill" class="mission-bar-fill" style="width:0%"></div>
                        </div>
                    </div>

                    <!-- Mode Selector -->
                    <div class="world-selector-wrap">
                        <div class="world-selector-title">${ICONS.gamepad}<span>GAME MODE</span></div>
                        <div id="dash-mode-grid" class="world-grid mode-grid"></div>
                    </div>

                    <!-- World Selector -->
                    <div class="world-selector-wrap">
                        <div class="world-selector-title">${ICONS.globe}<span>SELECT WORLD</span></div>
                        <div id="dash-world-grid" class="world-grid"></div>
                    </div>

                    <div class="stats-cards" id="dash-stats-cards">
                        ${_statCardHTML(ICONS.leaderboard, 'Best Score',    'dash-best-score',  '—')}
                        ${_statCardHTML(ICONS.crosshair,   'Last Score',    'dash-prev-score',  '—')}
                        ${_statCardHTML(ICONS.flame,       'Daily Streak',  'dash-streak',      '0 Days')}
                        ${_statCardHTML(ICONS.gamepad,     'Games Played',  'dash-total-games', '—')}
                        ${_statCardHTML(ICONS.coins,       'Total Coins',   'dash-total-coins', '—')}
                        ${_statCardHTML(ICONS.gem,         'Gems',          'dash-total-gems',  '0')}
                        ${_statCardHTML(ICONS.layers,      'Highest Stage', 'dash-high-stage',  '—')}
                        ${_statCardHTML(ICONS.clock,       'Playtime',      'dash-total-time',  '—')}
                    </div>
                    <div id="dash-empty-stats" class="dash-empty hidden">
                        <div class="empty-icon">${ICONS.play}</div>
                        <p>Your telemetry will appear here after your first run.</p>
                        <p class="empty-sub">Press Start Game to launch.</p>
                    </div>
                </div>

                <!-- 2. Leaderboard panel -->
                <div id="dash-panel-leaderboard" class="dash-panel">
                    <div class="dash-heading-row">
                        <h2 id="dash-lb-heading" class="dash-heading">Global Leaderboard — Classic (Top 20)</h2>
                        <button id="dash-lb-refresh" class="secondary-btn lb-refresh-btn" type="button">
                            ${ICONS.refresh}<span>Refresh</span>
                        </button>
                    </div>
                    <div id="dash-lb-mode-tabs" class="lb-mode-tabs">
                        <button class="lb-mode-pill active" data-lb-mode="classic" type="button">Classic</button>
                        <button class="lb-mode-pill" data-lb-mode="time_attack" type="button">Time Attack</button>
                        <button class="lb-mode-pill" data-lb-mode="challenge" type="button">Challenge</button>
                        <button class="lb-mode-pill" data-lb-mode="daily_seed" type="button">Daily Seed</button>
                        <button class="lb-mode-pill" data-lb-mode="friends" type="button">Friends</button>
                    </div>
                    <div id="dash-friends-bar" class="friends-bar glass-panel hidden">
                        <div class="friends-code-row">
                            <span>Your Friend ID: <strong id="dash-my-friend-code">SS-XXXXXX</strong></span>
                            <button id="copy-friend-id-btn" class="secondary-btn copy-id-btn" type="button">Copy ID</button>
                        </div>
                        <div class="friends-add-row">
                            <input id="friend-code-input" type="text" maxlength="14" placeholder="Enter Friend ID (e.g. SS-ANJALI82)">
                            <button id="add-friend-btn" class="primary-btn claim-reward-btn" type="button">Find Player</button>
                        </div>
                        <div id="friend-search-preview" class="friend-search-preview hidden"></div>
                        <div id="friend-add-msg" class="friend-add-msg"></div>

                        <div id="friends-subtabs" class="friends-subtabs">
                            <button class="fr-sub-pill active" data-fr-tab="leaderboard" type="button">Leaderboard</button>
                            <button class="fr-sub-pill" data-fr-tab="friends" type="button">My Friends</button>
                            <button class="fr-sub-pill" data-fr-tab="received" type="button">Received</button>
                            <button class="fr-sub-pill" data-fr-tab="sent" type="button">Sent</button>
                        </div>

                        <div id="friends-comp-filters" class="friends-comp-filters">
                            <select id="fr-mode-select">
                                <option value="classic">Classic Survival</option>
                                <option value="time_attack_120">Time Attack (120s Mod)</option>
                                <option value="time_attack_60">Time Attack (60s Hard)</option>
                                <option value="challenge">Challenge Mode</option>
                                <option value="daily_seed">Daily Seed</option>
                            </select>
                            <select id="fr-world-select">
                                ${WORLDS.map(w => `<option value="${w.id}">${w.name}</option>`).join('')}
                            </select>
                        </div>
                    </div>
                    <div id="dash-leaderboard-list" class="leaderboard-list">
                        <div class="history-loading">Loading…</div>
                    </div>
                </div>

                <!-- 3. Daily & Weekly Missions, Rewards & Achievements -->
                <div id="dash-panel-missions" class="dash-panel">
                    <!-- 7-Day Daily Reward Calendar -->
                    <div class="dash-heading-row">
                        <h2 class="dash-heading">7-Day Daily Rewards</h2>
                        <button id="dash-claim-reward-btn" class="primary-btn claim-reward-btn" type="button">Claim Reward</button>
                    </div>
                    <div id="dash-reward-calendar" class="reward-calendar glass-panel"></div>

                    <!-- Seasonal Event Banner -->
                    <div class="seasonal-banner glass-panel">
                        <div class="seasonal-title">${_escapeHtml(SEASONAL_EVENT.name)}</div>
                        <div class="seasonal-sub">${_escapeHtml(SEASONAL_EVENT.subtitle)}</div>
                    </div>

                    <!-- Global Community Challenge -->
                    <div id="dash-community-card" class="community-card glass-panel" style="margin-top:10px;">
                        <div class="mission-top">
                            <span class="mission-title">Community Challenge: Collect 25,000 Coins</span>
                            <span id="dash-community-runs" class="mission-reward">0 Runs</span>
                        </div>
                        <div class="mission-bar-row">
                            <div class="mission-bar-outer">
                                <div id="dash-community-fill" class="mission-bar-fill" style="width:0%"></div>
                            </div>
                            <span id="dash-community-count" class="mission-count">0 / 25,000</span>
                        </div>
                    </div>

                    <div class="dash-heading-row" style="margin-top:14px;">
                        <h2 class="dash-heading">Daily Missions</h2>
                        <span class="missions-sub">Resets daily at midnight</span>
                    </div>
                    <div class="missions-wrap glass-panel">
                        <div id="dash-missions-list" class="missions-list"></div>
                    </div>

                    <div class="dash-heading-row" style="margin-top:14px;">
                        <h2 class="dash-heading">Weekly Missions</h2>
                        <span class="missions-sub">Resets weekly</span>
                    </div>
                    <div class="missions-wrap glass-panel">
                        <div id="dash-weekly-list" class="missions-list"></div>
                    </div>

                    <div class="dash-heading-row" style="margin-top:14px;">
                        <h2 class="dash-heading">Achievements</h2>
                        <span id="dash-ach-count" class="missions-sub">0 / 12</span>
                    </div>
                    <div id="dash-achievements-grid" class="achievements-grid"></div>
                </div>

                <!-- 4. Armory / Skins & Abilities panel -->
                <div id="dash-panel-armory" class="dash-panel">
                    <div class="dash-heading-row">
                        <h2 class="dash-heading">Stickman Armory</h2>
                        <span id="armory-coin-balance" class="armory-balance">0 Coins</span>
                    </div>
                    <div id="dash-armory-grid" class="armory-grid"></div>

                    <div class="dash-heading-row" style="margin-top:16px;">
                        <h2 class="dash-heading">Character Abilities</h2>
                        <span class="missions-sub">Select 1 active perk</span>
                    </div>
                    <div id="dash-abilities-grid" class="armory-grid"></div>
                </div>

                <!-- 5. History & Game-Wise Performance panel -->
                <div id="dash-panel-history" class="dash-panel">
                    <h2 class="dash-heading">Game-Wise Performance</h2>
                    <div class="perf-filter-row glass-panel">
                        <label class="perf-select-wrap">
                            <span>Game Mode</span>
                            <select id="perf-mode-select">
                                <option value="classic">Classic Survival</option>
                                <option value="time_attack_120">Time Attack Moderate (120s)</option>
                                <option value="time_attack_60">Time Attack Hard (60s)</option>
                                <option value="challenge">Challenge Mode</option>
                                <option value="daily_seed">Daily Seed</option>
                            </select>
                        </label>
                        <label class="perf-select-wrap">
                            <span>World</span>
                            <select id="perf-world-select">
                                ${WORLDS.map(w => `<option value="${w.id}">${w.name}</option>`).join('')}
                            </select>
                        </label>
                    </div>
                    <div id="perf-summary-grid" class="perf-summary-grid">
                        <div class="stat-card glass-panel"><div class="stat-card-label">Attempts</div><div id="perf-attempts" class="stat-card-value">0</div></div>
                        <div class="stat-card glass-panel"><div class="stat-card-label">Best Score</div><div id="perf-best" class="stat-card-value">0</div></div>
                        <div class="stat-card glass-panel"><div class="stat-card-label">Avg Score</div><div id="perf-avg" class="stat-card-value">0</div></div>
                        <div class="stat-card glass-panel"><div class="stat-card-label">Completion</div><div id="perf-rate" class="stat-card-value">0%</div></div>
                        <div class="stat-card glass-panel"><div class="stat-card-label">Coins</div><div id="perf-coins" class="stat-card-value">0</div></div>
                        <div class="stat-card glass-panel"><div class="stat-card-label">Best Rating</div><div id="perf-rating" class="stat-card-value">—</div></div>
                    </div>

                    <h2 class="dash-heading" style="margin-top:16px;">Recent Games</h2>
                    <div id="dash-history-list" class="history-list">
                        <div class="history-loading">Loading…</div>
                    </div>
                    <button id="dash-load-more" class="secondary-btn load-more-btn hidden">Load More</button>
                </div>
            </main>
        </div>

        <!-- How to Play Guide Modal -->
        <div id="dash-guide-modal" class="guide-modal hidden">
            <div class="guide-modal-card glass-panel">
                <div class="dash-heading-row" style="margin-bottom: 12px;">
                    <h2 class="dash-heading" style="margin-bottom: 0;">How to Play</h2>
                    <button id="dash-guide-close" class="secondary-btn lb-refresh-btn" type="button">Close</button>
                </div>
                <div class="guide-grid">
                    <div class="guide-item">
                        <div class="guide-item-title">Controls</div>
                        <p class="guide-item-desc">Desktop: Arrow keys (← → ↑ ↓) to move, jump, and crouch. Mobile: On-screen touch buttons.</p>
                    </div>
                    <div class="guide-item">
                        <div class="guide-item-title">Coins &amp; Shields</div>
                        <p class="guide-item-desc">Coins refill your Energy bar. Every 10 coins in a run grants a protective Shield.</p>
                    </div>
                    <div class="guide-item">
                        <div class="guide-item-title">Power-Ups &amp; Gems</div>
                        <p class="guide-item-desc">Grab Magnet, Slow-Mo, and 2x Score boosts. Collect rare Gems to Revive if you crash.</p>
                    </div>
                    <div class="guide-item">
                        <div class="guide-item-title">Worlds &amp; Missions</div>
                        <p class="guide-item-desc">Unlock 4 Worlds with unique physics twists, complete Daily Missions, and equip skins in Armory.</p>
                    </div>
                </div>
                <div class="guide-modal-actions">
                    <button id="dash-replay-tut-btn" class="primary-btn" type="button">Replay Interactive Tutorial</button>
                </div>
            </div>
        </div>

        <!-- Time Attack — Space Expedition Selection Screen -->
        <div id="time-attack-modal" class="guide-modal hidden">
            <div class="ta-modal-card glass-panel">
                <div class="dash-heading-row" style="margin-bottom: 12px;">
                    <div>
                        <h2 class="dash-heading" style="margin-bottom: 2px;">TIME ATTACK – SPACE EXPEDITION</h2>
                        <span class="missions-sub">Choose your spacecraft &amp; reach the destination planet before time runs out</span>
                    </div>
                    <button id="ta-modal-close" class="secondary-btn lb-refresh-btn" type="button">Back</button>
                </div>

                <!-- Navigation Style Preference -->
                <div class="nav-style-box glass-panel">
                    <div class="nav-style-heading">CHOOSE YOUR NAVIGATION STYLE</div>
                    <div class="nav-style-options">
                        <button id="nav-opt-arrows" class="nav-opt-card" data-nav="arrows" type="button">
                            <span class="nav-opt-title">ARROW KEYS</span>
                            <span class="nav-opt-keys">↑ ↓ ← →</span>
                        </button>
                        <button id="nav-opt-wasd" class="nav-opt-card" data-nav="wasd" type="button">
                            <span class="nav-opt-title">WASD</span>
                            <span class="nav-opt-keys">W A S D</span>
                        </button>
                    </div>
                </div>
                <div class="ta-mission-grid">
                    <!-- FIRST CARD: 120 SECONDS MODERATE -->
                    <div class="ta-mission-card ta-card-moderate glass-panel">
                        <div class="ta-rocket-art">
                            <svg width="64" height="64" viewBox="0 0 64 64" fill="none" aria-hidden="true">
                                <path d="M32 6C42 18 44 34 42 46H22C20 34 22 18 32 6Z" fill="#0ea5e9" stroke="#e0f2fe" stroke-width="2"/>
                                <path d="M22 32L14 48L23 46Z" fill="#38bdf8"/>
                                <path d="M42 32L50 48L41 46Z" fill="#38bdf8"/>
                                <circle cx="32" cy="24" r="5" fill="#e0f2fe"/>
                                <path d="M27 46L32 58L37 46Z" fill="#38bdf8" opacity="0.85"/>
                            </svg>
                        </div>
                        <div class="ta-badge ta-badge-mod">MODERATE MODE</div>
                        <h3 class="ta-card-title">SURVIVAL EXPEDITION</h3>
                        <div class="ta-card-duration">120 SECONDS</div>
                        <p class="ta-card-desc">Pilot the cyan Explorer MK-I toward Mars Orbit. Balanced energy drain, steady thruster control, and manageable hazard waves.</p>
                        <button id="ta-play-120" class="primary-btn ta-play-btn" type="button">Play Mission</button>
                    </div>

                    <!-- SECOND CARD: 60 SECONDS HARD -->
                    <div class="ta-mission-card ta-card-hard glass-panel">
                        <div class="ta-rocket-art">
                            <svg width="64" height="64" viewBox="0 0 64 64" fill="none" aria-hidden="true">
                                <path d="M32 4L48 44L38 40L32 48L26 40L16 44L32 4Z" fill="#f43f5e" stroke="#fecdd3" stroke-width="2"/>
                                <path d="M32 14L38 36H26L32 14Z" fill="#fb923c"/>
                                <ellipse cx="32" cy="24" rx="3.5" ry="6" fill="#fef08a"/>
                                <path d="M27 45L32 60L37 45Z" fill="#fb923c"/>
                            </svg>
                        </div>
                        <div class="ta-badge ta-badge-hard">HARD MODE</div>
                        <h3 class="ta-card-title">EXTREME EXPEDITION</h3>
                        <div class="ta-card-duration">60 SECONDS</div>
                        <p class="ta-card-desc">Command the red Interceptor X-9 to Kepler Core. Intense solar winds, dual flares, dense asteroid belts &amp; higher XP/Coin rewards.</p>
                        <button id="ta-play-60" class="primary-btn ta-play-btn ta-play-hard" type="button">Play Mission</button>
                    </div>
                </div>
            </div>
        </div>

        <!-- Friend Public Profile Preview Modal -->
        <div id="friend-profile-modal" class="guide-modal hidden">
            <div class="guide-modal-card glass-panel friend-preview-card">
                <div class="dash-heading-row" style="margin-bottom: 12px;">
                    <h2 class="dash-heading" style="margin-bottom: 0;">Player Profile</h2>
                    <button id="fp-modal-close" class="secondary-btn lb-refresh-btn" type="button">Close</button>
                </div>
                <div id="fp-modal-body" class="fp-modal-body"></div>
            </div>
        </div>
    `;

    document.body.appendChild(_dashScreen);
    _bindDashEvents();

    const legacyHost = initMissionShell(_dashScreen, {
        onStartGame: () => {
            sound.ensureAudioContext();
            if (_startGameCb) _startGameCb();
        },
        onRetrySave: () => {
            _retrySaveCb?.();
        },
        onProfileMutated: async () => {
            await _loadAndRender();
        },
        onLogout: async () => {
            await signOutUser();
        },
        onSelectMode: (modeId) => {
            _selectedMode = modeId;
            saveLocalModeId(modeId);
            _renderModeSelector();
            _syncMissionShell();
        },
        onSelectWorld: async (worldId) => {
            _selectedWorld = worldId;
            saveLocalWorldId(worldId);
            if (_cachedProfile) _cachedProfile.selectedWorld = worldId;
            if (_user) {
                try { await saveSelectedWorld(_user.uid, worldId); } catch (e) {}
            }
            if (_cachedProfile) _renderWorldSelector(_cachedProfile);
            _syncMissionShell();
        },
        onSelectSkin: async (skinId) => {
            _selectedSkin = skinId;
            saveLocalSkinId(skinId);
            if (_cachedProfile) _cachedProfile.selectedSkin = skinId;
            if (_user) {
                try { await equipSkin(_user.uid, skinId); } catch (e) {}
            }
            if (_cachedProfile) _renderArmory(_cachedProfile);
            _syncMissionShell();
        },
        onSaveDisplayName: async (newName) => {
            if (!_user) throw new Error('Not authenticated');
            const clean = await updatePlayerDisplayName(_user.uid, newName);
            if (_cachedProfile) _cachedProfile.displayName = clean;
            _set('dash-name', clean);
            const lvl = getLevelFromXp(_cachedProfile?.xp || 0);
            syncFriendProfile(_user.uid, {
                displayName: clean,
                bestScore: _cachedProfile?.bestScore || 0,
                highestStage: _cachedProfile?.highestStage || 1,
                level: lvl.level
            });
            return clean;
        },
        onActivateLegacyPanel: (panelName, route) => {
            _dashScreen.querySelector(`.nav-item[data-panel="${panelName}"]`)?.click();
            if (route === 'friends' || route === 'friends-leaderboard') {
                _dashScreen.querySelector('#dash-lb-mode-tabs .lb-mode-pill[data-lb-mode="friends"]')?.click();
            }
        },
        onHowToPlay: () => {
            navigateTo('how-to-play');
        },
        onStartTutorial: () => {
            sound.ensureAudioContext();
            if (_startGameCb) _startGameCb({ forceTutorial: true });
        }
    });

    const dashLayout = _dashScreen.querySelector('.dash-layout');
    const dashMain = _dashScreen.querySelector('.dash-main');
    if (legacyHost && dashMain) {
        legacyHost.appendChild(dashMain);
    }
    if (dashLayout) {
        dashLayout.classList.add('hidden');
    }

    sound.syncMuteUI();
    const themeIconEl = document.querySelector('#dash-theme-btn .theme-icon');
    if (themeIconEl) {
        themeIconEl.innerHTML = isLight
            ? svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41"/>', 15)
            : svg('<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>', 15);
    }
}

function _statCardHTML(icon, label, id, val) {
    return `
        <div class="stat-card glass-panel">
            <div class="stat-card-icon">${icon}</div>
            <div class="stat-card-label">${label}</div>
            <div class="stat-card-value" id="${id}">${val}</div>
        </div>`;
}

// ── Animated stars ────────────────────────────────────────────────────────────
function _spawnStars() {
    const bg = document.getElementById('dash-stars-bg');
    if (!bg) return;
    for (let i = 0; i < 80; i++) {
        const s = document.createElement('div');
        s.className = 'login-star';
        s.style.cssText = `
            left:${Math.random()*100}%;
            top:${Math.random()*100}%;
            width:${Math.random()*2+0.5}px;
            height:${Math.random()*2+0.5}px;
            animation-delay:${(Math.random()*5).toFixed(2)}s;
            animation-duration:${(Math.random()*4+2).toFixed(2)}s;
        `;
        bg.appendChild(s);
    }
}

// ── Event wiring ──────────────────────────────────────────────────────────────
function _bindDashEvents() {
    document.getElementById('dash-logout').addEventListener('click', async () => {
        await signOutUser();
        // onAuthStateChanged fires → app.js shows login screen
    });

    document.getElementById('dash-start-btn').addEventListener('click', () => {
        sound.ensureAudioContext();
        if (_startGameCb) _startGameCb();
    });

    document.getElementById('dash-theme-btn')?.addEventListener('click', () => {
        toggleTheme();
    });

    document.getElementById('dash-mute-btn')?.addEventListener('click', () => {
        sound.toggleMute();
    });

    document.getElementById('dash-lb-refresh')?.addEventListener('click', () => {
        _loadLeaderboard();
    });

    document.querySelectorAll('#dash-lb-mode-tabs .lb-mode-pill').forEach(btn => {
        btn.addEventListener('click', () => {
            _lbMode = btn.dataset.lbMode || 'classic';
            document.querySelectorAll('#dash-lb-mode-tabs .lb-mode-pill').forEach(b => {
                b.classList.toggle('active', b === btn);
            });
            document.getElementById('dash-friends-bar')?.classList.toggle('hidden', _lbMode !== 'friends');
            _loadLeaderboard();
        });
    });

    document.getElementById('copy-friend-id-btn')?.addEventListener('click', async () => {
        const code = document.getElementById('dash-my-friend-code')?.textContent || '';
        const btn = document.getElementById('copy-friend-id-btn');
        try {
            await navigator.clipboard?.writeText(code);
            if (btn) {
                btn.textContent = 'Copied!';
                setTimeout(() => { btn.textContent = 'Copy ID'; }, 1600);
            }
        } catch (e) {}
    });

    document.getElementById('add-friend-btn')?.addEventListener('click', async () => {
        const input = document.getElementById('friend-code-input');
        const msgEl = document.getElementById('friend-add-msg');
        const prevEl = document.getElementById('friend-search-preview');
        if (!input || !_user) return;
        const raw = input.value.trim();
        if (!raw) return;
        if (prevEl) { prevEl.innerHTML = ''; prevEl.classList.add('hidden'); }
        try {
            if (msgEl) { msgEl.style.color = '#94a3b8'; msgEl.textContent = 'Searching player…'; }
            const target = await findPlayerByFriendId(raw);
            if (msgEl) msgEl.textContent = '';
            if (prevEl) {
                prevEl.classList.remove('hidden');
                prevEl.innerHTML = `
                    <div class="fp-found-row">
                        <div class="fp-found-info">
                            <strong>${_escapeHtml(target.displayName || 'Space Traveller')}</strong>
                            <span>${_escapeHtml(target.friendId || '')} · Lv.${target.currentLevel || 1}</span>
                        </div>
                        <button id="send-freq-btn" class="primary-btn claim-reward-btn" type="button">Send Request</button>
                    </div>`;
                document.getElementById('send-freq-btn')?.addEventListener('click', async (ev) => {
                    const b = ev.currentTarget;
                    b.disabled = true;
                    b.textContent = 'Sending…';
                    try {
                        await sendFriendRequest({
                            uid: _user.uid,
                            displayName: _cachedProfile?.displayName || _user.displayName,
                            photoURL: _cachedProfile?.photoURL || _user.photoURL,
                            friendId: _cachedProfile?.friendId || generateFriendCode(_user.uid, _user.displayName)
                        }, target);
                        input.value = '';
                        prevEl.classList.add('hidden');
                        if (msgEl) { msgEl.style.color = '#34d399'; msgEl.textContent = 'Friend request sent successfully!'; }
                        if (_lbMode === 'friends') _loadLeaderboard();
                    } catch (err) {
                        b.disabled = false;
                        b.textContent = 'Send Request';
                        if (msgEl) { msgEl.style.color = '#fb7185'; msgEl.textContent = err.message; }
                    }
                });
            }
        } catch (err) {
            if (msgEl) { msgEl.style.color = '#fb7185'; msgEl.textContent = err.message; }
        }
    });

    document.querySelectorAll('#friends-subtabs .fr-sub-pill').forEach(btn => {
        btn.addEventListener('click', () => {
            _friendsSubTab = btn.dataset.frTab || 'leaderboard';
            document.querySelectorAll('#friends-subtabs .fr-sub-pill').forEach(b => b.classList.toggle('active', b === btn));
            document.getElementById('friends-comp-filters')?.classList.toggle('hidden', _friendsSubTab !== 'leaderboard');
            _loadLeaderboard();
        });
    });

    document.getElementById('fr-mode-select')?.addEventListener('change', () => _loadLeaderboard());
    document.getElementById('fr-world-select')?.addEventListener('change', () => _loadLeaderboard());
    document.getElementById('fp-modal-close')?.addEventListener('click', () => {
        document.getElementById('friend-profile-modal')?.classList.add('hidden');
    });

    document.getElementById('dash-guide-btn')?.addEventListener('click', () => {
        document.getElementById('dash-guide-modal')?.classList.remove('hidden');
    });

    document.getElementById('dash-guide-close')?.addEventListener('click', () => {
        document.getElementById('dash-guide-modal')?.classList.add('hidden');
    });

    document.getElementById('ta-modal-close')?.addEventListener('click', () => {
        document.getElementById('time-attack-modal')?.classList.add('hidden');
    });

    const onPerfFilterChange = () => _loadGameWiseStats();
    document.getElementById('perf-mode-select')?.addEventListener('change', onPerfFilterChange);
    document.getElementById('perf-world-select')?.addEventListener('change', onPerfFilterChange);

    const syncNavStyleUI = () => {
        const cur = loadSettings().navStyle || 'arrows';
        document.getElementById('nav-opt-arrows')?.classList.toggle('selected', cur === 'arrows');
        document.getElementById('nav-opt-wasd')?.classList.toggle('selected', cur === 'wasd');
        const pauseSel = document.getElementById('set-nav-style');
        if (pauseSel) pauseSel.value = cur;
    };
    syncNavStyleUI();

    ['nav-opt-arrows', 'nav-opt-wasd'].forEach(id => {
        document.getElementById(id)?.addEventListener('click', (e) => {
            const style = e.currentTarget?.dataset?.nav === 'wasd' ? 'wasd' : 'arrows';
            const cur = loadSettings();
            saveSettings({ ...cur, navStyle: style });
            syncNavStyleUI();
        });
    });

    document.getElementById('ta-play-120')?.addEventListener('click', () => {
        _selectedMode = 'time_attack_120';
        saveLocalModeId('time_attack_120');
        _renderModeSelector();
        document.getElementById('time-attack-modal')?.classList.add('hidden');
        if (_startGameCb) _startGameCb();
    });

    document.getElementById('ta-play-60')?.addEventListener('click', () => {
        _selectedMode = 'time_attack_60';
        saveLocalModeId('time_attack_60');
        _renderModeSelector();
        document.getElementById('time-attack-modal')?.classList.add('hidden');
        if (_startGameCb) _startGameCb();
    });

    document.getElementById('dash-replay-tut-btn')?.addEventListener('click', () => {
        document.getElementById('dash-guide-modal')?.classList.add('hidden');
        resetTutorial();
        sound.ensureAudioContext();
        if (_startGameCb) _startGameCb({ forceTutorial: true });
    });

    document.querySelectorAll('.nav-item').forEach(item => {
        item.addEventListener('click', () => {
            document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
            document.querySelectorAll('.dash-panel').forEach(p => p.classList.remove('active'));
            item.classList.add('active');
            const panelId = `dash-panel-${item.dataset.panel}`;
            document.getElementById(panelId)?.classList.add('active');

            if (item.dataset.panel === 'history') {
                _loadHistory(true);
            } else if (item.dataset.panel === 'leaderboard') {
                _loadLeaderboard();
            } else if (item.dataset.panel === 'missions') {
                _renderDailyMissions(_cachedProfile);
            } else if (item.dataset.panel === 'armory') {
                _renderArmory(_cachedProfile);
            }
        });
    });

    document.getElementById('dash-load-more')?.addEventListener('click', () => {
        _loadHistory(false);
    });

    // Custom Gamer Tag inline editor
    const editBtn  = document.getElementById('dash-edit-name-btn');
    const editor   = document.getElementById('dash-name-editor');
    const nameRow  = document.querySelector('.profile-name-row');
    const inputEl  = document.getElementById('dash-name-input');
    const saveBtn  = document.getElementById('dash-name-save');
    const cancelBtn = document.getElementById('dash-name-cancel');
    const errEl    = document.getElementById('dash-name-error');

    const closeEditor = () => {
        editor?.classList.add('hidden');
        nameRow?.classList.remove('hidden');
        errEl?.classList.add('hidden');
    };

    const openEditor = () => {
        if (!editor || !inputEl) return;
        const current = document.getElementById('dash-name')?.textContent?.trim() || '';
        inputEl.value = current === 'Loading…' ? '' : current.slice(0, 18);
        errEl?.classList.add('hidden');
        nameRow?.classList.add('hidden');
        editor.classList.remove('hidden');
        inputEl.focus();
        inputEl.select();
    };

    const submitName = async () => {
        if (!inputEl || !_user) return;
        const trimmed = inputEl.value.trim();
        if (trimmed.length < 2 || trimmed.length > 18) {
            if (errEl) {
                errEl.textContent = 'Use 2–18 characters.';
                errEl.classList.remove('hidden');
            }
            return;
        }
        if (!/^[a-zA-Z0-9 _.]+$/.test(trimmed)) {
            if (errEl) {
                errEl.textContent = 'Only letters, numbers, spaces, _ and . allowed.';
                errEl.classList.remove('hidden');
            }
            return;
        }
        if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Saving…'; }
        try {
            await updatePlayerDisplayName(_user.uid, trimmed);
            if (_cachedProfile) _cachedProfile.displayName = trimmed;
            _set('dash-name', trimmed);
            closeEditor();
            _loadLeaderboard();
        } catch (err) {
            if (errEl) {
                errEl.textContent = 'Could not save name. Try again.';
                errEl.classList.remove('hidden');
            }
        } finally {
            if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = 'Save'; }
        }
    };

    editBtn?.addEventListener('click', openEditor);
    cancelBtn?.addEventListener('click', closeEditor);
    saveBtn?.addEventListener('click', submitName);
    inputEl?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); submitName(); }
        if (e.key === 'Escape') { e.preventDefault(); closeEditor(); }
    });
}

// ── Skeleton / profile ────────────────────────────────────────────────────────
function _renderProfileSkeleton(user) {
    const avatar = document.getElementById('dash-avatar');
    const name   = document.getElementById('dash-name');
    const email  = document.getElementById('dash-email');
    if (avatar) avatar.src = user.photoURL || '';
    if (name)   name.textContent  = user.displayName || 'Space Traveller';
    if (email)  email.textContent = user.email || '';
}

// ── Load & render stats ───────────────────────────────────────────────────────
async function _loadAndRender() {
    try {
        const profile = await loadUserProfile(_user.uid);
        if (!profile) return;
        _cachedProfile = profile;

        _set('dash-name', profile.displayName || _user.displayName || 'Space Traveller');
        _set('dash-best-score',  profile.bestScore    > 0 ? profile.bestScore.toLocaleString() : '—');
        _set('dash-prev-score',  profile.previousScore > 0 ? profile.previousScore.toLocaleString() : '—');
        _set('dash-total-games', profile.totalGames   > 0 ? profile.totalGames : '—');
        _set('dash-total-coins', profile.totalCoins   > 0 ? profile.totalCoins.toLocaleString() : '—');
        _totalGems = profile.totalGems || 0;
        _set('dash-total-gems', _totalGems.toLocaleString());
        _set('dash-high-stage',  profile.highestStage > 0 ? `Stage ${profile.highestStage}` : '—');
        _set('dash-total-time',  profile.totalSurvivalTime > 0
            ? _fmtTime(profile.totalSurvivalTime) : '—');

        // Daily Streak
        _currentStreak = profile.currentStreak || 0;
        const bestStreak = profile.bestStreak || 0;
        _set('dash-streak', _currentStreak > 0
            ? `${_currentStreak} Day${_currentStreak === 1 ? '' : 's'}${bestStreak > _currentStreak ? ` (Best ${bestStreak})` : ''}`
            : '0 Days');
        document.getElementById('dash-streak-badge')?.classList.toggle('hidden', _currentStreak < 3);

        // Selected World & Unlock status
        if (profile.selectedWorld && WORLDS.some(w => w.id === profile.selectedWorld)) {
            const wObj = WORLDS.find(w => w.id === profile.selectedWorld);
            if (isWorldUnlocked(wObj, profile.bestScore || 0, profile.totalCoins || 0, profile.unlockedWorlds)) {
                _selectedWorld = profile.selectedWorld;
                saveLocalWorldId(_selectedWorld);
            }
        }
        if (profile.selectedSkin && SKINS.some(s => s.id === profile.selectedSkin)) {
            _selectedSkin = profile.selectedSkin;
            saveLocalSkinId(_selectedSkin);
        }
        if (profile.selectedAbility && ABILITIES.some(a => a.id === profile.selectedAbility)) {
            _selectedAbility = profile.selectedAbility;
            saveLocalAbilityId(_selectedAbility);
        }
        _ownedArtifacts = Array.isArray(profile.collectedArtifacts) ? profile.collectedArtifacts : [];

        // XP & Player Level
        const lvl = getLevelFromXp(profile.xp || 0);
        _set('dash-level-title', `Lv.${lvl.level} — ${lvl.title}`);
        _set('dash-xp-text', `${lvl.currentLevelXp.toLocaleString()} / ${lvl.nextLevelSpan.toLocaleString()} XP`);
        const xpFill = document.getElementById('dash-xp-fill');
        if (xpFill) xpFill.style.width = `${lvl.progressPct.toFixed(1)}%`;

        _renderModeSelector();
        _renderWorldSelector(profile);
        _renderDailyRewards(profile);
        _renderDailyMissions(profile);
        _renderWeeklyMissions(profile);
        _renderAchievements(profile);
        _renderArmory(profile);
        _renderAbilities(profile);
        _renderCommunityGoal();
        _loadGameWiseStats();

        const myCodeEl = document.getElementById('dash-my-friend-code');
        const myFriendId = profile.friendId || (_user ? generateFriendCode(_user.uid, profile.displayName || _user.displayName) : 'SS-XXXXXX');
        if (myCodeEl) myCodeEl.textContent = myFriendId;

        // Keep public profile & friend profile discoverable by Friend ID
        if (_user) {
            syncPublicProfile(_user.uid, { ...profile, friendId: myFriendId });
            syncFriendProfile(_user.uid, {
                displayName: profile.displayName || _user.displayName,
                bestScore: profile.bestScore || 0,
                highestStage: profile.highestStage || 1,
                level: lvl.level
            });
        }

        const isEmpty = profile.totalGames === 0;
        document.getElementById('dash-empty-stats')?.classList.toggle('hidden', !isEmpty);

        // Keep leaderboard entry in sync for existing players
        if ((profile.bestScore || 0) > 0) {
            syncLeaderboardEntry(
                _user.uid,
                profile.displayName || _user.displayName,
                profile.bestScore,
                profile.highestStage || 1
            );
        }

        let recentRuns = [];
        let gameStats = [];
        try {
            const [recentRes, statsRes] = await Promise.all([
                fetchRecentRuns(_user.uid, 3),
                fetchGameStats(_user.uid)
            ]);
            recentRuns = recentRes?.runs || [];
            gameStats = Array.isArray(statsRes) ? statsRes : [];
        } catch (e) {}
        _cachedRecentRuns = recentRuns;
        _cachedGameStats = gameStats;

        _syncMissionShell();
    } catch (err) {
        console.error('[Dashboard] Failed to load profile:', err);
    }
}

// ── Render Command Deck Game Modes (Time Attack grouped into 1 card) ──────────
function _renderModeSelector() {
    const grid = document.getElementById('dash-mode-grid');
    if (!grid) return;
    grid.innerHTML = '';

    const entries = [
        {
            id: 'classic',
            name: 'Classic Survival',
            badge: 'CLASSIC',
            desc: 'Endless survival across 5 escalating stages.',
            isExpedition: false
        },
        {
            id: 'time_attack_group',
            name: 'TIME ATTACK – SPACE EXPEDITION',
            badge: '60S / 120S MISSION',
            desc: 'Launch into deep space & reach your destination planet!',
            isExpedition: true
        },
        {
            id: 'challenge',
            name: 'Challenge Mode',
            badge: 'NO SHIELD',
            desc: 'Fast hazards, faster energy drain, NO shields. 1.6x score!',
            isExpedition: false
        },
        {
            id: 'daily_seed',
            name: 'Daily Seed',
            badge: 'TODAY SEED',
            desc: 'Deterministic daily pattern — same hazards for every player!',
            isExpedition: false
        }
    ];

    entries.forEach(entry => {
        const selected = entry.isExpedition
            ? (_selectedMode === 'time_attack_60' || _selectedMode === 'time_attack_120')
            : (_selectedMode === entry.id);

        const card = document.createElement('button');
        card.type = 'button';
        card.className = `world-card glass-panel${selected ? ' selected' : ''}${entry.isExpedition ? ' expedition-mode-card' : ''}`;
        card.title = entry.desc;

        const top = document.createElement('div');
        top.className = 'world-card-top';
        top.textContent = entry.name;

        const sub = document.createElement('div');
        sub.className = 'world-card-sub';
        sub.textContent = selected ? `✓ ${entry.badge}` : entry.badge;

        card.appendChild(top);
        card.appendChild(sub);

        card.addEventListener('click', () => {
            if (entry.isExpedition) {
                document.getElementById('time-attack-modal')?.classList.remove('hidden');
            } else {
                _selectedMode = entry.id;
                saveLocalModeId(entry.id);
                _renderModeSelector();
            }
        });

        grid.appendChild(card);
    });
}

// ── Render 5 Unlockable Worlds ────────────────────────────────────────────────
function _renderWorldSelector(profile) {
    const grid = document.getElementById('dash-world-grid');
    if (!grid) return;
    grid.innerHTML = '';

    const bestScore = profile?.bestScore || 0;
    const totalCoins = profile?.totalCoins || 0;
    const unlockedList = profile?.unlockedWorlds || ['earth'];

    WORLDS.forEach(world => {
        const unlocked = isWorldUnlocked(world, bestScore, totalCoins, unlockedList);
        const selected = unlocked && _selectedWorld === world.id;

        const card = document.createElement('button');
        card.type = 'button';
        card.className = `world-card glass-panel${selected ? ' selected' : ''}${!unlocked ? ' locked' : ''}`;
        card.disabled = !unlocked;

        const completedList = Array.isArray(profile?.completedWorlds) ? profile.completedWorlds : [];
        const artifactList  = Array.isArray(profile?.collectedArtifacts) ? profile.collectedArtifacts : [];
        const isDone = completedList.includes(world.id);
        const hasArtifact = artifactList.includes(world.id);

        const top = document.createElement('div');
        top.className = 'world-card-top';
        top.textContent = `${world.icon} ${world.name}${hasArtifact ? ' ★' : ''}`;

        const sub = document.createElement('div');
        sub.className = 'world-card-sub';
        if (unlocked) {
            const doneTag = isDone ? ' · Cleared' : '';
            sub.textContent = (selected ? `✓ ${world.twistLabel}` : world.twistLabel) + doneTag;
        } else {
            sub.textContent = `🔒 ${world.unlockScore.toLocaleString()} pts or ${world.unlockCoins} 🪙`;
        }

        card.appendChild(top);
        card.appendChild(sub);

        if (unlocked) {
            card.addEventListener('click', () => {
                _selectedWorld = world.id;
                saveLocalWorldId(world.id);
                if (_user) saveSelectedWorld(_user.uid, world.id);
                if (profile.selectedSkin && SKINS.some(s => s.id === profile.selectedSkin)) {
            _selectedSkin = profile.selectedSkin;
            saveLocalSkinId(_selectedSkin);
        }
        if (profile.selectedAbility && ABILITIES.some(a => a.id === profile.selectedAbility)) {
            _selectedAbility = profile.selectedAbility;
            saveLocalAbilityId(_selectedAbility);
        }
        _ownedArtifacts = Array.isArray(profile.collectedArtifacts) ? profile.collectedArtifacts : [];

        // XP & Player Level
        const lvl = getLevelFromXp(profile.xp || 0);
        _set('dash-level-title', `Lv.${lvl.level} — ${lvl.title}`);
        _set('dash-xp-text', `${lvl.currentLevelXp.toLocaleString()} / ${lvl.nextLevelSpan.toLocaleString()} XP`);
        const xpFill = document.getElementById('dash-xp-fill');
        if (xpFill) xpFill.style.width = `${lvl.progressPct.toFixed(1)}%`;

        _renderModeSelector();
        _renderWorldSelector(profile);
        _renderDailyRewards(profile);
        _renderDailyMissions(profile);
        _renderWeeklyMissions(profile);
        _renderAchievements(profile);
        _renderArmory(profile);
        _renderAbilities(profile);
        _renderCommunityGoal();
        _loadGameWiseStats();

        const myCodeEl = document.getElementById('dash-my-friend-code');
        const myFriendId = profile.friendId || (_user ? generateFriendCode(_user.uid, profile.displayName || _user.displayName) : 'SS-XXXXXX');
        if (myCodeEl) myCodeEl.textContent = myFriendId;

        // Keep public profile & friend profile discoverable by Friend ID
        if (_user) {
            syncPublicProfile(_user.uid, { ...profile, friendId: myFriendId });
            syncFriendProfile(_user.uid, {
                displayName: profile.displayName || _user.displayName,
                bestScore: profile.bestScore || 0,
                highestStage: profile.highestStage || 1,
                level: lvl.level
            });
        }
            });
        }

        grid.appendChild(card);
    });
}

// ── Render 3 Daily Mini-Missions ──────────────────────────────────────────────
function _getLocalTodayStr() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function _renderDailyMissions(profile) {
    const list = document.getElementById('dash-missions-list');
    if (!list) return;
    list.innerHTML = '';

    const state = normalizeDailyMissions(profile?.dailyMissions, _getLocalTodayStr());

    MISSION_DEFS.forEach(m => {
        const prog = Math.min(m.target, state.progress[m.id] || 0);
        const done = Boolean(state.completed[m.id]);
        const pct = Math.round((prog / m.target) * 100);

        const row = document.createElement('div');
        row.className = `mission-row${done ? ' completed' : ''}`;

        const top = document.createElement('div');
        top.className = 'mission-top';

        const titleEl = document.createElement('span');
        titleEl.className = 'mission-title';
        titleEl.textContent = m.title;

        const rightEl = document.createElement('span');
        rightEl.className = done ? 'mission-done-badge' : 'mission-reward';
        rightEl.textContent = done ? '✓ Completed' : `+${m.reward} 🪙`;

        top.appendChild(titleEl);
        top.appendChild(rightEl);

        const barWrap = document.createElement('div');
        barWrap.className = 'mission-bar-row';

        const barOuter = document.createElement('div');
        barOuter.className = 'mission-bar-outer';
        const barFill = document.createElement('div');
        barFill.className = 'mission-bar-fill';
        barFill.style.width = `${pct}%`;
        barOuter.appendChild(barFill);

        const countEl = document.createElement('span');
        countEl.className = 'mission-count';
        countEl.textContent = `${prog}/${m.target}`;

        barWrap.appendChild(barOuter);
        barWrap.appendChild(countEl);

        row.appendChild(top);
        row.appendChild(barWrap);
        list.appendChild(row);
    });
}

// ── Render Stickman Armory / Skins Shop ───────────────────────────────────────
function _renderArmory(profile) {
    const grid = document.getElementById('dash-armory-grid');
    const balEl = document.getElementById('armory-coin-balance');
    if (!grid) return;

    const totalCoins = profile?.totalCoins || 0;
    const unlocked = new Set(Array.isArray(profile?.unlockedSkins) ? profile.unlockedSkins : ['cyan']);
    unlocked.add('cyan');

    if (balEl) balEl.textContent = `${totalCoins.toLocaleString()} Coins`;
    grid.innerHTML = '';

    SKINS.forEach(skin => {
        const isUnlocked = unlocked.has(skin.id) || skin.cost === 0;
        const isEquipped = isUnlocked && _selectedSkin === skin.id;
        const canAfford = totalCoins >= skin.cost;

        const card = document.createElement('div');
        card.className = `skin-card glass-panel${isEquipped ? ' equipped' : ''}`;

        const swatch = document.createElement('div');
        swatch.className = 'skin-swatch';
        swatch.style.background = `radial-gradient(circle, ${skin.bodyDark} 25%, ${skin.glow} 100%)`;
        swatch.style.boxShadow = `0 0 14px ${skin.glow}`;

        const info = document.createElement('div');
        info.className = 'skin-info';
        const nameEl = document.createElement('div');
        nameEl.className = 'skin-name';
        nameEl.textContent = skin.name;
        const descEl = document.createElement('div');
        descEl.className = 'skin-desc';
        descEl.textContent = skin.desc;
        info.appendChild(nameEl);
        info.appendChild(descEl);

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = isEquipped ? 'secondary-btn skin-btn' : 'primary-btn skin-btn';

        if (isEquipped) {
            btn.textContent = '✓ Equipped';
            btn.disabled = true;
        } else if (isUnlocked) {
            btn.textContent = 'Equip';
            btn.addEventListener('click', async () => {
                _selectedSkin = skin.id;
                saveLocalSkinId(skin.id);
                if (_cachedProfile) _cachedProfile.selectedSkin = skin.id;
                _renderArmory(_cachedProfile);
                if (_user) await equipSkin(_user.uid, skin.id);
            });
        } else {
            btn.textContent = `Unlock (${skin.cost} 🪙)`;
            btn.disabled = !canAfford;
            btn.addEventListener('click', async () => {
                if (!_user || !canAfford) return;
                btn.disabled = true;
                btn.textContent = 'Unlocking…';
                try {
                    const res = await unlockAndEquipSkin(_user.uid, skin.id, skin.cost);
                    _selectedSkin = res.selectedSkin;
                    saveLocalSkinId(res.selectedSkin);
                    if (_cachedProfile) {
                        _cachedProfile.totalCoins = res.totalCoins;
                        _cachedProfile.unlockedSkins = res.unlockedSkins;
                        _cachedProfile.selectedSkin = res.selectedSkin;
                    }
                    _set('dash-total-coins', res.totalCoins > 0 ? res.totalCoins.toLocaleString() : '—');
                    _renderArmory(_cachedProfile);
                } catch (err) {
                    console.warn('[Armory] Unlock failed:', err.message);
                    _renderArmory(_cachedProfile);
                }
            });
        }

        card.appendChild(swatch);
        card.appendChild(info);
        card.appendChild(btn);
        grid.appendChild(card);
    });
}

function _escapeHtml(str) {
    return escapeHtml(str);
}

function _safeUrl(url) {
    return escapeHtml(safeUrl(url, ''));
}

function _openFriendProfileModal(profile) {
    const modal = document.getElementById('friend-profile-modal');
    const body = document.getElementById('fp-modal-body');
    if (!modal || !body || !profile) return;

    const achCount = Array.isArray(profile.achievements) ? profile.achievements.length : 0;
    const favWorld = WORLDS.find(w => w.id === profile.favouriteWorld)?.name || 'Earth Orbit';
    body.innerHTML = `
        <div class="fp-hero">
            <img class="fp-avatar" src="${_safeUrl(profile.photoURL || '')}" alt="Avatar" onerror="this.style.visibility='hidden'">
            <div>
                <div class="fp-name">${_escapeHtml(profile.displayName || 'Space Traveller')}</div>
                <div class="fp-id">${_escapeHtml(profile.friendId || 'SS-PLAYER')} · Lv.${profile.currentLevel || 1}</div>
            </div>
        </div>
        <div class="fp-stats-grid">
            <div class="stat-card glass-panel"><div class="stat-card-label">Total XP</div><div class="stat-card-value">${(profile.totalXP || 0).toLocaleString()}</div></div>
            <div class="stat-card glass-panel"><div class="stat-card-label">Games Played</div><div class="stat-card-value">${(profile.totalGames || 0).toLocaleString()}</div></div>
            <div class="stat-card glass-panel"><div class="stat-card-label">Completed</div><div class="stat-card-value">${(profile.totalCompletions || 0).toLocaleString()}</div></div>
            <div class="stat-card glass-panel"><div class="stat-card-label">Favourite World</div><div class="stat-card-value" style="font-size:0.85rem">${_escapeHtml(favWorld)}</div></div>
            <div class="stat-card glass-panel"><div class="stat-card-label">Best Classic</div><div class="stat-card-value">${(profile.bestClassicScore || 0).toLocaleString()}</div></div>
            <div class="stat-card glass-panel"><div class="stat-card-label">Best Time Attack</div><div class="stat-card-value">${(profile.bestTimeAttackScore || 0).toLocaleString()}</div></div>
            <div class="stat-card glass-panel"><div class="stat-card-label">Achievements</div><div class="stat-card-value">${achCount} / 12</div></div>
        </div>
    `;
    modal.classList.remove('hidden');
}

async function _renderFriendsPanel(list, heading) {
    if (!_user) return;
    list.innerHTML = '<div class="history-loading">Loading friends data…</div>';

    if (_friendsSubTab === 'leaderboard') {
        const modeId = document.getElementById('fr-mode-select')?.value || 'classic';
        const worldId = document.getElementById('fr-world-select')?.value || 'earth';
        const cfg = resolveGameConfig(worldId, modeId);
        if (heading) heading.textContent = `Friends Leaderboard — ${cfg.gameId}`;

        const rows = await fetchComparableFriendsLeaderboard(_user.uid, cfg.gameId);
        list.innerHTML = '';
        if (!rows.length) {
            list.innerHTML = `
                <div class="history-empty">
                    <p>No friends or comparable scores for <strong>${_escapeHtml(cfg.gameId)}</strong> yet.</p>
                    <p class="empty-sub">Play a run or add friends using their Friend ID!</p>
                </div>`;
            return;
        }
        const medals = ['🥇', '🥈', '🥉'];
        rows.forEach((entry, idx) => {
            const row = document.createElement('div');
            row.className = `lb-row glass-panel${entry.isSelf ? ' lb-self' : ''}`;
            row.innerHTML = `
                <div class="lb-rank">${idx < 3 ? medals[idx] : `#${idx + 1}`}</div>
                <div class="lb-name">
                    <span class="lb-name-text">${_escapeHtml(entry.displayName)}</span>
                    ${entry.isSelf ? '<span class="lb-you-badge">YOU</span>' : ''}
                </div>
                <div class="lb-stage">${entry.xpEarned} XP · ${entry.performanceRating}</div>
                <div class="lb-score">${entry.score.toLocaleString()}</div>
            `;
            list.appendChild(row);
        });
        return;
    }

    if (_friendsSubTab === 'friends') {
        if (heading) heading.textContent = 'My Friends';
        const friends = await fetchMyFriends(_user.uid);
        list.innerHTML = '';
        if (!friends.length) {
            list.innerHTML = '<div class="history-empty"><p>No friends connected yet. Search by Friend ID above!</p></div>';
            return;
        }
        friends.forEach(f => {
            const card = document.createElement('div');
            card.className = 'lb-row glass-panel friend-item-row';
            card.innerHTML = `
                <img class="fr-mini-avatar" src="${_safeUrl(f.photoURL || '')}" alt="" onerror="this.style.display='none'">
                <div class="lb-name" style="cursor:pointer;">
                    <span class="lb-name-text">${_escapeHtml(f.displayName || 'Space Traveller')}</span>
                    <span class="lb-stage" style="margin-left:6px;">${_escapeHtml(f.friendId || '')} · Lv.${f.currentLevel || 1}</span>
                </div>
                <button class="secondary-btn lb-refresh-btn fr-view-btn" type="button">Profile</button>
                <button class="secondary-btn lb-refresh-btn fr-remove-btn" type="button">Remove</button>
            `;
            card.querySelector('.fr-view-btn')?.addEventListener('click', () => _openFriendProfileModal(f));
            card.querySelector('.fr-remove-btn')?.addEventListener('click', async (ev) => {
                ev.currentTarget.disabled = true;
                await removeFriend(_user.uid, f.uid);
                _loadLeaderboard();
            });
            list.appendChild(card);
        });
        return;
    }

    const { received, sent } = await fetchFriendRequests(_user.uid);
    list.innerHTML = '';

    if (_friendsSubTab === 'received') {
        if (heading) heading.textContent = `Received Requests (${received.length})`;
        if (!received.length) {
            list.innerHTML = '<div class="history-empty"><p>No pending friend requests.</p></div>';
            return;
        }
        received.forEach(req => {
            const row = document.createElement('div');
            row.className = 'lb-row glass-panel';
            row.innerHTML = `
                <div class="lb-name">
                    <span class="lb-name-text">${_escapeHtml(req.senderName)}</span>
                    <span class="lb-stage" style="margin-left:6px;">${_escapeHtml(req.senderFriendId || '')}</span>
                </div>
                <button class="primary-btn claim-reward-btn fr-acc-btn" type="button">Accept</button>
                <button class="secondary-btn lb-refresh-btn fr-dec-btn" type="button">Decline</button>
            `;
            row.querySelector('.fr-acc-btn')?.addEventListener('click', async (ev) => {
                ev.currentTarget.disabled = true;
                await acceptFriendRequest(req);
                const msgEl = document.getElementById('friend-add-msg');
                if (msgEl) { msgEl.style.color = '#34d399'; msgEl.textContent = `You are now connected with ${req.senderName}!`; }
                _loadLeaderboard();
            });
            row.querySelector('.fr-dec-btn')?.addEventListener('click', async (ev) => {
                ev.currentTarget.disabled = true;
                await declineFriendRequest(req.requestId);
                _loadLeaderboard();
            });
            list.appendChild(row);
        });
        return;
    }

    if (_friendsSubTab === 'sent') {
        if (heading) heading.textContent = `Sent Requests (${sent.length})`;
        if (!sent.length) {
            list.innerHTML = '<div class="history-empty"><p>No sent friend requests.</p></div>';
            return;
        }
        sent.forEach(req => {
            const row = document.createElement('div');
            row.className = 'lb-row glass-panel';
            const statusText = req.status.charAt(0).toUpperCase() + req.status.slice(1);
            row.innerHTML = `
                <div class="lb-name">
                    <span class="lb-name-text">${_escapeHtml(req.receiverName)}</span>
                    <span class="lb-stage" style="margin-left:6px;">${statusText}</span>
                </div>
                ${req.status === 'pending' ? '<button class="secondary-btn lb-refresh-btn fr-cancel-btn" type="button">Cancel</button>' : ''}
            `;
            row.querySelector('.fr-cancel-btn')?.addEventListener('click', async (ev) => {
                ev.currentTarget.disabled = true;
                await cancelFriendRequest(req.requestId);
                _loadLeaderboard();
            });
            list.appendChild(row);
        });
    }
}

// ── Load Top 20 Leaderboard (Per Mode / Daily Seed / Friends) ─────────────────
async function _loadLeaderboard() {
    const list = document.getElementById('dash-leaderboard-list');
    const heading = document.getElementById('dash-lb-heading');
    const modeLabels = {
        classic: 'Classic',
        time_attack: 'Time Attack',
        challenge: 'Challenge',
        daily_seed: `Daily Seed (${getTodaySeedKey()})`,
        friends: 'Friends'
    };
    if (heading) {
        heading.textContent = _lbMode === 'friends'
            ? 'Friends Leaderboard'
            : _lbMode === 'challenge'
                ? 'Global Leaderboard — Challenge (Top 20 · Coins)'
                : `Global Leaderboard — ${modeLabels[_lbMode] || 'Classic'} (Top 20)`;
    }
    if (!list) return;
    list.innerHTML = '<div class="history-loading">Loading leaderboard…</div>';

    try {
        if (_lbMode === 'friends') {
            await _renderFriendsPanel(list, heading);
            return;
        }
        let entries = [];
        if (_lbMode === 'daily_seed') {
            entries = await fetchDailySeedLeaderboard(getTodaySeedKey(), 20);
        } else {
            entries = await fetchLeaderboard(20, _lbMode);
        }
        list.innerHTML = '';

        if (!entries.length) {
            const emptyMsg = _lbMode === 'challenge'
                ? 'Coin-based Challenge rankings are live! Complete a Challenge run to record your coin total and claim #1.'
                : 'No leaderboard scores yet — be the first to set a record!';
            list.innerHTML = `
                <div class="history-empty">
                    <div class="empty-icon">🏆</div>
                    <p>${emptyMsg}</p>
                </div>`;
            return;
        }

        const medals = ['🥇', '🥈', '🥉'];
        entries.forEach((entry, index) => {
            const isSelf = _user && entry.uid === _user.uid;
            const row = document.createElement('div');
            row.className = `lb-row glass-panel${isSelf ? ' lb-self' : ''}`;

            const rankEl = document.createElement('div');
            rankEl.className = 'lb-rank';
            rankEl.textContent = index < 3 ? medals[index] : `#${index + 1}`;

            const nameEl = document.createElement('div');
            nameEl.className = 'lb-name';
            const nameText = document.createElement('span');
            nameText.className = 'lb-name-text';
            nameText.textContent = entry.displayName || 'Space Traveller';
            nameEl.appendChild(nameText);
            if (isSelf) {
                const badge = document.createElement('span');
                badge.className = 'lb-you-badge';
                badge.textContent = 'YOU';
                nameEl.appendChild(badge);
            }

            const stageEl = document.createElement('div');
            stageEl.className = 'lb-stage';
            stageEl.textContent = `Stage ${entry.highestStage || 1}`;

            const scoreEl = document.createElement('div');
            scoreEl.className = 'lb-score highlight-gold';
            if (_lbMode === 'challenge') {
                const isCoinRanked = entry.rankingMetric === 'coins' && typeof entry.bestCoins === 'number';
                scoreEl.textContent = isCoinRanked
                    ? `${(entry.bestCoins || 0).toLocaleString()} coins`
                    : `Legacy (${(entry.bestScore || 0).toLocaleString()} pts)`;
            } else {
                scoreEl.textContent = `${(entry.bestScore || 0).toLocaleString()} pts`;
            }

            row.appendChild(rankEl);
            row.appendChild(nameEl);
            row.appendChild(stageEl);
            row.appendChild(scoreEl);
            list.appendChild(row);
        });
    } catch (err) {
        console.error('[Dashboard] Failed to load leaderboard:', err);
        list.innerHTML = '<div class="history-empty">Failed to load leaderboard. Check Firestore rules.</div>';
    }
}

// ── Load history ──────────────────────────────────────────────────────────────
let _historyLoaded = false;

async function _loadHistory(reset = true) {
    if (reset) {
        _lastRunDoc    = null;
        _hasMore       = false;
        _historyLoaded = false;
        const list = document.getElementById('dash-history-list');
        if (list) list.innerHTML = '<div class="history-loading">Loading…</div>';
    }

    try {
        const { runs, lastDoc, hasMore } = await fetchRecentRuns(_user.uid, 10, reset ? null : _lastRunDoc);
        _lastRunDoc    = lastDoc;
        _hasMore       = hasMore;
        _historyLoaded = true;

        const list    = document.getElementById('dash-history-list');
        const moreBtn = document.getElementById('dash-load-more');

        if (reset) list.innerHTML = '';

        if (runs.length === 0 && reset) {
            list.innerHTML = `
                <div class="history-empty">
                    <div class="empty-icon">🌌</div>
                    <p>No games yet — start your first run!</p>
                </div>`;
        } else {
            runs.forEach((run, i) => {
                const row = document.createElement('div');
                row.className = 'history-row glass-panel';
                const date = run.playedAt?.toDate
                    ? _fmtDate(run.playedAt.toDate())
                    : '—';
                row.innerHTML = `
                    <div class="hr-left">
                        <span class="hr-date">${date}</span>
                        <span class="hr-stage">Stage ${run.highestStageReached || 1}: ${run.highestStageName || '—'}</span>
                    </div>
                    <div class="hr-right">
                        <span class="hr-score highlight-gold">${(run.score || 0).toLocaleString()} pts</span>
                        <span class="hr-coins">🪙 ${run.coinsCollected || 0}</span>
                        <span class="hr-time">⏱ ${_fmtTime(run.survivalTime || 0)}</span>
                    </div>
                `;
                list.appendChild(row);
            });
        }

        if (moreBtn) {
            moreBtn.classList.toggle('hidden', !hasMore);
        }
    } catch (err) {
        console.error('[Dashboard] Failed to load history:', err);
        const list = document.getElementById('dash-history-list');
        if (list) list.innerHTML = '<div class="history-empty">Failed to load history.</div>';
    }
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function _localDateKey(d = new Date()) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

async function _loadGameWiseStats() {
    if (!_user) return;
    const modeSel = document.getElementById('perf-mode-select');
    const worldSel = document.getElementById('perf-world-select');
    const modeId = modeSel?.value || 'classic';
    const worldId = worldSel?.value || 'earth';
    const cfg = resolveGameConfig(worldId, modeId);

    try {
        const gs = await fetchGameStats(_user.uid, cfg.gameId);
        const attempts = gs?.totalAttempts || 0;
        const completions = gs?.totalCompletions || 0;
        const best = gs?.bestScore || 0;
        const avg = attempts > 0 ? Math.round((gs?.totalScore || 0) / attempts) : 0;
        const rate = attempts > 0 ? `${Math.round((completions / attempts) * 100)}%` : '0%';
        const coins = gs?.totalCoinsCollected || 0;
        const rating = gs?.bestPerformanceRating || '—';

        _set('perf-attempts', attempts.toLocaleString());
        _set('perf-best', best.toLocaleString());
        _set('perf-avg', avg.toLocaleString());
        _set('perf-rate', rate);
        _set('perf-coins', coins.toLocaleString());
        _set('perf-rating', rating);
    } catch (err) {
        console.warn('[Dashboard] Game-wise stats load failed:', err.message);
    }
}

async function _renderCommunityGoal() {
    const data = await fetchCommunityGoal();
    const fillEl = document.getElementById('dash-community-fill');
    const countEl = document.getElementById('dash-community-count');
    const runsEl = document.getElementById('dash-community-runs');
    const pct = Math.min(100, Math.round((data.totalCoins / data.targetCoins) * 100));
    if (fillEl) fillEl.style.width = `${pct}%`;
    if (countEl) countEl.textContent = `${data.totalCoins.toLocaleString()} / ${data.targetCoins.toLocaleString()}`;
    if (runsEl) runsEl.textContent = `${data.totalRuns.toLocaleString()} Runs`;
}

function _renderDailyRewards(profile) {
    const calEl = document.getElementById('dash-reward-calendar');
    const btnEl = document.getElementById('dash-claim-reward-btn');
    if (!calEl) return;

    const now = new Date();
    const today = _localDateKey(now);
    const yesterday = _localDateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
    const state = normalizeDailyRewardState(profile?.dailyRewardState, today, yesterday);

    calEl.innerHTML = '';
    DAILY_REWARDS.forEach(item => {
        const isClaimed = item.day <= state.streakDay && (state.claimedToday || item.day < state.nextDay);
        const isToday = !state.claimedToday && item.day === state.nextDay;
        const tile = document.createElement('div');
        tile.className = `reward-day${isClaimed ? ' claimed' : ''}${isToday ? ' ready' : ''}`;
        tile.innerHTML = `<span class="rd-day">Day ${item.day}</span><span class="rd-val">${item.label}</span>`;
        calEl.appendChild(tile);
    });

    if (btnEl) {
        btnEl.disabled = state.claimedToday;
        btnEl.textContent = state.claimedToday ? 'Claimed Today' : `Claim Day ${state.nextDay}`;
        btnEl.onclick = async () => {
            if (!_user || state.claimedToday) return;
            btnEl.disabled = true;
            btnEl.textContent = 'Claiming…';
            try {
                const res = await claimDailyReward(_user.uid);
                if (_cachedProfile) {
                    _cachedProfile.totalCoins = res.totalCoins;
                    _cachedProfile.totalGems = res.totalGems;
                    _cachedProfile.dailyRewardState = res.dailyRewardState;
                }
                _totalGems = res.totalGems;
                _set('dash-total-coins', res.totalCoins > 0 ? res.totalCoins.toLocaleString() : '—');
                _set('dash-total-gems', _totalGems.toLocaleString());
                _renderDailyRewards(_cachedProfile);
                _renderArmory(_cachedProfile);
                _renderAbilities(_cachedProfile);
            } catch (err) {
                console.warn('[Rewards] Claim failed:', err.message);
                _renderDailyRewards(_cachedProfile);
            }
        };
    }
}

function _renderWeeklyMissions(profile) {
    const list = document.getElementById('dash-weekly-list');
    if (!list) return;
    const state = normalizeWeeklyMissions(profile?.weeklyMissions, getIsoWeekKey());
    list.innerHTML = '';

    WEEKLY_MISSION_DEFS.forEach(m => {
        const prog = state.progress[m.id] || 0;
        const done = Boolean(state.completed[m.id]);
        const pct = Math.min(100, Math.round((prog / m.target) * 100));

        const row = document.createElement('div');
        row.className = `mission-row${done ? ' done' : ''}`;

        const top = document.createElement('div');
        top.className = 'mission-top';
        const titleEl = document.createElement('span');
        titleEl.className = 'mission-title';
        titleEl.textContent = m.title;
        const rewardEl = document.createElement('span');
        rewardEl.className = done ? 'mission-badge-done' : 'mission-reward';
        rewardEl.textContent = done ? '✓ Completed' : `+${m.rewardCoins} 🪙 +${m.rewardGems} 💎`;
        top.appendChild(titleEl);
        top.appendChild(rewardEl);

        const barWrap = document.createElement('div');
        barWrap.className = 'mission-bar-row';
        const barOuter = document.createElement('div');
        barOuter.className = 'mission-bar-outer';
        const barFill = document.createElement('div');
        barFill.className = 'mission-bar-fill';
        barFill.style.width = `${pct}%`;
        barOuter.appendChild(barFill);

        const countEl = document.createElement('span');
        countEl.className = 'mission-count';
        countEl.textContent = `${prog}/${m.target}`;
        barWrap.appendChild(barOuter);
        barWrap.appendChild(countEl);

        row.appendChild(top);
        row.appendChild(barWrap);
        list.appendChild(row);
    });
}

function _renderAchievements(profile) {
    const grid = document.getElementById('dash-achievements-grid');
    const countEl = document.getElementById('dash-ach-count');
    if (!grid) return;

    const unlocked = new Set(Array.isArray(profile?.unlockedAchievements) ? profile.unlockedAchievements : []);
    if (countEl) countEl.textContent = `${unlocked.size} / ${ACHIEVEMENTS.length}`;
    grid.innerHTML = '';

    ACHIEVEMENTS.forEach(ach => {
        const done = unlocked.has(ach.id);
        const card = document.createElement('div');
        card.className = `ach-card glass-panel${done ? ' unlocked' : ''}`;

        const top = document.createElement('div');
        top.className = 'ach-top';
        top.innerHTML = `<span class="ach-title">${ach.title}</span><span class="ach-status">${done ? '✓ Unlocked' : `+${ach.rewardCoins}🪙${ach.rewardGems ? ` +${ach.rewardGems}💎` : ''}`}</span>`;

        const desc = document.createElement('div');
        desc.className = 'ach-desc';
        desc.textContent = ach.desc;

        card.appendChild(top);
        card.appendChild(desc);
        grid.appendChild(card);
    });
}

function _renderAbilities(profile) {
    const grid = document.getElementById('dash-abilities-grid');
    if (!grid) return;

    const totalCoins = profile?.totalCoins || 0;
    const unlocked = new Set(Array.isArray(profile?.unlockedAbilities) ? profile.unlockedAbilities : ['dash']);
    unlocked.add('dash');
    grid.innerHTML = '';

    ABILITIES.forEach(ab => {
        const isUnlocked = unlocked.has(ab.id) || ab.cost === 0;
        const isEquipped = isUnlocked && _selectedAbility === ab.id;
        const canAfford = totalCoins >= ab.cost;

        const card = document.createElement('div');
        card.className = `skin-card glass-panel${isEquipped ? ' equipped' : ''}`;

        const info = document.createElement('div');
        info.className = 'skin-info';
        const nameEl = document.createElement('div');
        nameEl.className = 'skin-name';
        nameEl.textContent = ab.name;
        const descEl = document.createElement('div');
        descEl.className = 'skin-desc';
        descEl.textContent = ab.desc;
        info.appendChild(nameEl);
        info.appendChild(descEl);

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = isEquipped ? 'secondary-btn skin-btn' : 'primary-btn skin-btn';

        if (isEquipped) {
            btn.textContent = '✓ Equipped';
            btn.disabled = true;
        } else if (isUnlocked) {
            btn.textContent = 'Equip';
            btn.addEventListener('click', async () => {
                _selectedAbility = ab.id;
                saveLocalAbilityId(ab.id);
                if (_cachedProfile) _cachedProfile.selectedAbility = ab.id;
                _renderAbilities(_cachedProfile);
                if (_user) await equipAbility(_user.uid, ab.id);
            });
        } else {
            btn.textContent = `Unlock (${ab.cost} 🪙)`;
            btn.disabled = !canAfford;
            btn.addEventListener('click', async () => {
                if (!_user || !canAfford) return;
                btn.disabled = true;
                btn.textContent = 'Unlocking…';
                try {
                    const res = await unlockAndEquipAbility(_user.uid, ab.id, ab.cost);
                    _selectedAbility = res.selectedAbility;
                    saveLocalAbilityId(res.selectedAbility);
                    if (_cachedProfile) {
                        _cachedProfile.totalCoins = res.totalCoins;
                        _cachedProfile.unlockedAbilities = res.unlockedAbilities;
                        _cachedProfile.selectedAbility = res.selectedAbility;
                    }
                    _set('dash-total-coins', res.totalCoins > 0 ? res.totalCoins.toLocaleString() : '—');
                    _renderArmory(_cachedProfile);
                    _renderAbilities(_cachedProfile);
                } catch (err) {
                    console.warn('[Abilities] Unlock failed:', err.message);
                    _renderAbilities(_cachedProfile);
                }
            });
        }

        card.appendChild(info);
        card.appendChild(btn);
        grid.appendChild(card);
    });
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function _set(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
}

function _fmtTime(seconds) {
    const h  = Math.floor(seconds / 3600);
    const m  = Math.floor((seconds % 3600) / 60);
    const s  = Math.floor(seconds % 60);
    if (h > 0) return `${h}h ${m}m ${s}s`;
    if (m > 0) return `${m}m ${s}s`;
    return `${s}s`;
}

function _fmtDate(date) {
    return new Intl.DateTimeFormat('en-IN', {
        day:   '2-digit',
        month: 'short',
        year:  'numeric',
        hour:  '2-digit',
        minute:'2-digit'
    }).format(date);
}
