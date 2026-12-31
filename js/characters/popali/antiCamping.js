/* -------------------------------------------------------------
   SHOOTING SKY — Adaptive Anti-Camping System
   Fair, decoupled detector & telegraphed attack scheduler.
   Strictly separate from Popali's dialogue rendering.

   Does NOT implement its own projectile engine — returns a
   locked-trajectory warning descriptor consumed directly by
   DifficultyManager.spawnTargetedHazard().
   ------------------------------------------------------------- */

import { CONFIG } from '../../config.js';

export const ANTI_CAMPING_CONFIG = Object.freeze({
    ENABLED: true,
    CORNER_ZONE_PX: 185,          // Left: 0..185, Right: 1095..1280
    STATIONARY_MOVE_EPSILON_PX: 22,
    MEANINGFUL_MOVE_RESET_PX: 75,
    STATIONARY_THRESHOLD_S: 3.0,  // ~3s stationary triggers fair response
    CORNER_THRESHOLD_S: 4.0,      // ~4s in corner triggers fair response
    DECAY_RATE: 1.65,             // smooth decay while actively moving
    COOLDOWN_S: 6.5,              // 5–8s cooldown between targeted attacks
    BOSS_COOLDOWN_MULT: 1.5,      // gentler pacing during boss fights
    WARNING_DURATION_S: 1.35,     // visible telegraph before launch
    PROJECTILE_SPEED: 7.4,        // px/frame at 60fps (~444 px/s, dodgeable)
    PROJECTILE_RADIUS: 11,
    SPAWN_Y: -24
});

export class AdaptiveAntiCampingController {
    constructor(config = ANTI_CAMPING_CONFIG) {
        this.cfg = config;
        this.reset();
    }

    reset() {
        this.leftCornerTimer = 0;
        this.rightCornerTimer = 0;
        this.stationaryTimer = 0;
        this.cooldownTimer = 0;
        this.lastTriggerSide = null;
        this.lastTriggerReason = null;
        this.triggersThisRun = 0;

        this._anchorX = null;
        this._anchorY = null;
    }

    /**
     * Evaluates camping timers and, when threshold + cooldown allow,
     * returns a single locked-trajectory warning descriptor (no homing!).
     *
     * @param {number} dt
     * @param {object} player
     * @param {{ bossActive?: boolean, worldWidth?: number, activeTargetedCount?: number }} [ctx]
     * @returns {{ triggerAttack: boolean, warning: object|null, reason: string|null, side: string|null }}
     */
    update(dt, player, ctx = {}) {
        const result = { triggerAttack: false, warning: null, reason: null, side: null };
        if (!this.cfg.ENABLED || !player || !Number.isFinite(dt) || dt <= 0) return result;

        const worldW = Number.isFinite(ctx.worldWidth) ? ctx.worldWidth : CONFIG.CANVAS_WIDTH;
        const px = player.x + (player.width || 30) * 0.5;
        const py = player.y + (player.height || 76) * 0.5;

        if (this.cooldownTimer > 0) {
            this.cooldownTimer = Math.max(0, this.cooldownTimer - dt);
        }

        // Track anchor for stationary camping
        if (this._anchorX === null) {
            this._anchorX = px;
            this._anchorY = py;
        }
        const moveFromAnchor = Math.hypot(px - this._anchorX, py - this._anchorY);
        if (moveFromAnchor <= this.cfg.STATIONARY_MOVE_EPSILON_PX) {
            this.stationaryTimer += dt;
        } else {
            this._anchorX = px;
            this._anchorY = py;
            if (moveFromAnchor >= this.cfg.MEANINGFUL_MOVE_RESET_PX) {
                this.stationaryTimer = 0;
            } else {
                this.stationaryTimer = Math.max(0, this.stationaryTimer - dt * this.cfg.DECAY_RATE);
            }
        }

        // Track left / right corner camping
        const inLeft = px <= this.cfg.CORNER_ZONE_PX;
        const inRight = px >= worldW - this.cfg.CORNER_ZONE_PX;

        if (inLeft) {
            this.leftCornerTimer += dt;
            this.rightCornerTimer = Math.max(0, this.rightCornerTimer - dt * 2.0);
        } else if (inRight) {
            this.rightCornerTimer += dt;
            this.leftCornerTimer = Math.max(0, this.leftCornerTimer - dt * 2.0);
        } else {
            this.leftCornerTimer = Math.max(0, this.leftCornerTimer - dt * this.cfg.DECAY_RATE);
            this.rightCornerTimer = Math.max(0, this.rightCornerTimer - dt * this.cfg.DECAY_RATE);
        }

        // Do not stack attacks or fire while cooling down
        if (this.cooldownTimer > 0 || (ctx.activeTargetedCount || 0) >= 1) {
            return result;
        }

        let reason = null;
        let side = null;
        if (this.leftCornerTimer >= this.cfg.CORNER_THRESHOLD_S) {
            reason = 'corner_camping';
            side = 'left';
        } else if (this.rightCornerTimer >= this.cfg.CORNER_THRESHOLD_S) {
            reason = 'corner_camping';
            side = 'right';
        } else if (this.stationaryTimer >= this.cfg.STATIONARY_THRESHOLD_S) {
            reason = 'stationary_camping';
            side = px < worldW * 0.5 ? 'left' : 'right';
        }

        if (!reason) return result;

        // Capture target position ONCE at scheduling time — strictly NO homing after launch
        const targetX = Math.max(24, Math.min(worldW - 24, px));
        const targetY = Math.max(CONFIG.GROUND_Y - 140, Math.min(CONFIG.GROUND_Y - 18, py));

        // Launch slightly angled from upper sky above the corner so player has clear dodge lanes
        const spawnOffset = side === 'left' ? 95 : -95;
        const spawnX = Math.max(60, Math.min(worldW - 60, targetX + spawnOffset));
        const spawnY = this.cfg.SPAWN_Y;

        const dx = targetX - spawnX;
        const dy = targetY - spawnY;
        const dist = Math.hypot(dx, dy) || 1;
        const vx = (dx / dist) * this.cfg.PROJECTILE_SPEED;
        const vy = (dy / dist) * this.cfg.PROJECTILE_SPEED;

        const cdMult = ctx.bossActive ? this.cfg.BOSS_COOLDOWN_MULT : 1.0;
        this.cooldownTimer = this.cfg.COOLDOWN_S * cdMult;
        // Partially reset timers so player isn't double-punished immediately
        this.leftCornerTimer = 0;
        this.rightCornerTimer = 0;
        this.stationaryTimer = 0;
        this.lastTriggerSide = side;
        this.lastTriggerReason = reason;
        this.triggersThisRun += 1;

        result.triggerAttack = true;
        result.reason = reason;
        result.side = side;
        result.warning = {
            spawnX,
            spawnY,
            targetX,
            targetY,
            vx,
            vy,
            radius: this.cfg.PROJECTILE_RADIUS,
            duration: this.cfg.WARNING_DURATION_S,
            side,
            reason
        };
        return result;
    }

    getStateSnapshot() {
        return {
            leftCornerTimer: this.leftCornerTimer,
            rightCornerTimer: this.rightCornerTimer,
            stationaryTimer: this.stationaryTimer,
            cooldownTimer: this.cooldownTimer,
            lastTriggerSide: this.lastTriggerSide,
            lastTriggerReason: this.lastTriggerReason,
            triggersThisRun: this.triggersThisRun
        };
    }
}
