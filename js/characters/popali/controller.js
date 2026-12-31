/* -------------------------------------------------------------
   SHOOTING SKY — Popali Communication Controller
   Pure state machine enforcing:
     - STRICT ONCE-PER-STAGE appearance rule.
     - Single appearance scheduled within the first 30 seconds of each stage.
     - Event-priority selection of ONE dialogue + matching expression.
     - Dynamic safe upper-screen placement (top-left, top-right, top-centre)
       locked for the full appearance.
     - Clean stage/run/world reset semantics.
     - Future-world gating (only earth & moon active).
   ------------------------------------------------------------- */

import { CONFIG } from '../../config.js';
import {
    POPALI_DIALOGUES,
    POPALI_EVENT_PRIORITY,
    POPALI_WORLD_PROFILES,
    isPopaliWorldEnabled
} from './dialogue.js';
import { PlayerBehaviourObserver } from './observer.js';

export const POPALI_TIMING = Object.freeze({
    FIRST_30S_WINDOW: 30.0,
    SCHEDULE_MIN_S: 5.0,       // Natural delay after stage start (never frame 1)
    SCHEDULE_MAX_S: 17.5,      // Leaves room for full ~4.7s sequence inside first 30s
    URGENT_MIN_DELAY_S: 2.2,   // Earliest pull-forward for urgent events
    PARTICLES_DURATION_S: 0.48,
    MATERIALIZE_DURATION_S: 0.56,
    SPEAKING_DURATION_S: 2.95, // ~3.5s visible core (total ~4.75s)
    EXIT_DURATION_S: 0.76,
    CHARS_PER_SEC: 36
});

export const POPALI_TOTAL_DURATION_S =
    POPALI_TIMING.PARTICLES_DURATION_S +
    POPALI_TIMING.MATERIALIZE_DURATION_S +
    POPALI_TIMING.SPEAKING_DURATION_S +
    POPALI_TIMING.EXIT_DURATION_S;

/**
 * Candidate safe upper-screen anchor positions on virtual 1280×720 canvas.
 * Seated strictly below the top HUD bar (y ≈ 0..84) and well above the ground.
 */
export const POPALI_SLOTS = Object.freeze([
    Object.freeze({ id: 'top-left',   x: 118, y: 186, cloudSide: 'right' }),
    Object.freeze({ id: 'top-right',  x: 1162, y: 186, cloudSide: 'left' }),
    Object.freeze({ id: 'top-centre', x: 640, y: 182, cloudSide: 'below' })
]);

export const POPALI_PHASE = Object.freeze({
    IDLE: 'idle',
    PARTICLES: 'particles',
    MATERIALIZE: 'materialize',
    SPEAKING: 'speaking',
    EXIT: 'exit',
    DONE: 'done'
});

export class PopaliController {
    constructor(options = {}) {
        this.rng = typeof options.rng === 'function' ? options.rng : Math.random;
        this.observer = new PlayerBehaviourObserver();
        this._runEpoch = 0;
        this._shownStages = new Set();
        this._usedDialogueIds = new Set();
        this._lastSlotId = null;
        this.resetRun('earth', 0);
    }

    _stageKey(stageIndex = this.stageIndex) {
        return `${this._runEpoch}:${this.worldId}:${stageIndex}`;
    }

    /** Reset full run memory (new game, restart, world/mode switch). */
    resetRun(worldId = 'earth', stageIndex = 0, rngFn = null) {
        if (typeof rngFn === 'function') this.rng = rngFn;
        this._runEpoch += 1;
        this.worldId = worldId || 'earth';
        this.enabled = isPopaliWorldEnabled(this.worldId);
        this._shownStages.clear();
        this._usedDialogueIds.clear();
        this._lastSlotId = null;
        this.observer.resetRun();
        this._initStage(stageIndex);
    }

    /** Called when transitioning to a new stage index. */
    onStageChange(newStageIndex) {
        if (newStageIndex === this.stageIndex) return;
        this._initStage(newStageIndex);
    }

