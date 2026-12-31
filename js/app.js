/* -------------------------------------------------------------
   SHOOTING STARS - App Orchestrator
   Top-level controller that manages authentication state and
   wires together: Login Screen → Dashboard → Game → Dashboard.
   The game engine is not instantiated until the user authenticates.
   ------------------------------------------------------------- */

import { initAuth, onAuthChange, getCurrentUser } from './auth.js';
import { migrateLocalScore }                       from './db.js';
import { showLoginScreen, hideLoginScreen }        from './login.js';
import { showDashboard, hideDashboard,
         setStartGameCallback, setRetrySaveCallback, refreshDashboardAfterGame,
         showPostGameResult, updatePostGameSave,
         getActiveWorldId, getActiveModeId, getActiveStreak, getActiveGems, getActiveSkinId,
         getActiveAbilityId, getOwnedArtifacts } from './dashboard.js';
import { GameEngine }                              from './game.js';
import { CONFIG }                                  from './config.js';
import { initTheme }                               from './theme.js';
import { sound }                                   from './audio.js';
import { applySettingsToDOM }                      from './settings.js';
import { WORLDS, getWorldById }                    from './worlds.js';
import { GAME_MODES, getModeById }                 from './modes.js';

let _gameEngine = null;
let _gameVisible = false;

/**
 * Strictly localhost-only dev preview detector (`?devWorld=<id>&devMode=<id>`).
 * Allows testing any of the 5 worlds locally without Firebase Auth, unlock
 * gates, or Cloudflare Worker deployment. Never activates on deployed hosts.
 */
function _getLocalDevPreviewParams() {
    try {
        const host = window.location.hostname;
        if (host !== 'localhost' && host !== '127.0.0.1') return null;
        const params = new URLSearchParams(window.location.search);
        const worldParam = params.get('devWorld');
        if (!worldParam) return null;
        const world = WORLDS.find(w => w.id === worldParam.toLowerCase());
        if (!world) return null;
        const modeParam = (params.get('devMode') || 'classic').toLowerCase();
        const mode = GAME_MODES.find(m => m.id === modeParam) || GAME_MODES[0];
        return { worldId: world.id, modeId: mode.id };
    } catch {
        return null;
    }
}

function _bootLocalDevPreview(preview) {
    hideLoginScreen();
    _showGame();

    const startPreviewRun = (worldId, modeId = 'classic') => {
        const w = getWorldById(worldId);
        const m = getModeById(modeId);
        _gameEngine.startGame({
            worldId: w.id,
            modeId: m.id,
            currentStreak: 0,
            totalGems: 0,
            skinId: 'cyan',
            abilityId: 'dash',
            ownedArtifacts: [],
            forceTutorial: false
        });
        console.info(`[DevPreview] Launched world="${w.id}" (${w.name}) mode="${m.id}" (cloud save disabled)`);
    };

    _gameEngine = new GameEngine({
        localDevPreview: true,
        onReturnToDashboard: () => {
            // In local preview without auth, return restarts the active world cleanly.
            startPreviewRun(_gameEngine.activeWorld.id, _gameEngine.activeMode.id);
        }
    });
    _gameEngine.startLoop();
    startPreviewRun(preview.worldId, preview.modeId);

    window.__ssDevPreview = {
        loadWorld: (worldId, modeId = preview.modeId) => startPreviewRun(worldId, modeId),
        listWorlds: () => WORLDS.map(w => w.id),
        getActive: () => ({ worldId: _gameEngine.activeWorld.id, modeId: _gameEngine.activeMode.id }),
        triggerAsteroid: () => {
            if (_gameEngine.activeWorld?.id !== 'moon') return false;
            return _gameEngine.moonEvents.triggerAsteroidNow();
        },
        triggerAbsorption: (craterX) => {
            if (_gameEngine.activeWorld?.id !== 'moon') return false;
            return _gameEngine.moonEvents.forcePreviewAbsorption(craterX);
        },
        triggerPlasma: (crackX) => {
            if (_gameEngine.activeWorld?.id !== 'moon') return false;
            return _gameEngine.moonEvents.forcePreviewPlasma(crackX);
        },
        getAsteroidPhase: () => _gameEngine.moonEvents?.asteroid?.phase || 'idle',
        getMoonEventState: () => _gameEngine.moonEvents?.stateSnapshot || null,
        triggerPopali: (eventType = null, slotId = null) => {
            if (!_gameEngine.popali?.enabled) return false;
            return _gameEngine.popali.forcePreviewAppearance(eventType, slotId, {
                player: _gameEngine.player,
                energyPct: _gameEngine.energy.energy,
                bossActive: _gameEngine.boss.active,
                boss: _gameEngine.boss.boss,
                hazards: _gameEngine.difficulty.hazards,
                warnings: _gameEngine.difficulty.warnings
            });
        },
        getPopaliState: () => _gameEngine.popali?.getStateSnapshot() || null,
        getAntiCampingState: () => _gameEngine.antiCamping?.getStateSnapshot() || null
    };
}

