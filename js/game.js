/* -------------------------------------------------------------
   SHOOTING STARS - Main Game Engine
   Loop orchestration, input handling, collision resolution,
   responsive scaling, and state machine management.
   Integrates: energy system, shield protection, floating platforms,
   coin system with analytics, funny sounds.

   Firebase upgrade: accepts optional { onGameOver } option so the
   app orchestrator can save stats after each run.  Game mechanics
   are 100% unchanged.
   ------------------------------------------------------------- */

import { CONFIG } from './config.js';
import { sound } from './audio.js';
import { ParticleSystem } from './particles.js';
import { Player } from './player.js';
import { PlatformManager } from './platform.js';
import { FloatingPlatformManager } from './floatingPlatforms.js';
import { DifficultyManager } from './difficulty.js';
import { UIManager } from './ui.js';
import { CoinManager } from './coins.js';
import { EnergyManager } from './energy.js';
import { RageBaitCoinManager } from './rageBaitCoin.js';
import { SpaceBackground } from './spaceBackground.js';
import { saveGameRun, USE_TRUSTED_BACKEND, startTrustedGameSession } from './db.js';
import { getCurrentUser } from './auth.js';
import { toggleTheme } from './theme.js';
import { PowerUpManager } from './powerups.js';
import { GemManager } from './gems.js';
import { getWorldById, getSavedWorldId } from './worlds.js';
import { getSavedSkinId } from './skins.js';
import { TutorialManager } from './tutorial.js';
import { BossManager } from './boss.js';
import { getModeById, getSavedModeId } from './modes.js';
import { loadSettings, saveSettings, applySettingsToDOM } from './settings.js';
import { FloatingText } from './coins.js';
import { ArtifactManager } from './artifacts.js';
import { getAbilityById, getSavedAbilityId } from './abilities.js';
import { GhostManager, loadLocalBestGhost, saveLocalBestGhost } from './ghost.js';
import { createSeededRng, getTodaySeedKey } from './seed.js';
import { DragonAttackManager } from './dragonAttack.js';
import { SpaceExpeditionMode, isExpeditionMode } from './spaceExpedition.js';
import { MoonEventCoordinator } from './worlds/moonBase/eventCoordinator.js';
import { PopaliController } from './characters/popali/controller.js';
import { PopaliRenderer } from './characters/popali/renderer.js';
import { AdaptiveAntiCampingController } from './characters/popali/antiCamping.js';
import { isPopaliWorldEnabled } from './characters/popali/dialogue.js';

export const GAME_STATE = {
    MENU: 0,
    INTRO: 1,
    PLAYING: 2,
    GAMEOVER: 3,
    REVIVE: 4,
    EXPEDITION: 5
};

export class GameEngine {
    /**
     * @param {{ onGameOver?: function }} [options]
     */
    constructor(options = {}) {
        this._onGameOverCb = options.onGameOver || null;
        this._onReturnToDashboardCb = options.onReturnToDashboard || null;
        this._onShowResultCb = options.onShowResult || null;
        this._onResultSaveUpdateCb = options.onResultSaveUpdate || null;
        this._localDevPreview = Boolean(options.localDevPreview);

        this.canvas = document.getElementById('gameCanvas');
        this.ctx = this.canvas.getContext('2d');
        this.container = document.getElementById('game-container');

        this.state = GAME_STATE.MENU;

        // Subsystem instances
        this.particles = new ParticleSystem();
        this.player = new Player();
        this.platform = new PlatformManager();
        this.floatingPlatforms = new FloatingPlatformManager();
        this.difficulty = new DifficultyManager();
        this.ui = new UIManager(sound);
        this.coins = new CoinManager();
        this.energy = new EnergyManager();
        this.rageBait = new RageBaitCoinManager();
        this.powerUps = new PowerUpManager();
        this.gems = new GemManager();
        this.boss = new BossManager();
        this.artifacts = new ArtifactManager();
        this.ghost = new GhostManager();
        this.expedition = new SpaceExpeditionMode();
        this.dragons = new DragonAttackManager();
        this.moonEvents = new MoonEventCoordinator();
        this.popali = new PopaliController();
        this.popaliRenderer = new PopaliRenderer();
        this.antiCamping = new AdaptiveAntiCampingController();
        this._challengeExtraSpawnTimer = 0;
        this.spaceBackground = new SpaceBackground(CONFIG.CANVAS_WIDTH, CONFIG.CANVAS_HEIGHT);

        this.settings = loadSettings();
        applySettingsToDOM(this.settings);
        this.particles.setPerfMode(this.settings.performanceMode);

        this.activeWorld = getWorldById(getSavedWorldId());
        this.activeMode = getModeById(getSavedModeId());
        this.activeSkinId = getSavedSkinId();
        this.activeAbilityId = getSavedAbilityId();
        this.ownedArtifacts = [];
        this.dashCooldown = 0;
        this.dashActiveTimer = 0;
        this.streakBonusMult = 1.0;
        this.windTimer = 0;
        this.timeAttackRemaining = null;
        this.comboCount = 0;
        this.comboTimer = 0;
        this.maxCombo = 0;
        this.nearMissCount = 0;
        this.floatingTexts = [];
        this._lastRunPayload = null;
        this._lastRunOptions = {};
        this._currentRunId = null;
        this._currentRunStartedAt = null;
        this.availableGems = 0;
        this.gemsSpentThisRun = 0;
        this.revivesUsed = 0;
        this.reviveTimer = 0;
        this.pendingDeathReason = '';
        this.reviveOverlay = document.getElementById('revive-overlay');

        this.cameraOffset = 0;
        this.introTimer = 0;
        this.introDuration = 4;
        this.rocketY = CONFIG.CANVAS_HEIGHT;
        this.rocketSpeed = 250;

        // Input State
        this.keys = {
            left: false,
            right: false,
            jump: false,
            down: false
        };

        // Score tracking
        this.score = 0;
        this.lastFrameTime = 0;
        this.deathCause = "";

        // Pause state
        this.isPaused = false;
        this.tutorialPaused = false;
        this.pauseOverlay = document.getElementById('pause-overlay');
        this.touchControls = document.getElementById('touch-controls');
        this._touchReleaseHandlers = [];
        this._historyGuardActive = false;

        this.tutorial = new TutorialManager({
            onPauseChange: (paused) => {
                this.tutorialPaused = paused;
                if (paused) this._clearTouchInputs();
            },
            isTouchDevice: () => this._isTouchDevice()
        });

        // Screen shake (visual juice)
        this.shakeTimer = 0;
        this.shakeIntensity = 0;

        // Prevent duplicate game-run saves
        this._runSaved = false;

        const lowPerf = Boolean(this.settings?.performanceMode || this._isTouchDevice());
        window.__ssLowPerf = lowPerf;
        this.particles.setPerfMode(lowPerf);
        this.initCanvasScale();
        this.bindEvents();
        this._bindSettingsControls();
        this._bindTouchControls();
        this._bindBackGuard();
        this._bindRotateHint();
        sound.syncMuteUI();
        this.ui.hideAllOverlays();
    }