    _initStage(stageIndex) {
        this.stageIndex = Number.isInteger(stageIndex) && stageIndex >= 0 ? stageIndex : 0;
        this.stageElapsed = 0;
        this.observer.resetStage();
        this.phase = POPALI_PHASE.IDLE;
        this.phaseTimer = 0;
        this.totalActiveTimer = 0;
        this.hasAppearedThisStage = this._shownStages.has(this._stageKey(this.stageIndex));
        this.activeMessage = null;
        this.activeEvent = null;
        this.activeExpression = null;
        this.activeSlot = null;
        this.justStartedAppearance = false;
        this.justStartedExit = false;

        // Schedule ONE appearance naturally inside the first 30s of the stage
        const span = POPALI_TIMING.SCHEDULE_MAX_S - POPALI_TIMING.SCHEDULE_MIN_S;
        const rawDelay = POPALI_TIMING.SCHEDULE_MIN_S + this.rng() * span;
        // Clamp strictly so entire animation finishes inside the 30s stage window
        const maxStart = POPALI_TIMING.FIRST_30S_WINDOW - POPALI_TOTAL_DURATION_S - 0.5;
        this.scheduledAt = Math.min(rawDelay, maxStart);
    }

    /** Convenience hooks forwarded to the behaviour observer. */
    recordCoinPickup(count = 1) { if (this.enabled) this.observer.recordCoinPickup(count); }
    recordRarePickup(count = 1) { if (this.enabled) this.observer.recordRarePickup(count); }
    recordDodge(count = 1)      { if (this.enabled) this.observer.recordDodge(count); }
    recordSurvivedAttack()      { if (this.enabled) this.observer.recordSurvivedAttack(); }
    recordBossActive()          { if (this.enabled) this.observer.recordBossActive(); }

    /**
     * Advance Popali state machine once per gameplay frame.
     * Zero side effects when disabled (mars, cyber, abyss, expedition).
     */
    update(dt, ctx = {}) {
        this.justStartedAppearance = false;
        this.justStartedExit = false;

        if (!this.enabled || !Number.isFinite(dt) || dt <= 0) {
            return { active: false, phase: POPALI_PHASE.IDLE };
        }

        // Sync stage transition if engine stage changed
        if (Number.isInteger(ctx.stageIndex) && ctx.stageIndex !== this.stageIndex) {
            this.onStageChange(ctx.stageIndex);
        }

        this.stageElapsed += dt;
        this.observer.update(dt, ctx.player, ctx);

        // If already shown & finished this stage, never appear again
        if (this.hasAppearedThisStage && this.phase === POPALI_PHASE.DONE) {
            return { active: false, phase: POPALI_PHASE.DONE };
        }

        // Waiting for the single scheduled appearance within first 30s
        if (this.phase === POPALI_PHASE.IDLE) {
            if (this.hasAppearedThisStage) {
                this.phase = POPALI_PHASE.DONE;
                return { active: false, phase: POPALI_PHASE.DONE };
            }

            // Safety: if somehow past the 30s window, skip gracefully
            if (this.stageElapsed > POPALI_TIMING.FIRST_30S_WINDOW - 1.0) {
                this._markStageDone();
                return { active: false, phase: POPALI_PHASE.DONE };
            }

            const urgentReady =
                this.stageElapsed >= POPALI_TIMING.URGENT_MIN_DELAY_S &&
                this.observer.hasUrgentEvent();

            if (this.stageElapsed >= this.scheduledAt || urgentReady) {
                this._beginAppearance(ctx);
            }
            return {
                active: this.isVisible,
                phase: this.phase,
                justStarted: this.justStartedAppearance
            };
        }

        // Drive active appearance sequence
        this.phaseTimer += dt;
        this.totalActiveTimer += dt;

        if (this.phase === POPALI_PHASE.PARTICLES && this.phaseTimer >= POPALI_TIMING.PARTICLES_DURATION_S) {
            this.phase = POPALI_PHASE.MATERIALIZE;
            this.phaseTimer = 0;
        } else if (this.phase === POPALI_PHASE.MATERIALIZE && this.phaseTimer >= POPALI_TIMING.MATERIALIZE_DURATION_S) {
            this.phase = POPALI_PHASE.SPEAKING;
            this.phaseTimer = 0;
        } else if (this.phase === POPALI_PHASE.SPEAKING && this.phaseTimer >= POPALI_TIMING.SPEAKING_DURATION_S) {
            this.phase = POPALI_PHASE.EXIT;
            this.phaseTimer = 0;
            this.justStartedExit = true;
        } else if (this.phase === POPALI_PHASE.EXIT && this.phaseTimer >= POPALI_TIMING.EXIT_DURATION_S) {
            this.phase = POPALI_PHASE.DONE;
            this.phaseTimer = 0;
            this.activeMessage = null;
            this.activeEvent = null;
            this.activeSlot = null;
        }

        return {
            active: this.isVisible,
            phase: this.phase,
            justStarted: this.justStartedAppearance,
            justExited: this.justStartedExit
        };
    }

    get isVisible() {
        return (
            this.phase === POPALI_PHASE.PARTICLES ||
            this.phase === POPALI_PHASE.MATERIALIZE ||
            this.phase === POPALI_PHASE.SPEAKING ||
            this.phase === POPALI_PHASE.EXIT
        );
    }