// ── Boot ──────────────────────────────────────────────────────────────────────
export async function bootApp() {
    initTheme();
    applySettingsToDOM();
    sound.syncMuteUI();

    // Start ambient cosmic soundtrack gently on first user interaction
    const unlockAudio = () => sound.ensureAudioContext();
    window.addEventListener('pointerdown', unlockAudio, { once: true });
    window.addEventListener('keydown', unlockAudio, { once: true });

    if ('ontouchstart' in window || navigator.maxTouchPoints > 0) {
        document.body.classList.add('has-touch');
    }

    // Strictly localhost-only world dev preview (`?devWorld=earth|moon|mars|cyber|abyss`)
    const devPreview = _getLocalDevPreviewParams();
    if (devPreview) {
        _bootLocalDevPreview(devPreview);
        return;
    }

    // Show the login screen immediately while Firebase resolves auth state
    showLoginScreen();

    // Set callbacks so dashboard Start & Retry Save know what to do
    setStartGameCallback(_startGame);
    setRetrySaveCallback(() => {
        if (_gameEngine?._lastRunPayload) {
            _gameEngine._persistRun(_gameEngine._lastRunPayload);
        }
    });

    // Wire the "Dashboard" button on the game-over overlay
    _bindDashboardBtn();

    // Register auth-state handler before initAuth fires
    onAuthChange(_handleAuthChange);

    // Kick off auth listener + redirect-result handling
    await initAuth();
}

// ── Auth state handler ────────────────────────────────────────────────────────
async function _handleAuthChange(user) {
    if (user) {
        // ── Authenticated ────────────────────────────────────────────────────
        hideLoginScreen();
        _hideGame();

        // One-time migration of localStorage high score (safe; won't repeat)
        await migrateLocalScore(user.uid, CONFIG.STORAGE_KEY);

        // If game is active (player returned from game), refresh dashboard
        if (_gameEngine) {
            await refreshDashboardAfterGame();
        }

        await showDashboard(user);
    } else {
        // ── Not authenticated ────────────────────────────────────────────────
        hideDashboard();
        _hideGame();
        showLoginScreen();
    }
}

// ── Start Game ────────────────────────────────────────────────────────────────
function _startGame(extraOpts = {}) {
    const user = getCurrentUser();
    if (!user) {
        // Should never happen (button is only shown when authenticated)
        console.error('[App] startGame called without an authenticated user');
        return;
    }

    hideDashboard();
    _showGame();

    if (!_gameEngine) {
        // First run: create the engine once and start its loop
        _gameEngine = new GameEngine({
            onGameOver: _onGameOver,
            onReturnToDashboard: returnToDashboard,
            onShowResult: (payload) => {
                _hideGame();
                const u = getCurrentUser();
                if (u) {
                    showDashboard(u, { initialRoute: 'result' });
                    showPostGameResult(payload);
                }
            },
            onResultSaveUpdate: (update) => {
                updatePostGameSave(update);
            }
        });
        _gameEngine.startLoop();
    }
    // Launch directly into gameplay for a streamlined flow
    _gameEngine.startGame({
        worldId:        getActiveWorldId(),
        modeId:         getActiveModeId(),
        currentStreak:  getActiveStreak(),
        totalGems:      getActiveGems(),
        skinId:         getActiveSkinId(),
        abilityId:      getActiveAbilityId(),
        ownedArtifacts: getOwnedArtifacts(),
        forceTutorial:  Boolean(extraOpts?.forceTutorial)
    });
}

// ── Game-over hook ────────────────────────────────────────────────────────────
/**
 * Called by the GameEngine after the game-over screen has been shown.
 * Saves the result to Firestore and refreshes dashboard in the background.
 */
async function _onGameOver(result) {
    const user = getCurrentUser();
    if (!user) return; // paranoia guard

    // Save is handled inside game.js — we just trigger a dashboard refresh
    // after the stats are written so the user sees up-to-date numbers
    // when they navigate back to the dashboard.
    // (game.js calls saveGameRun; we call refresh here after a short delay)
    setTimeout(async () => {
        try {
            await refreshDashboardAfterGame();
        } catch (e) {
            console.warn('[App] Dashboard refresh after game failed:', e.message);
        }
    }, 1500);
}

// ── Game container visibility ─────────────────────────────────────────────────
function _showGame() {
    document.body.classList.add('game-active');
    const gc = document.getElementById('game-container');
    if (gc) {
        gc.style.display = '';
        gc.classList.remove('hidden');
    }
    _gameVisible = true;
}

function _hideGame() {
    document.body.classList.remove('game-active');
    const gc = document.getElementById('game-container');
    if (gc) {
        gc.style.display = 'none';
    }
    _gameVisible = false;
}

// ── Wire the "📊 DASHBOARD" button on the game-over screen ───────────────────
function _bindDashboardBtn() {
    const btn = document.getElementById('dashboard-btn');
    if (!btn) return;
    btn.addEventListener('click', () => {
        _hideGame();
        const user = getCurrentUser();
        if (user) showDashboard(user);
    });
}

// ── Expose global hook for the game's "Back to Dashboard" button ──────────────
export function returnToDashboard() {
    _hideGame();
    const user = getCurrentUser();
    if (user) showDashboard(user);
}