    initCanvasScale() {
        const resize = () => {
            const vw = window.innerWidth;
            const vh = window.innerHeight;
            const scale = Math.min(1, vw / CONFIG.CANVAS_WIDTH, vh / CONFIG.CANVAS_HEIGHT);
            const lowPerf = Boolean(this.settings?.performanceMode || this._isTouchDevice());
            window.__ssLowPerf = lowPerf;
            const maxDpr = lowPerf ? 1.25 : 2;
            const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);

            this.container.style.width = `${CONFIG.CANVAS_WIDTH * scale}px`;
            this.container.style.height = `${CONFIG.CANVAS_HEIGHT * scale}px`;
            this.canvas.style.width = `${CONFIG.CANVAS_WIDTH * scale}px`;
            this.canvas.style.height = `${CONFIG.CANVAS_HEIGHT * scale}px`;
            this.canvas.width = CONFIG.CANVAS_WIDTH * dpr;
            this.canvas.height = CONFIG.CANVAS_HEIGHT * dpr;
            this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        };
        this._resizeCanvas = resize;
        window.addEventListener('resize', resize);
        window.addEventListener('orientationchange', () => setTimeout(resize, 120));
        document.addEventListener('fullscreenchange', resize);
        document.addEventListener('webkitfullscreenchange', resize);
        resize();
    }

    bindEvents() {
        window.addEventListener('keydown', (e) => {
            if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
                e.preventDefault();
            }

            if (e.code === 'KeyM') {
                sound.toggleMute();
            }

            if ((e.code === 'Escape' || e.code === 'KeyP' || e.code === 'Space') && (this.state === GAME_STATE.PLAYING || this.state === GAME_STATE.EXPEDITION)) {
                this._togglePause();
                return;
            }

            if (this.state === GAME_STATE.PLAYING && !this.isPaused) {
                if (e.code === 'ArrowLeft'  || e.code === 'KeyA') this.keys.left  = true;
                if (e.code === 'ArrowRight' || e.code === 'KeyD') this.keys.right = true;
                if (e.code === 'ArrowUp'    || e.code === 'KeyW') this.keys.jump  = true;
                if (e.code === 'ArrowDown'  || e.code === 'KeyS') this.keys.down  = true;
                if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyE') {
                    this._triggerDashAbility();
                }
            } else if (this.state === GAME_STATE.EXPEDITION && !this.isPaused) {
                const useWasd = this.settings?.navStyle === 'wasd';
                if (useWasd) {
                    if (e.code === 'KeyA') this.keys.left  = true;
                    if (e.code === 'KeyD') this.keys.right = true;
                    if (e.code === 'KeyW') this.keys.jump  = true;
                    if (e.code === 'KeyS') this.keys.down  = true;
                } else {
                    if (e.code === 'ArrowLeft')  this.keys.left  = true;
                    if (e.code === 'ArrowRight') this.keys.right = true;
                    if (e.code === 'ArrowUp')    this.keys.jump  = true;
                    if (e.code === 'ArrowDown')  this.keys.down  = true;
                }
            }
        });

        window.addEventListener('keyup', (e) => {
            if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
                e.preventDefault();
            }
            if (e.code === 'ArrowLeft'  || e.code === 'KeyA') this.keys.left  = false;
            if (e.code === 'ArrowRight' || e.code === 'KeyD') this.keys.right = false;
            if (e.code === 'ArrowUp'    || e.code === 'KeyW') this.keys.jump  = false;
            if (e.code === 'ArrowDown'  || e.code === 'KeyS') this.keys.down  = false;
        });

        // Auto-pause cleanly when tab/app goes to background
        document.addEventListener('visibilitychange', () => {
            if (document.hidden && (this.state === GAME_STATE.PLAYING || this.state === GAME_STATE.EXPEDITION) && !this.isPaused) {
                this._togglePause();
            }
        });
        window.addEventListener('blur', () => {
            if ((this.state === GAME_STATE.PLAYING || this.state === GAME_STATE.EXPEDITION) && !this.isPaused) {
                this._togglePause();
            }
        });

        document.getElementById('start-btn')?.addEventListener('click', () => {
            sound.ensureAudioContext();
            this.startGame();
        });

        document.getElementById('restart-btn')?.addEventListener('click', () => {
            sound.ensureAudioContext();
            this.startGame();
        });

        document.getElementById('main-menu-btn')?.addEventListener('click', () => {
            if (this._onReturnToDashboardCb) this._onReturnToDashboardCb();
        });

        document.getElementById('hud-theme-btn')?.addEventListener('click', () => {
            toggleTheme();
        });

        document.getElementById('hud-fullscreen-btn')?.addEventListener('click', () => {
            this._toggleFullscreen();
        });

        document.getElementById('hud-pause-btn')?.addEventListener('click', () => {
            if (this.state === GAME_STATE.PLAYING || this.state === GAME_STATE.EXPEDITION) this._togglePause();
        });

        document.getElementById('exp-retry-btn')?.addEventListener('click', () => {
            sound.ensureAudioContext();
            this.startGame();
        });

        document.getElementById('exp-dashboard-btn')?.addEventListener('click', () => {
            this.state = GAME_STATE.MENU;
            this._setTouchControlsVisible(false);
            if (this._onReturnToDashboardCb) this._onReturnToDashboardCb();
        });

        document.getElementById('pause-resume-btn')?.addEventListener('click', () => {
            if (this.isPaused) this._resumeFromPause();
        });

        document.getElementById('pause-restart-btn')?.addEventListener('click', () => {
            sound.ensureAudioContext();
            this.startGame();
        });

        document.getElementById('pause-dashboard-btn')?.addEventListener('click', () => {
            this._resumeFromPause(true);
            this.tutorial.stop();
            this.tutorialPaused = false;
            this.state = GAME_STATE.MENU;
            this._setTouchControlsVisible(false);
            if (this._onReturnToDashboardCb) this._onReturnToDashboardCb();
        });

        document.getElementById('revive-accept-btn')?.addEventListener('click', () => {
            if (this.state === GAME_STATE.REVIVE) this._acceptRevive();
        });

        document.getElementById('revive-skip-btn')?.addEventListener('click', () => {
            if (this.state === GAME_STATE.REVIVE) this._skipRevive();
        });

        document.getElementById('save-retry-btn')?.addEventListener('click', () => {
            if (this._lastRunPayload && !this._runSaved) {
                this._persistRun(this._lastRunPayload);
            }
        });

        document.getElementById('touch-ability')?.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            if (this.state === GAME_STATE.PLAYING && !this.isPaused && !this.tutorialPaused) {
                this._triggerDashAbility();
            }
        }, { passive: false });
    }

    _triggerDashAbility() {
        if (this.activeAbilityId !== 'dash') return;
        if (this.dashCooldown > 0 || this.dashActiveTimer > 0) return;
        const ab = getAbilityById('dash');
        this.dashCooldown = ab.cooldown;
        this.dashActiveTimer = ab.activeDuration;
        sound.playJump();
        this.particles.createExplosion(
            this.player.x + this.player.width / 2,
            this.player.y + this.player.height / 2,
            '#38bdf8',
            12,
            1.1
        );
    }

    _bindSettingsControls() {
        const layoutEl  = document.getElementById('set-touch-layout');
        const sizeEl    = document.getElementById('set-touch-size');
        const opacityEl = document.getElementById('set-touch-opacity');
        const hapticsEl = document.getElementById('set-haptics');
        const motionEl  = document.getElementById('set-reduced-motion');
        const perfEl    = document.getElementById('set-perf-mode');
        const navEl     = document.getElementById('set-nav-style');

        const syncInputs = () => {
            if (layoutEl)  layoutEl.value = this.settings.touchLayout;
            if (sizeEl)    sizeEl.value = this.settings.touchSize;
            if (opacityEl) opacityEl.value = String(this.settings.touchOpacity);
            if (hapticsEl) hapticsEl.checked = this.settings.haptics;
            if (motionEl)  motionEl.checked = this.settings.reducedMotion;
            if (perfEl)    perfEl.checked = this.settings.performanceMode;
            if (navEl)     navEl.value = this.settings.navStyle || 'arrows';
        };
        syncInputs();

        const onChange = () => {
            this.settings = saveSettings({
                touchLayout:     layoutEl ? layoutEl.value : this.settings.touchLayout,
                touchSize:       sizeEl ? sizeEl.value : this.settings.touchSize,
                touchOpacity:    opacityEl ? Number(opacityEl.value) : this.settings.touchOpacity,
                haptics:         hapticsEl ? hapticsEl.checked : this.settings.haptics,
                reducedMotion:   motionEl ? motionEl.checked : this.settings.reducedMotion,
                performanceMode: perfEl ? perfEl.checked : this.settings.performanceMode,
                navStyle:        navEl ? navEl.value : (this.settings.navStyle || 'arrows')
            });
            document.getElementById('nav-opt-arrows')?.classList.toggle('selected', this.settings.navStyle === 'arrows');
            document.getElementById('nav-opt-wasd')?.classList.toggle('selected', this.settings.navStyle === 'wasd');
            const lowPerf = Boolean(this.settings.performanceMode || this._isTouchDevice());
            window.__ssLowPerf = lowPerf;
            this.particles.setPerfMode(lowPerf);
            if (this._resizeCanvas) this._resizeCanvas();
        };

        [layoutEl, sizeEl, opacityEl, hapticsEl, motionEl, perfEl, navEl].forEach(el => {
            el?.addEventListener('change', onChange);
        });
    }

    _bindTouchControls() {
        const map = [
            { id: 'touch-left',   key: 'left',  haptic: false },
            { id: 'touch-right',  key: 'right', haptic: false },
            { id: 'touch-jump',   key: 'jump',  haptic: true  },
            { id: 'touch-crouch', key: 'down',  haptic: true  }
        ];

        this._touchReleaseHandlers = [];

        map.forEach(({ id, key, haptic }) => {
            const btn = document.getElementById(id);
            if (!btn) return;

            const activePointers = new Set();

            const releasePointer = (pointerId) => {
                if (pointerId !== undefined) {
                    activePointers.delete(pointerId);
                } else {
                    activePointers.clear();
                }
                if (activePointers.size === 0) {
                    this.keys[key] = false;
                    btn.classList.remove('active');
                }
            };

            const onPointerDown = (e) => {
                e.preventDefault();
                if (this.state !== GAME_STATE.PLAYING && this.state !== GAME_STATE.EXPEDITION) return;
                if (this.isPaused || this.tutorialPaused) return;

                // Register input flag immediately before any audio/haptic side effects
                activePointers.add(e.pointerId);
                this.keys[key] = true;
                btn.classList.add('active');

                if (!sound.initialized) sound.ensureAudioContext();
                if (haptic && this.settings?.haptics && navigator.vibrate) {
                    try { navigator.vibrate(10); } catch (err) {}
                }

                try {
                    btn.setPointerCapture?.(e.pointerId);
                } catch (err) {}
            };

            const onPointerUp = (e) => {
                e.preventDefault();
                releasePointer(e.pointerId);
            };

            btn.addEventListener('pointerdown', onPointerDown, { passive: false });
            btn.addEventListener('pointerup', onPointerUp, { passive: false });
            btn.addEventListener('pointercancel', onPointerUp, { passive: false });
            btn.addEventListener('lostpointercapture', onPointerUp, { passive: false });
            btn.addEventListener('contextmenu', (e) => e.preventDefault());

            this._touchReleaseHandlers.push(() => releasePointer());
        });
    }

    _clearTouchInputs() {
        this.keys = { left: false, right: false, jump: false, down: false };
        this._touchReleaseHandlers.forEach(fn => fn());
    }

    _bindBackGuard() {
        window.addEventListener('popstate', () => {
            if (this.state === GAME_STATE.PLAYING && !this.isPaused) {
                this._togglePause();
                try {
                    window.history.pushState({ shootingStarsPlaying: true }, '');
                } catch (e) {}
            }
        });

        window.addEventListener('beforeunload', (e) => {
            if (this.state === GAME_STATE.PLAYING && !this.isPaused) {
                e.preventDefault();
                e.returnValue = '';
            }
        });
    }

    _armHistoryGuard() {
        if (this._historyGuardActive) return;
        try {
            window.history.pushState({ shootingStarsPlaying: true }, '');
            this._historyGuardActive = true;
        } catch (e) {}
    }

    _bindRotateHint() {
        const hint = document.getElementById('rotate-hint');
        const closeBtn = document.getElementById('rotate-hint-close');
        if (!hint || !closeBtn) return;

        try {
            if (sessionStorage.getItem('rotate_hint_dismissed') === '1') {
                hint.classList.add('dismissed');
            }
        } catch (e) {}

        closeBtn.addEventListener('click', () => {
            hint.classList.add('dismissed');
            try { sessionStorage.setItem('rotate_hint_dismissed', '1'); } catch (e) {}
        });
    }

    _setTouchControlsVisible(visible) {
        if (!this.touchControls) return;
        this.touchControls.classList.toggle('hidden', !visible);
    }

    _isTouchDevice() {
        return (
            document.body.classList.contains('has-touch') ||
            'ontouchstart' in window ||
            navigator.maxTouchPoints > 0
        );
    }

    _requestFullscreen() {
        try {
            const el = document.documentElement;
            if (document.fullscreenElement || document.webkitFullscreenElement) return;
            const fn = el.requestFullscreen || el.webkitRequestFullscreen;
            if (typeof fn === 'function') {
                const res = fn.call(el);
                if (res && typeof res.catch === 'function') res.catch(() => {});
            }
        } catch (e) {}
    }

    _toggleFullscreen() {
        try {
            const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
            if (fsEl) {
                const exitFn = document.exitFullscreen || document.webkitExitFullscreen;
                if (typeof exitFn === 'function') {
                    const res = exitFn.call(document);
                    if (res && typeof res.catch === 'function') res.catch(() => {});
                }
            } else {
                this._requestFullscreen();
            }
        } catch (e) {}
    }

    showMenu() {
        this.state = GAME_STATE.MENU;
        this._resumeFromPause(true);
        this._setTouchControlsVisible(false);
        this.ui._hudCache = {};
        this._historyGuardActive = false;
        this.rageBait.reset(sound);
        this.moonEvents.reset();
        this.popali.resetRun(this.activeWorld?.id || 'earth', 0);
        this.popaliRenderer.reset();
        this.antiCamping.reset();
        this.ui.showStartScreen();
    }

    _togglePause() {
        if (!this.isPaused) {
            this.isPaused = true;
            this._clearTouchInputs();
            this._setTouchControlsVisible(false);
            this._showPauseMessage();
        } else {
            this._resumeFromPause();
        }
    }

    _showPauseMessage() {
        if (!this.pauseOverlay) return;
        this.pauseOverlay.classList.remove('hidden');
    }

    _resumeFromPause(silent = false) {
        this.isPaused = false;
        if (this.pauseOverlay) this.pauseOverlay.classList.add('hidden');
        if (!silent && (this.state === GAME_STATE.PLAYING || this.state === GAME_STATE.EXPEDITION)) {
            this._setTouchControlsVisible(true);
        }
    }

    startGame(runOptions = null) {
        if (runOptions) {
            this._lastRunOptions = runOptions;
        }
        const opts = this._lastRunOptions || {};
        if (USE_TRUSTED_BACKEND && !this._localDevPreview) {
            this._startTrustedSessionAndBegin(opts);
            return;
        }
        this._beginGameLoopWithRunId(opts, null);
    }

    async _startTrustedSessionAndBegin(opts) {
        if (this._startingTrustedSession) return;
        this._startingTrustedSession = true;
        const mode = getModeById(opts.modeId || getSavedModeId());
        const world = getWorldById(opts.worldId || getSavedWorldId());
        try {
            const session = await startTrustedGameSession(mode.id, world.id);
            if (!session || typeof session.runId !== 'string' || !session.runId.trim()) {
                throw new Error('Server did not return a valid session runId.');
            }
            this._startingTrustedSession = false;
            this._beginGameLoopWithRunId(opts, session.runId);
        } catch (err) {
            this._startingTrustedSession = false;
            const msg = err?.message || 'Unable to start verified game session. Please check your connection and sign in.';
            console.error('[TrustedBackend] Fail-closed: game start blocked:', msg);
            if (typeof window !== 'undefined' && typeof window.alert === 'function') {
                window.alert(`Unable to start ranked session: ${msg}`);
            }
        }
    }

    _beginGameLoopWithRunId(opts, serverRunId) {
        this.settings = loadSettings();
        this.activeWorld = getWorldById(opts.worldId || getSavedWorldId());
        this.activeMode = getModeById(opts.modeId || getSavedModeId());
        this.activeSkinId = opts.skinId || getSavedSkinId();
        this.activeAbilityId = opts.abilityId || getSavedAbilityId();
        this.ownedArtifacts = Array.isArray(opts.ownedArtifacts) ? opts.ownedArtifacts : [];
        this.dashCooldown = 0;
        this.dashActiveTimer = 0;
        this.streakBonusMult = (opts.currentStreak || 0) >= 3 ? 1.10 : 1.0;
        this.windTimer = 0;
        this.timeAttackRemaining = this.activeMode.duration > 0 ? this.activeMode.duration : null;
        this.comboCount = 0;
        this.comboTimer = 0;
        this.maxCombo = 0;
        this.nearMissCount = 0;
        this.floatingTexts = [];
        this._lastRunPayload = null;
        this._currentRunId = serverRunId || ((typeof crypto !== 'undefined' && crypto.randomUUID)
            ? crypto.randomUUID()
            : `run_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
        this._currentRunStartedAt = Date.now();

        if (this._isTouchDevice()) {
            this._requestFullscreen();
        }
        this._armHistoryGuard();
        this.score = 0;
        this._runSaved = false; // reset save guard for new run
        this._resumeFromPause(true);
        this._setTouchControlsVisible(false);
        this.ui._hudCache = {};
        this.shakeTimer = 0;
        this.shakeIntensity = 0;
        this.particles.reset();
        this.player.reset();
        this.platform.reset();
        const seedRng = this.activeMode.id === 'daily_seed' ? createSeededRng(getTodaySeedKey()) : null;
        this.floatingPlatforms.reset(seedRng);
        this.difficulty.reset(seedRng);
        this.ghost.reset(null);
        this.coins.reset();
        this.rageBait.reset(sound);
        this.powerUps.reset();
        this.gems.reset();
        this.boss.reset();
        this.artifacts.reset();
        this.dragons.reset();
        this.moonEvents.reset(seedRng);
        this.popali.resetRun(this.activeWorld.id, 0, seedRng);
        this.popaliRenderer.reset();
        if (isPopaliWorldEnabled(this.activeWorld.id)) {
            this.popaliRenderer.preload();
        }
        this.antiCamping.reset();
        this._challengeExtraSpawnTimer = 0;
        this.availableGems = Math.max(0, Math.floor(opts.totalGems || 0));
        this.gemsSpentThisRun = 0;
        this.revivesUsed = 0;
        this.reviveTimer = 0;
        this.pendingDeathReason = '';
        if (this.reviveOverlay) this.reviveOverlay.classList.add('hidden');
        this.ui.updateGemHUD(this.availableGems);
        this.ui.updateComboHUD(0);
        this.ui.updateBossHUD(null);
        this.platform.setTheme(this.activeWorld.theme);
        this.platform.setWorld(this.activeWorld.id);
        this.floatingPlatforms.setTheme(this.activeWorld.theme);
        this.floatingPlatforms.setWorld(this.activeWorld.id);
        this.spaceBackground.setWorld(this.activeWorld.id);
        this.spaceBackground.setRegion(this.activeWorld.region || this.activeWorld.id);
        this.spaceBackground.setWindForce(0);
        this.energy.reset({
            energyDrainMult: this.activeMode.energyDrainMult,
            allowShields: this.activeMode.allowShields
        });
        if (this.activeAbilityId === 'aegis' && this.activeMode.allowShields) {
            this.energy.shieldCharges = 1;
        }
        const touchAbBtn = document.getElementById('touch-ability');
        if (touchAbBtn) {
            touchAbBtn.classList.toggle('hidden', this.activeAbilityId !== 'dash');
        }
        this.tutorialPaused = false;
        this._clearTouchInputs();

        // Route Time Attack (60s / 120s) to the dedicated Space Expedition engine
        if (isExpeditionMode(this.activeMode.id)) {
            this.tutorial.stop();
            this.expedition.reset(this.activeMode.id);
            this.state = GAME_STATE.EXPEDITION;
            this.ui.hideAllOverlays();
            this.ui.showHUD();
            this._setTouchControlsVisible(true);
            return;
        }

        this.tutorial.start(Boolean(opts.forceTutorial));
        this.state = GAME_STATE.INTRO;
        this.introTimer = 0;
        this.rocketY = CONFIG.CANVAS_HEIGHT;
        this.cameraOffset = 0;
        this.ui.hideAllOverlays();
    }

    gameOver(reason) {
        if (this.state === GAME_STATE.GAMEOVER || this.state === GAME_STATE.REVIVE) return;

        // Check if player has enough Gems for "Save Me / Revive" (2, 4, 6...)
        const reviveCost = (this.revivesUsed + 1) * 2;
        if (this.state === GAME_STATE.PLAYING && this.availableGems >= reviveCost) {
            this._triggerReviveOffer(reason, reviveCost);
            return;
        }

        this._finalizeGameOver(reason);
    }

    _triggerReviveOffer(reason, cost) {
        this.state = GAME_STATE.REVIVE;
        this.pendingDeathReason = reason;
        this.reviveTimer = 5.0;
        this.player.damageTimer = 0.55;
        this._clearTouchInputs();
        this._setTouchControlsVisible(false);
        this.rageBait.reset(sound);
        this.moonEvents.reset();
        this.popaliRenderer.reset();
        this.antiCamping.reset();
        sound.playImpact();
        this._triggerShake(8, 0.25);

        const reasonEl = document.getElementById('revive-reason');
        const btnEl = document.getElementById('revive-accept-btn');
        if (reasonEl) reasonEl.textContent = reason || 'Continue your cosmic run!';
        if (btnEl) btnEl.textContent = `💎 REVIVE (${cost} 💎)`;
        this._updateReviveUI();

        if (this.reviveOverlay) this.reviveOverlay.classList.remove('hidden');
    }

    _updateReviveUI() {
        const textEl = document.getElementById('revive-timer-text');
        const barEl = document.getElementById('revive-bar-fill');
        const secs = Math.max(0, Math.ceil(this.reviveTimer));
        const pct = Math.max(0, Math.min(100, (this.reviveTimer / 5.0) * 100));
        if (textEl) textEl.textContent = `${secs}s`;
        if (barEl) barEl.style.width = `${pct}%`;
    }

    _acceptRevive() {
        const cost = (this.revivesUsed + 1) * 2;
        if (this.availableGems < cost) {
            this._skipRevive();
            return;
        }

        this.revivesUsed++;
        this.gemsSpentThisRun += cost;
        this.availableGems -= cost;
        this.ui.updateGemHUD(this.availableGems);

        // Clear all active hazards & warnings
        this.difficulty.hazards = [];
        this.difficulty.warnings = [];

        // Restore 100% Energy + grant 2.5s blinking invincibility shield
        this.energy.energy = CONFIG.ENERGY.MAX;
        this.energy._displayEnergy = CONFIG.ENERGY.MAX;
        this.energy.shieldActive = true;
        this.energy.shieldTimer = 2.5;

        // Place player safely above an intact ground segment if they fell
        const intact = this.platform.segments.filter(s => s.state < 4);
        if (this.player.y > CONFIG.GROUND_Y - this.player.height || intact.length > 0) {
            if (this.player.y > CONFIG.GROUND_Y - 10 && intact.length > 0) {
                const seg = intact[Math.floor(intact.length / 2)];
                this.player.x = seg.x + seg.width / 2 - this.player.width / 2;
            }
            this.player.y = Math.min(this.player.y, CONFIG.GROUND_Y - this.player.height);
            this.player.vy = 0;
            this.player.vx = 0;
        }

        if (this.reviveOverlay) this.reviveOverlay.classList.add('hidden');
        this.state = GAME_STATE.PLAYING;
        this._setTouchControlsVisible(true);
        sound.ensureAudioContext();
        sound.playRevive();
    }

    _skipRevive() {
        if (this.reviveOverlay) this.reviveOverlay.classList.add('hidden');
        this._finalizeGameOver(this.pendingDeathReason || 'Crushed by a falling hazard!');
    }

    _finalizeExpedition(success, reason) {
        if (this.state === GAME_STATE.GAMEOVER) return;
        this.state = GAME_STATE.GAMEOVER;
        this._clearTouchInputs();
        this._setTouchControlsVisible(false);

        const exp = this.expedition;
        const cfg = exp.cfg;
        if (success) {
            sound.playShieldEarned();
        } else {
            sound.playImpact();
            sound.playWomp();
            this._triggerShake(10, 0.35);
            this.particles.createExplosion(exp.rocket.x, exp.rocket.y, '#f43f5e', 38, 1.6);
        }

        const totalCoins = exp.coinsCollected + (success ? cfg.rewardCoinsBonus : 0);
        const finalScore = Math.floor(exp.score);
        const survivalTime = Math.round(exp.elapsed);
        const bonusXp = Math.floor(exp.bonusXp || 0);
        const totalGems = (exp.bonusGems || 0) + (success && cfg.rocketType === 'interceptor' ? 1 : 0);
        const xpPreview = Math.round((25 + finalScore / 120 + survivalTime * 1.2 + totalCoins * 4) * 1.2 + (success ? cfg.xpBonus : 0) + bonusXp);

        setTimeout(() => {
            if (this._onShowResultCb && this._lastRunPayload) {
                this._onShowResultCb({ ...this._lastRunPayload, reason, isExpedition: true });
            } else {
                this.ui.showExpeditionResult({
                    success,
                    reason,
                    cfg,
                    elapsed: exp.elapsed,
                    progress: exp.progress,
                    coinsCollected: totalCoins,
                    energyRemaining: exp.energy,
                    xpEarned: xpPreview
                });
            }
        }, 420);

        if (!this._runSaved) {
            this._lastRunPayload = {
                runId: this._currentRunId,
                startedAtMs: this._currentRunStartedAt,
                score: finalScore,
                coinsCollected: totalCoins,
                gemsCollected: totalGems,
                netGemsDelta: totalGems,
                bonusXp,
                highestStageReached: success ? 5 : Math.max(1, Math.min(5, Math.ceil((exp.progress / 100) * 5))),
                highestStageName: cfg.destination,
                survivalTime,
                energyRemaining: Math.round(exp.energy),
                stageWiseCoinAnalytics: [totalCoins, 0, 0, 0, 0],
                gameStatus: success ? 'completed' : 'failed',
                mode: cfg.id,
                worldId: this.activeWorld.id,
                maxCombo: 0,
                nearMissCount: exp.nearMisses,
                bossesDefeated: 0,
                recordsToLeaderboard: false
            };
            this._persistRun(this._lastRunPayload);
        }
    }

    _finalizeGameOver(reason) {
        if (this.state === GAME_STATE.GAMEOVER) return;
        this.state = GAME_STATE.GAMEOVER;
        this.tutorial.stop();
        this.tutorialPaused = false;
        this._clearTouchInputs();
        this._setTouchControlsVisible(false);
        this.rageBait.reset(sound);
        this.moonEvents.reset();
        this.popali.resetRun(this.activeWorld.id, 0);
        this.popaliRenderer.reset();
        this.antiCamping.reset();
        this.deathCause = reason;
        this.player.damageTimer = 0.55;
        this._triggerShake(10, 0.35);

        sound.playWomp();
        sound.playImpact();

        this.particles.createExplosion(
            this.player.x + this.player.width / 2,
            this.player.y + this.player.height / 2,
            '#00f0ff',
            35,
            1.5
        );

        // Capture stats before the async save so they're consistent
        const finalScore       = Math.floor(this.score);
        const survivalTime     = this.difficulty.survivalTime;
        const stageLevel       = this.activeMode.id === 'challenge'
            ? this.dragons.currentStage.level
            : this.difficulty.currentStage.LEVEL;
        const stageName        = this.activeMode.id === 'challenge'
            ? this.dragons.currentStage.name
            : this.difficulty.currentStage.NAME;
        const totalCoins       = this.coins.totalCollected;
        const gemsCollected    = this.gems.totalCollected;
        const netGemsDelta     = gemsCollected - this.gemsSpentThisRun;
        const intervalCoins    = [...this.energy.intervalCoins];
        const shieldCharges    = this.energy.shieldCharges;
        const shieldsGranted   = this.energy.milestonesGranted.size;
        const maxCombo         = this.maxCombo;
        const nearMissCount    = this.nearMissCount;
        const bossesDefeated   = this.boss.defeatedCount;
        const modeId           = this.activeMode.id;
        const modeName         = this.activeMode.name;
        const recordsToLeaderboard = this.activeMode.recordsToLeaderboard;

        setTimeout(() => {
            if (this._onShowResultCb && this._lastRunPayload) {
                this._onShowResultCb({ ...this._lastRunPayload, reason: this.deathCause, isExpedition: false });
            } else {
                this.ui.showGameOver(
                    finalScore,
                    survivalTime,
                    stageName,
                    stageLevel,
                    this.deathCause,
                    totalCoins,
                    intervalCoins,
                    shieldCharges,
                    shieldsGranted,
                    {
                        maxCombo,
                        nearMissCount,
                        bossesDefeated,
                        gemsCollected,
                        modeId,
                        modeName,
                        recordsToLeaderboard
                    }
                );
            }
        }, 400);

        // ── Firebase: save run once ───────────────────────────────────────────
        if (!this._runSaved) {
            const worldId = this.activeWorld.id;
            const collectedArtifactId = this.artifacts.collectedThisRun || null;
            const worldCompletedThisRun = this.difficulty.survivalTime >= 60 || bossesDefeated > 0;

            if (this.activeMode.id === 'daily_seed') {
                // Daily Seed runs attach today's seedKey
            }
            this._lastRunPayload = {
                runId:               this._currentRunId,
                startedAtMs:         this._currentRunStartedAt,
                score:               finalScore,
                coinsCollected:      totalCoins,
                gemsCollected,
                netGemsDelta,
                highestStageReached: stageLevel,
                highestStageName:    stageName,
                survivalTime:        Math.round(survivalTime),
                energyRemaining:     Math.round(this.energy.energy || 0),
                stageWiseCoinAnalytics: intervalCoins,
                gameStatus:          'completed',
                mode:                modeId,
                seedKey:             modeId === 'daily_seed' ? getTodaySeedKey() : null,
                worldId,
                maxCombo,
                nearMissCount,
                bossesDefeated,
                collectedArtifactId,
                worldCompleted:      worldCompletedThisRun,
                recordsToLeaderboard
            };
            this._persistRun(this._lastRunPayload);
        }
    }

    /** Saves run to Firestore. Provides safe retry on failure without duplicating. */
    async _persistRun(runData) {
        if (this._runSaved) return;
        const setSaveStatus = (msg, ok = true) => {
            ['go-save-status', 'exp-save-status'].forEach(id => {
                const el = document.getElementById(id);
                if (el) {
                    el.textContent = msg;
                    el.style.color = ok ? '#34d399' : '#fb7185';
                }
            });
        };

        try {
            if (this._localDevPreview) {
                setSaveStatus('Local Dev Preview — cloud save skipped', true);
                this._onResultSaveUpdateCb?.({ status: 'skipped', runData });
                return;
            }
            const user = getCurrentUser();
            if (!user) {
                setSaveStatus('Sign in required to save cloud progress.', false);
                return;
            }
            setSaveStatus('Saving run to cloud…', true);

            const payloadWithRunId = {
                ...runData,
                runId: runData?.runId || this._currentRunId || ''
            };
            if (USE_TRUSTED_BACKEND && !payloadWithRunId.runId) {
                throw new Error('Missing server-issued session runId. Result was not submitted.');
            }
            const res = await saveGameRun(user.uid, payloadWithRunId);
            const { isNewBest, xpEarned, leveledUp, newLevel, newlyUnlockedAchievements } = res;
            this._runSaved = true;
            if (isNewBest || !loadLocalBestGhost()) {
                saveLocalBestGhost(this.ghost.exportGhost('PB GHOST'));
            }
            if (this.ui.saveRetryWrap) this.ui.saveRetryWrap.classList.add('hidden');
            setSaveStatus(`✓ Saved to Cloud (${res.gameId} · Rating ${res.performanceRating})`, true);

            // Update Game Over extra info with XP, Level Up, and unlocked Achievements
            if (this.ui.goExtraInfo) {
                const extraParts = [];
                if (this.ui.goExtraInfo.textContent) extraParts.push(this.ui.goExtraInfo.textContent);
                if (xpEarned > 0) extraParts.push(`+${xpEarned} XP`);
                if (leveledUp) extraParts.push(`LEVEL UP → Lv.${newLevel}!`);
                if (newlyUnlockedAchievements?.length) {
                    extraParts.push(`Unlocked: ${newlyUnlockedAchievements.map(a => a.title).join(', ')}`);
                }
                this.ui.goExtraInfo.textContent = extraParts.join('  •  ');
            }

            // Update the HUD "BEST" value if we set a new record
            if (isNewBest) {
                this.ui.highScore = runData.score;
                this.ui.updateBestScoreDisplays();
            }

            // Notify the app orchestrator so it can refresh the dashboard
            this._onResultSaveUpdateCb?.({ status: 'saved', res, runData });
            if (this._onGameOverCb) {
                this._onGameOverCb(runData);
            }
        } catch (err) {
            console.error('[GameEngine] Failed to save run to Firestore:', err?.code || '', err?.message || err);
            this._onResultSaveUpdateCb?.({ status: 'error', error: err, runData });
            if (this.ui.saveRetryWrap) this.ui.saveRetryWrap.classList.remove('hidden');
            this._showSaveError(err);
        }
    }

    _showSaveError(err = null) {
        const toast = document.createElement('div');
        toast.className = 'save-error-toast';
        const code = err?.code ? ` (${err.code})` : '';
        toast.textContent = `⚠ Could not save game result${code}. Check your connection.`;
        document.body.appendChild(toast);
        setTimeout(() => toast.remove(), 5000);
    }

    startLoop() {
        if (this._rafId) cancelAnimationFrame(this._rafId);
        this._lastDt = 1 / 60;
        this.lastFrameTime = 0;
        this._consecutiveLoopErrors = 0;
        this._loopRunning = true;
        const loop = (timestamp) => {
            if (!this._loopRunning) return;
            if (!this.lastFrameTime) this.lastFrameTime = timestamp;
            const rawDt = (timestamp - this.lastFrameTime) / 1000;
            const dt = Number.isFinite(rawDt) && rawDt >= 0 ? Math.min(rawDt, 0.1) : 1 / 60;
            this.lastFrameTime = timestamp;
            this._lastDt = dt;

            try {
                this.update(dt);
                this.draw();
                this._consecutiveLoopErrors = 0;
            } catch (err) {
                this._consecutiveLoopErrors++;
                if (this._consecutiveLoopErrors <= 5 || this._consecutiveLoopErrors % 60 === 0) {
                    console.error(
                        `[GameEngine] Loop frame error (#${this._consecutiveLoopErrors}, state=${this.state}, mode=${this.activeMode?.id || 'n/a'}):`,
                        err
                    );
                }
                if (this._consecutiveLoopErrors === 3) {
                    const toast = document.createElement('div');
                    toast.className = 'save-error-toast';
                    toast.textContent = '⚠ A graphics/update hiccup occurred. Trying to keep your run active…';
                    document.body.appendChild(toast);
                    setTimeout(() => toast.remove(), 4500);
                } else if (this._consecutiveLoopErrors === 10 && !this.isPaused && (this.state === GAME_STATE.PLAYING || this.state === GAME_STATE.EXPEDITION)) {
                    // Stop broken frames from mutating state indefinitely while keeping session intact
                    this.isPaused = true;
                    this._clearTouchInputs?.();
                    this._setTouchControlsVisible?.(false);
                    this._showPauseMessage?.();
                    const toast = document.createElement('div');
                    toast.className = 'save-error-toast';
                    toast.textContent = '⚠ Game paused due to repeated frame errors. Resume or Restart to continue.';
                    document.body.appendChild(toast);
                    setTimeout(() => toast.remove(), 5500);
                }
            }

            this._rafId = requestAnimationFrame(loop);
        };
        this._rafId = requestAnimationFrame(loop);
    }

    _triggerShake(intensity, duration) {
        if (this.settings?.reducedMotion) return;
        this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
        this.shakeTimer = Math.max(this.shakeTimer, duration);
    }

    update(dt) {
        if (this.shakeTimer > 0) {
            this.shakeTimer = Math.max(0, this.shakeTimer - dt);
            if (this.shakeTimer === 0) this.shakeIntensity = 0;
        }

        if (this.isPaused || this.tutorialPaused) {
            this.spaceBackground.update(dt);
            return;
        }

        if (this.state === GAME_STATE.REVIVE) {
            this.spaceBackground.update(dt);
            this.reviveTimer -= dt;
            this._updateReviveUI();
            if (this.reviveTimer <= 0) {
                this._skipRevive();
            }
            return;
        }

        if (this.state === GAME_STATE.EXPEDITION) {
            this.expedition.update(dt, this.keys, sound, this.particles, {
                onEnd: (success, reason) => this._finalizeExpedition(success, reason)
            });
            this.ui.updateExpeditionHUD(this.expedition);
            return;
        }

        this.spaceBackground.update(dt);

        if (this.state === GAME_STATE.INTRO) {
            this.introTimer += dt;
            this.rocketY -= this.rocketSpeed * dt;
            this.cameraOffset = Math.max(0, this.rocketY - CONFIG.CANVAS_HEIGHT / 2);
            if (this.introTimer >= this.introDuration) {
                this.state = GAME_STATE.PLAYING;
                this.ui.showHUD();
                this._setTouchControlsVisible(true);
                this.cameraOffset = 0;
                this.spaceBackground.setRegion(this.activeWorld.region || this.activeWorld.id);
            }
            return;
        }

        if (this.state === GAME_STATE.PLAYING) {
            // Time Attack countdown
            if (this.timeAttackRemaining !== null) {
                this.timeAttackRemaining -= dt;
                if (this.timeAttackRemaining <= 0) {
                    this.timeAttackRemaining = 0;
                    this.score += 1000;
                    this._finalizeGameOver('TIME UP! Mission Complete (+1,000 Bonus)!');
                    return;
                }
            }

            // Combo decay timer
            if (this.comboTimer > 0) {
                this.comboTimer -= dt;
                if (this.comboTimer <= 0) {
                    this.comboCount = 0;
                }
            }
            for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
                this.floatingTexts[i].update(dt);
                if (!this.floatingTexts[i].alive) this.floatingTexts.splice(i, 1);
            }

            // Mars Storm wind gusts OR Abyss Ocean telegraphed currents (cycles every 10s, active for 4s)
            let windForce = 0;
            if (this.activeWorld.hasWind || this.activeWorld.hasCurrents) {
                this.windTimer += dt;
                const cycle = this.windTimer % 10;
                if (cycle < 4) {
                    const dir = Math.floor(this.windTimer / 10) % 2 === 0 ? 1 : -1;
                    windForce = dir * 0.55 * Math.sin((cycle / 4) * Math.PI);
                }
            }
            this.spaceBackground.setWindForce(windForce);

            this.energy.update(dt);
            this.ghost.update(dt, this.difficulty.survivalTime, this.player);
            if (this.dashCooldown > 0) this.dashCooldown = Math.max(0, this.dashCooldown - dt);
            if (this.dashActiveTimer > 0) {
                this.dashActiveTimer = Math.max(0, this.dashActiveTimer - dt);
                const dir = this.player.facingRight ? 1 : -1;
                this.player.x = Math.max(20, Math.min(CONFIG.CANVAS_WIDTH - this.player.width - 20, this.player.x + dir * 560 * dt));
            }
            this.player.update(
                this.keys,
                this.platform,
                this.floatingPlatforms,
                sound,
                this.energy,
                { gravityMult: this.activeWorld.gravityMult, windForce },
                dt
            );

            this.floatingPlatforms.update(
                dt,
                this.difficulty.survivalTime,
                this.particles,
                sound,
                this.coins
            );

            const isChallengeMode = this.activeMode.id === 'challenge';
            const challengeMults = isChallengeMode
                ? this.dragons.getProgressiveMultipliers()
                : { hazardSpeedMult: 1.0, spawnRateMult: 1.0 };
            const hazardSpeedMult = this.activeWorld.hazardSpeedMult
                * this.activeMode.hazardSpeedMult
                * challengeMults.hazardSpeedMult
                * this.powerUps.hazardSpeedMultiplier;
            this.difficulty.update(dt, this.particles, this.platform, sound, hazardSpeedMult, this.activeWorld.id);

            // Challenge Mode: extra fair obstacle pressure scaled smoothly with stage
            if (isChallengeMode && challengeMults.spawnRateMult > 1.01) {
                const extraRate = challengeMults.spawnRateMult - 1.0;
                const baseInterval = Math.max(0.85, this.difficulty.currentStage.SPAWN_INTERVAL / extraRate);
                this._challengeExtraSpawnTimer += dt;
                if (this._challengeExtraSpawnTimer >= baseInterval) {
                    this._challengeExtraSpawnTimer = 0;
                    this.difficulty.spawnRandomHazard(this.activeWorld.id);
                }
            }

            if (this.difficulty.levelJustChanged) {
                this.ui.triggerLevelBanner(this.difficulty.currentStage);
                this.spaceBackground.setRegion(this.activeWorld.region || this.activeWorld.id);
            }

            const scoreMultiplier = (1 + (this.difficulty.currentStageIndex * 0.5))
                * this.powerUps.scoreMultiplier
                * this.activeMode.scoreMult
                * this.streakBonusMult;
            this.score += dt * 100 * scoreMultiplier;

            const intervalIndex = Math.min(4, Math.floor(this.difficulty.survivalTime / 30));
            this.coins.update(dt, this.difficulty.survivalTime, this.platform, this.floatingPlatforms);

            // Power-Ups, Gems & Hidden World Artifacts
            this.powerUps.update(dt, this.platform);
            this.gems.update(dt);
            const alreadyOwnedArtifact = this.ownedArtifacts.includes(this.activeWorld.id);
            this.artifacts.update(dt, this.difficulty.survivalTime, this.activeWorld.id, alreadyOwnedArtifact);
            const playerHitbox = this.player.getHitbox();
            this.powerUps.checkPlayerCollection(playerHitbox, sound, this.particles);
            this.gems.checkPlayerCollection(playerHitbox, sound, this.particles, () => {
                this.availableGems++;
                this.ui.updateGemHUD(this.availableGems);
                this.popali.recordRarePickup(1);
            });
            const artifactBefore = this.artifacts.collectedThisRun;
            this.artifacts.checkPlayerCollection(playerHitbox, sound, this.particles);
            if (!artifactBefore && this.artifacts.collectedThisRun) {
                this.popali.recordRarePickup(1);
            }
            if (this.activeAbilityId === 'magnet_aura') {
                const px = this.player.x + this.player.width / 2;
                const py = this.player.y + this.player.height / 2;
                for (const c of this.coins.coins) {
                    if (!c.alive) continue;
                    const dx = px - c.x;
                    const dy = py - c.y;
                    const dist = Math.hypot(dx, dy);
                    if (dist > 1 && dist < 85) {
                        c.x += (dx / dist) * 165 * dt;
                        c.y += (dy / dist) * 165 * dt;
                    }
                }
            }
            this.powerUps.applyMagnetToCoins(
                this.coins.coins,
                this.player.x + this.player.width / 2,
                this.player.y + this.player.height / 2,
                dt
            );

            const coinResult = this.coins.checkPlayerCollection(
                playerHitbox,
                sound,
                this.energy,
                intervalIndex,
                this.particles
            );
            if (coinResult.score > 0) {
                this.popali.recordCoinPickup(1);
                this.score += coinResult.score * this.activeWorld.coinMult * this.activeMode.scoreMult * this.powerUps.scoreMultiplier;
                this.boss.fireCounterBolt(
                    this.player.x + this.player.width / 2,
                    this.player.y + this.player.height / 2
                );
            }

            // Boss Encounter Update
            const bossRes = this.boss.update(
                dt,
                this.difficulty.survivalTime,
                this.activeWorld.id,
                playerHitbox,
                this.energy,
                sound,
                this.particles,
                null,
                () => {
                    this.score += 1500;
                    this.availableGems += 1;
                    this.coins.totalCollected += 5;
                    this.ui.updateGemHUD(this.availableGems);
                }
            );
            if (bossRes.hitPlayer) {
                this.gameOver(`Defeated by ${bossRes.bossName}!`);
                return;
            }
            if (this.boss.active) {
                this.popali.recordBossActive();
            }

            // Challenge Mode Exclusive: Dragon Attack System
            if (this.activeMode.id === 'challenge') {
                const dragonRes = this.dragons.update(dt, playerHitbox, sound);
                if (dragonRes.hitPlayer && !this.energy.shieldActive) {
                    this.gameOver(dragonRes.hitCause || 'Defeated by a Cosmic Dragon!');
                    return;
                }
            }

            // Moon Base Exclusive: Connected Cosmic Survival Events (Asteroid -> Absorption -> Plasma)
            if (this.activeWorld.id === 'moon') {
                const moonRes = this.moonEvents.update(
                    dt,
                    this.difficulty.survivalTime,
                    playerHitbox,
                    this.energy,
                    sound,
                    this.activeWorld.id
                );
                if (moonRes.shake) {
                    this._triggerShake(moonRes.shake.intensity, moonRes.shake.duration);
                }
                if (moonRes.hitPlayer && !this.energy.shieldActive) {
                    this.gameOver(moonRes.hitCause || 'Defeated by a Lunar Core Event!');
                    return;
                }
            }

            this.rageBait.update(
                dt,
                this.difficulty.survivalTime,
                this.difficulty.currentStageIndex,
                this.player,
                this.platform,
                this.floatingPlatforms,
                this.energy,
                sound,
                this.particles
            );
            const rageBaitResult = this.rageBait.checkPlayerCollection(
                playerHitbox,
                this.coins,
                sound,
                this.energy,
                intervalIndex,
                this.particles
            );
            this.score += rageBaitResult.score * this.activeWorld.coinMult * this.powerUps.scoreMultiplier;

            for (let hazard of this.difficulty.hazards) {
                const hazardHitbox = hazard.getHitbox();

                if (this.checkCollision(playerHitbox, hazardHitbox)) {
                    if (this.energy.shieldActive) {
                        continue;
                    }

                    const closeness = this._hazardProximity(playerHitbox, hazardHitbox);
                    if (closeness <= CONFIG.SHIELD.TRIGGER_MARGIN && !this.energy.shieldActive) {
                        this.energy.tryActivateShield();
                        if (this.energy.shieldActive) this.popali.recordSurvivedAttack();
                    }

                    if (this.energy.shieldActive) {
                        continue;
                    }

                    let name = "a falling hazard";
                    if (hazard.constructor.name === 'ShootingStar')      name = "a Shooting Star";
                    if (hazard.constructor.name === 'Hailstone')         name = "a Hailstone";
                    if (hazard.constructor.name === 'Asteroid')          name = "a heavy Asteroid";
                    if (hazard.constructor.name === 'Fireball')          name = "a burning Fireball";
                    if (hazard.constructor.name === 'ElectricJellyfish') name = "an Electric Jellyfish";
                    if (hazard.constructor.name === 'UnderwaterMine')    name = "an Underwater Mine";
                    if (hazard.constructor.name === 'TargetedStar')      name = "a Celestial Strike";

                    this.gameOver(`Crushed by ${name}!`);
                    return;
                } else {
                    const closeness = this._hazardProximity(playerHitbox, hazardHitbox);
                    if (closeness <= CONFIG.SHIELD.TRIGGER_MARGIN && !this.energy.shieldActive && this.energy.shieldCharges > 0) {
                        this.energy.tryActivateShield();
                        if (this.energy.shieldActive) this.popali.recordSurvivedAttack();
                    }

                    if (this.player.checkNearMiss(hazard, hazardHitbox, sound)) {
                        this.popali.recordDodge(1);
                        this.nearMissCount++;
                        this.comboCount++;
                        this.comboTimer = 3.5;
                        this.maxCombo = Math.max(this.maxCombo, this.comboCount);
                        const bonus = 50 * this.comboCount;
                        this.score += bonus;
                        const label = this.comboCount > 1
                            ? `PERFECT DODGE! x${this.comboCount} (+${bonus})`
                            : `PERFECT DODGE! +${bonus}`;
                        this.floatingTexts.push(new FloatingText(
                            this.player.x + this.player.width / 2,
                            this.player.y - 18,
                            label,
                            this.comboCount >= 3 ? '#facc15' : '#38bdf8'
                        ));
                        this._triggerShake(4, 0.16);
                    }
                }
            }

            this.ui.updateHUD(
                this.score,
                this.difficulty.survivalTime,
                this.difficulty.currentStage,
                this.coins.totalCollected,
                this.energy,
                this.energy.shieldCharges,
                this.energy.shieldActive,
                this.energy.shieldTimer,
                this.timeAttackRemaining
            );
            this.ui.updateComboHUD(this.comboCount);
            this.ui.updateBossHUD(this.boss.boss);
            this.ui.updatePowerUpHUD(this.powerUps.active, this.activeWorld, windForce);
            this.tutorial.update(dt, this.difficulty.hazards.length > 0);

            // Adaptive Anti-Camping & Popali (Earth Orbit & Moon Base only)
            if (isPopaliWorldEnabled(this.activeWorld.id)) {
                const campRes = this.antiCamping.update(dt, this.player, {
                    bossActive: this.boss.active,
                    activeTargetedCount: this.difficulty.activeTargetedCount,
                    worldWidth: CONFIG.CANVAS_WIDTH
                });
                if (campRes.triggerAttack && campRes.warning) {
                    this.difficulty.spawnTargetedHazard(campRes.warning);
                }

                const moonPhase = this.moonEvents?.stateSnapshot?.phase || 'idle';
                const moonAlertActive =
                    this.activeWorld.id === 'moon' &&
                    moonPhase !== 'idle' &&
                    moonPhase !== 'cooldown';

                const popRes = this.popali.update(dt, {
                    stageIndex: this.difficulty.currentStageIndex,
                    player: this.player,
                    energyPct: this.energy.energy,
                    bossActive: this.boss.active,
                    boss: this.boss.boss,
                    hazards: this.difficulty.hazards,
                    warnings: this.difficulty.warnings,
                    moonAlertActive,
                    worldWidth: CONFIG.CANVAS_WIDTH
                });
                if (popRes.justStarted) sound.playPopaliAppear();
                if (popRes.justExited) sound.playPopaliDisappear();
            }

        } else if (this.state === GAME_STATE.MENU) {
            this.difficulty.update(dt * 0.5, this.particles, this.platform, sound);
        }
    }

    _hazardProximity(playerHB, hazardHB) {
        const px = playerHB.x + playerHB.width  / 2;
        const py = playerHB.y + playerHB.height / 2;
        const hx = hazardHB.x + hazardHB.width  / 2;
        const hy = hazardHB.y + hazardHB.height / 2;
        return Math.hypot(px - hx, py - hy);
    }

    checkCollision(rect1, rect2) {
        return (
            rect1.x < rect2.x + rect2.width  &&
            rect1.x + rect1.width  > rect2.x &&
            rect1.y < rect2.y + rect2.height &&
            rect1.y + rect1.height > rect2.y
        );
    }

    draw() {
        this.ctx.save();
        try {
            if (this.shakeTimer > 0 && this.shakeIntensity > 0) {
                const dx = (Math.random() - 0.5) * 2 * this.shakeIntensity;
                const dy = (Math.random() - 0.5) * 2 * this.shakeIntensity;
                this.ctx.translate(dx, dy);
            }
            if (this.state === GAME_STATE.EXPEDITION) {
                this.expedition.draw(this.ctx, this.settings?.performanceMode);
                this.particles.updateAndDraw(this.ctx, CONFIG.CANVAS_WIDTH, CONFIG.CANVAS_HEIGHT, this._lastDt || 1 / 60);
                return;
            }

            this.spaceBackground.draw(this.ctx, this.cameraOffset);

            if (this.state === GAME_STATE.INTRO) {
                const ctx = this.ctx;
                ctx.save();
                try {
                    const rocketX = CONFIG.CANVAS_WIDTH / 2;
                    const rocketY = this.rocketY;
                    ctx.fillStyle = '#ffdd33';
                    ctx.beginPath();
                    ctx.moveTo(rocketX - 12, rocketY);
                    ctx.lineTo(rocketX + 12, rocketY);
                    ctx.lineTo(rocketX, rocketY - 30);
                    ctx.closePath();
                    ctx.fill();
                    ctx.globalAlpha = 0.6;
                    const plumeHeight = 20 + Math.random() * 8;
                    const plumeGrad = ctx.createLinearGradient(rocketX, rocketY, rocketX, rocketY + plumeHeight);
                    plumeGrad.addColorStop(0, 'rgba(255,140,0,0.8)');
                    plumeGrad.addColorStop(1, 'rgba(255,0,0,0)');
                    ctx.fillStyle = plumeGrad;
                    ctx.fillRect(rocketX - 8, rocketY, 16, plumeHeight);
                } finally {
                    ctx.restore();
                }
            }

            this.particles.updateAndDraw(this.ctx, CONFIG.CANVAS_WIDTH, CONFIG.CANVAS_HEIGHT, this._lastDt || 1 / 60);
            this.platform.draw(this.ctx);
            this.floatingPlatforms.draw(this.ctx);

            if (this.state === GAME_STATE.PLAYING) {
                this.coins.draw(this.ctx);
                this.gems.draw(this.ctx);
                this.artifacts.draw(this.ctx, this.settings?.performanceMode);
                this.powerUps.draw(this.ctx);
                this.rageBait.draw(this.ctx, this.player);
                this.boss.draw(this.ctx, this.settings?.performanceMode);
                if (this.activeMode.id === 'challenge') {
                    this.dragons.draw(this.ctx, this.settings?.performanceMode);
                }
                for (const ft of this.floatingTexts) {
                    ft.draw(this.ctx);
                }
            }

            this.difficulty.draw(this.ctx);

            if (this.state === GAME_STATE.PLAYING || this.state === GAME_STATE.MENU) {
                // PB Ghost disabled during gameplay per user request
                const shieldActive = (this.state === GAME_STATE.PLAYING) && this.energy.shieldActive;
                if (this.state === GAME_STATE.PLAYING && this.activeWorld.id === 'moon') {
                    this.moonEvents.drawUnderlay(this.ctx, Boolean(window.__ssLowPerf));
                }
                this.player.draw(this.ctx, this.energy, shieldActive, this.activeSkinId, {
                    worldId: this.activeWorld?.id,
                    dt: this._lastDt || 1 / 60,
                    thrusterActive: this.state === GAME_STATE.PLAYING && this.dashActiveTimer > 0
                });
                if (this.state === GAME_STATE.PLAYING && this.activeMode.id === 'challenge') {
                    this.dragons.drawPlayerShield(this.ctx, this.player);
                }
                if (this.state === GAME_STATE.PLAYING && this.activeWorld.id === 'moon') {
                    this.moonEvents.draw(this.ctx, Boolean(window.__ssLowPerf), { skipUnderlay: true });
                }
                if (this.state === GAME_STATE.PLAYING && isPopaliWorldEnabled(this.activeWorld.id)) {
                    this.popaliRenderer.draw(this.ctx, this.popali.getRenderSnapshot(), {
                        dt: this._lastDt || 1 / 60,
                        lowPerf: Boolean(window.__ssLowPerf),
                        reducedMotion: Boolean(this.settings?.reducedMotion)
                    });
                }
            }
        } finally {
            this.ctx.restore();
        }
    }
}