    _markStageDone() {
        this.hasAppearedThisStage = true;
        this._shownStages.add(this._stageKey(this.stageIndex));
        this.phase = POPALI_PHASE.DONE;
    }

    _beginAppearance(ctx = {}, forcedEvent = null, forcedSlotId = null) {
        const key = this._stageKey(this.stageIndex);
        if (!forcedEvent && (this.hasAppearedThisStage || this._shownStages.has(key))) {
            return false;
        }

        const chosenEvent = forcedEvent || this._selectBestEvent();
        const entry = this._pickDialogueForEvent(chosenEvent);
        if (!entry) return false;

        this.hasAppearedThisStage = true;
        this._shownStages.add(key);
        this.activeEvent = chosenEvent;
        this.activeMessage = entry.text;
        this.activeExpression = entry.expression;
        this._usedDialogueIds.add(entry.id);
        this.activeSlot = this._selectSafeSlot(ctx, forcedSlotId);
        this._lastSlotId = this.activeSlot.id;

        this.phase = POPALI_PHASE.PARTICLES;
        this.phaseTimer = 0;
        this.totalActiveTimer = 0;
        this.justStartedAppearance = true;
        return true;
    }

    /** Strictly for localhost dev preview debugging. */
    forcePreviewAppearance(eventType = null, slotId = null, ctx = {}) {
        if (!this.enabled) return false;
        return this._beginAppearance(ctx, eventType || this._selectBestEvent(), slotId);
    }

    _selectBestEvent() {
        const available = this.observer.getAvailableEvents();
        let best = 'world_intro';
        let bestScore = -1;
        for (const ev of available) {
            const p = POPALI_EVENT_PRIORITY[ev] ?? 0;
            if (p > bestScore) {
                bestScore = p;
                best = ev;
            }
        }
        return best;
    }

    _pickDialogueForEvent(eventKey) {
        const lib = POPALI_DIALOGUES[this.worldId];
        if (!lib) return null;
        const pool = lib[eventKey] || lib.world_intro || lib.ambient;
        if (!Array.isArray(pool) || pool.length === 0) return null;

        const unused = pool.filter((item) => !this._usedDialogueIds.has(item.id));
        const candidates = unused.length > 0 ? unused : pool;
        const idx = Math.floor(this.rng() * candidates.length) % candidates.length;
        return candidates[idx];
    }

    /**
     * Dynamically chooses top-left, top-right, or top-centre based on
     * clearance from HUD overlays, Moon Base center alert, player, hazards & boss.
     * Locked for the entire appearance (never jumps around while visible).
     */
    _selectSafeSlot(ctx = {}, forcedSlotId = null) {
        if (forcedSlotId) {
            const match = POPALI_SLOTS.find((s) => s.id === forcedSlotId);
            if (match) return { ...match };
        }

        const worldW = Number.isFinite(ctx.worldWidth) ? ctx.worldWidth : CONFIG.CANVAS_WIDTH;
        const player = ctx.player || null;
        const px = player ? player.x + (player.width || 30) * 0.5 : worldW * 0.5;
        const py = player ? player.y + (player.height || 76) * 0.5 : CONFIG.GROUND_Y - 40;
        const hazards = Array.isArray(ctx.hazards) ? ctx.hazards : [];
        const warnings = Array.isArray(ctx.warnings) ? ctx.warnings : [];
        const boss = ctx.boss || null;
        const moonAlertActive = Boolean(ctx.moonAlertActive);
        const bossActive = Boolean(ctx.bossActive || boss);

        let bestSlot = POPALI_SLOTS[0];
        let bestScore = -Infinity;

        for (const slot of POPALI_SLOTS) {
            let score = 0;

            // Avoid overlapping top-centre HUD expansions (boss bar, Moon event alerts)
            if (slot.id === 'top-centre' && (bossActive || moonAlertActive)) {
                score -= 220;
            }

            // Prefer variation across stages
            if (slot.id !== this._lastSlotId) {
                score += 22;
            } else {
                score -= 18;
            }

            // Keep distance from player (especially if player jumped high)
            const distPlayer = Math.hypot(slot.x - px, slot.y - py);
            score += Math.min(260, distPlayer * 0.45);
            if (py < 310 && Math.abs(slot.x - px) < 180) {
                score -= 160;
            }

            // Penalize hazards currently near or entering this upper slot
            for (const h of hazards) {
                const hd = Math.hypot((h.x || 0) - slot.x, (h.y || 0) - slot.y);
                if (hd < 170) score -= (170 - hd) * 0.9;
            }

            // Penalize active meteor-wave or targeted warnings aligned with this slot
            for (const w of warnings) {
                const wx = w.targetX ?? w.spawnX ?? 0;
                if (Math.abs(wx - slot.x) < 150) score -= 120;
            }

            // Keep away from boss patrol position
            if (boss && Math.hypot((boss.x || 0) - slot.x, (boss.y || 0) - slot.y) < 220) {
                score -= 140;
            }

            // Small deterministic tie-breaker jitter so stages feel natural
            score += this.rng() * 14;

            if (score > bestScore) {
                bestScore = score;
                bestSlot = slot;
            }
        }

        // Shift top-centre gently lower when no alert/boss is present (never clips HUD)
        return {
            ...bestSlot,
            y: bestSlot.id === 'top-centre' && bossActive ? 212 : bestSlot.y
        };
    }

