/* -------------------------------------------------------------
   SHOOTING SKY — Popali Player Behaviour Observer
   Lightweight stage-level observer consuming the real Player entity
   (works uniformly for Earth Orbit Stickman and Moon Base Astronaut).
   Zero DOM/Canvas/projectile dependencies; minimal allocations.
   ------------------------------------------------------------- */

import { CONFIG } from '../../config.js';

export const OBSERVER_TUNING = Object.freeze({
    CORNER_ZONE_PX: 185,
    STATIONARY_DIST_EPS: 22,
    STATIONARY_THRESHOLD_S: 3.0,
    CORNER_THRESHOLD_S: 4.0,
    MOVE_AWAY_RESET_PX: 80,
    ACTIVE_MOVE_DIST_PX: 260,
    QUIET_WINDOW_S: 8.5,
    LOW_ENERGY_PCT: 28,
    DODGE_THRESHOLD: 2
});

export class PlayerBehaviourObserver {
    constructor() {
        this.resetStage();
    }

    resetRun() {
        this.resetStage();
    }

    resetStage() {
        this.stageElapsed = 0;
        this.quietTimer = 0;
        this.stationaryTime = 0;
        this.leftCornerTime = 0;
        this.rightCornerTime = 0;
        this.totalDistance = 0;

        this._anchorX = null;
        this._anchorY = null;
        this._lastX = null;
        this._lastY = null;
        this._wasCornerCamping = false;
        this._campCornerSide = null;

        // Observed event flags for the current stage
        this.worldIntroSeen = true;
        this.cornerCampingSide = null;
        this.movedAfterCamping = false;
        this.stationarySeen = false;
        this.activeMovementSeen = false;
        this.coinCount = 0;
        this.rareCount = 0;
        this.dodgeCount = 0;
        this.survivedAttackSeen = false;
        this.lowHealthSeen = false;
        this.bossSeen = false;
    }

    recordCoinPickup(count = 1) {
        if (count <= 0) return;
        this.coinCount += count;
        this.quietTimer = 0;
    }

    recordRarePickup(count = 1) {
        if (count <= 0) return;
        this.rareCount += count;
        this.quietTimer = 0;
    }

    recordDodge(count = 1) {
        if (count <= 0) return;
        this.dodgeCount += count;
        this.quietTimer = 0;
    }

    recordSurvivedAttack() {
        this.survivedAttackSeen = true;
        this.quietTimer = 0;
    }

    recordBossActive() {
        this.bossSeen = true;
        this.quietTimer = 0;
    }

    /**
     * Updates tracking using the real player entity and HUD context.
     * @param {number} dt
     * @param {object} player
     * @param {{ energyPct?: number, bossActive?: boolean, worldWidth?: number }} [ctx]
     */
    update(dt, player, ctx = {}) {
        if (!player || !Number.isFinite(dt) || dt <= 0) return;

        const worldW = Number.isFinite(ctx.worldWidth) ? ctx.worldWidth : CONFIG.CANVAS_WIDTH;
        const px = player.x + (player.width || 30) * 0.5;
        const py = player.y + (player.height || 76) * 0.5;

        this.stageElapsed += dt;
        this.quietTimer += dt;

        if (this._lastX !== null) {
            const step = Math.hypot(px - this._lastX, py - this._lastY);
            this.totalDistance += step;
            if (this.totalDistance >= OBSERVER_TUNING.ACTIVE_MOVE_DIST_PX) {
                this.activeMovementSeen = true;
            }
        }
        this._lastX = px;
        this._lastY = py;

        // Stationary camping detection
        if (this._anchorX === null) {
            this._anchorX = px;
            this._anchorY = py;
        }
        const anchorDist = Math.hypot(px - this._anchorX, py - this._anchorY);
        if (anchorDist <= OBSERVER_TUNING.STATIONARY_DIST_EPS) {
            this.stationaryTime += dt;
            if (this.stationaryTime >= OBSERVER_TUNING.STATIONARY_THRESHOLD_S) {
                this.stationarySeen = true;
            }
        } else {
            this._anchorX = px;
            this._anchorY = py;
            this.stationaryTime = Math.max(0, this.stationaryTime - dt * 1.5);
        }

        // Left / right corner camping detection
        const inLeft = px <= OBSERVER_TUNING.CORNER_ZONE_PX;
        const inRight = px >= worldW - OBSERVER_TUNING.CORNER_ZONE_PX;

        if (inLeft) {
            this.leftCornerTime += dt;
            this.rightCornerTime = Math.max(0, this.rightCornerTime - dt * 2);
        } else if (inRight) {
            this.rightCornerTime += dt;
            this.leftCornerTime = Math.max(0, this.leftCornerTime - dt * 2);
        } else {
            this.leftCornerTime = Math.max(0, this.leftCornerTime - dt * 1.6);
            this.rightCornerTime = Math.max(0, this.rightCornerTime - dt * 1.6);
            // Player moved meaningfully away after corner camping
            if (this._wasCornerCamping) {
                const safeLeft = this._campCornerSide === 'left' && px >= OBSERVER_TUNING.CORNER_ZONE_PX + OBSERVER_TUNING.MOVE_AWAY_RESET_PX;
                const safeRight = this._campCornerSide === 'right' && px <= worldW - OBSERVER_TUNING.CORNER_ZONE_PX - OBSERVER_TUNING.MOVE_AWAY_RESET_PX;
                if (safeLeft || safeRight) {
                    this.movedAfterCamping = true;
                    this._wasCornerCamping = false;
                }
            }
        }

        if (this.leftCornerTime >= OBSERVER_TUNING.CORNER_THRESHOLD_S) {
            this.cornerCampingSide = 'left';
            this._wasCornerCamping = true;
            this._campCornerSide = 'left';
        } else if (this.rightCornerTime >= OBSERVER_TUNING.CORNER_THRESHOLD_S) {
            this.cornerCampingSide = 'right';
            this._wasCornerCamping = true;
            this._campCornerSide = 'right';
        }

        // Contextual state observations
        if (Number.isFinite(ctx.energyPct) && ctx.energyPct <= OBSERVER_TUNING.LOW_ENERGY_PCT) {
            this.lowHealthSeen = true;
        }
        if (ctx.bossActive) {
            this.bossSeen = true;
        }
    }

    /** Returns ONLY events that genuinely happened during the current stage. */
    getAvailableEvents() {
        const events = [];
        if (this.bossSeen) events.push('boss_encounter');
        if (this.cornerCampingSide) events.push('corner_camping');
        if (this.lowHealthSeen) events.push('low_health');
        if (this.rareCount > 0) events.push('rare_collection');
        if (this.dodgeCount >= OBSERVER_TUNING.DODGE_THRESHOLD) events.push('repeated_dodging');
        if (this.coinCount >= 2) events.push('coin_collection');
        if (this.survivedAttackSeen) events.push('survived_attack');
        if (this.movedAfterCamping) events.push('moved_after_camping');
        if (this.stationarySeen && !this.cornerCampingSide) events.push('stationary');
        if (this.activeMovementSeen) events.push('active_movement');
        if (this.worldIntroSeen) events.push('world_intro');
        if (this.quietTimer >= OBSERVER_TUNING.QUIET_WINDOW_S || events.length <= 1) {
            events.push('ambient');
        }
        return events;
    }

    /** Returns true when a high-priority event justifies pulling forward an already-scheduled appearance. */
    hasUrgentEvent() {
        return Boolean(
            this.cornerCampingSide ||
            this.lowHealthSeen ||
            this.rareCount > 0 ||
            this.bossSeen
        );
    }
}