    getRenderSnapshot() {
        const profile = POPALI_WORLD_PROFILES[this.worldId] || POPALI_WORLD_PROFILES.earth;
        const msg = this.activeMessage || '';

        let alpha = 0;
        let scale = 1;
        let cloudAlpha = 0;
        let haloAlpha = 0;
        let glowAlpha = 0;
        let visibleChars = 0;
        let yOffset = 0;

        if (this.phase === POPALI_PHASE.PARTICLES) {
            const t = Math.min(1, this.phaseTimer / POPALI_TIMING.PARTICLES_DURATION_S);
            haloAlpha = t * 0.75;
            glowAlpha = t * 0.9;
            alpha = 0;
            scale = 0.84;
            yOffset = 10 * (1 - t);
        } else if (this.phase === POPALI_PHASE.MATERIALIZE) {
            const t = Math.min(1, this.phaseTimer / POPALI_TIMING.MATERIALIZE_DURATION_S);
            const ease = 1 - Math.pow(1 - t, 3);
            haloAlpha = 0.75 + 0.25 * ease;
            glowAlpha = 0.9 - 0.15 * ease;
            alpha = ease;
            scale = 0.86 + 0.14 * ease;
            yOffset = 12 * (1 - ease);
        } else if (this.phase === POPALI_PHASE.SPEAKING) {
            const fadeInCloud = Math.min(1, this.phaseTimer / 0.26);
            const fadeOutCloud = this.phaseTimer > POPALI_TIMING.SPEAKING_DURATION_S - 0.35
                ? Math.max(0, (POPALI_TIMING.SPEAKING_DURATION_S - this.phaseTimer) / 0.35)
                : 1;
            alpha = 1;
            scale = 1;
            haloAlpha = 0.92;
            glowAlpha = 0.72;
            cloudAlpha = Math.min(fadeInCloud, fadeOutCloud);
            visibleChars = Math.min(
                msg.length,
                Math.floor(Math.max(0, this.phaseTimer - 0.08) * POPALI_TIMING.CHARS_PER_SEC)
            );
        } else if (this.phase === POPALI_PHASE.EXIT) {
            const t = Math.min(1, this.phaseTimer / POPALI_TIMING.EXIT_DURATION_S);
            const ease = t * t;
            alpha = 1 - ease;
            haloAlpha = (1 - ease) * 0.85;
            glowAlpha = (1 - ease) * 0.7;
            scale = 1 - 0.08 * ease;
            yOffset = -18 * ease;
            cloudAlpha = 0;
        }

        return {
            enabled: this.enabled,
            visible: this.isVisible,
            phase: this.phase,
            worldId: this.worldId,
            stageIndex: this.stageIndex,
            hasAppearedThisStage: this.hasAppearedThisStage,
            event: this.activeEvent,
            expression: this.activeExpression,
            message: msg,
            revealedText: msg.slice(0, visibleChars),
            slot: this.activeSlot,
            alpha,
            scale,
            cloudAlpha,
            haloAlpha,
            glowAlpha,
            yOffset,
            time: this.totalActiveTimer,
            profile
        };
    }

    getStateSnapshot() {
        return {
            worldId: this.worldId,
            enabled: this.enabled,
            stageIndex: this.stageIndex,
            stageElapsed: this.stageElapsed,
            scheduledAt: this.scheduledAt,
            hasAppearedThisStage: this.hasAppearedThisStage,
            phase: this.phase,
            activeEvent: this.activeEvent,
            activeExpression: this.activeExpression,
            activeMessage: this.activeMessage,
            activeSlotId: this.activeSlot?.id || null,
            shownStageCount: this._shownStages.size
        };
    }
}
