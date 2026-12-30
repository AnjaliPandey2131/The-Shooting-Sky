/* -------------------------------------------------------------
   SHOOTING SKY — Moon Base: CONNECTED EVENT COORDINATOR
   Single authoritative state machine governing:
     IDLE
       -> ASTEROID_EVENT     (MoonAsteroidImpactManager, full lifecycle)
       -> ENERGY_ABSORPTION  (cinematic crater energy transfer into deep core)
       -> PLASMA_EVENT       (MoonPlasmaDischargeManager, full lifecycle)
       -> RECOVERY           (calm post-event settling)
       -> COOLDOWN           (peaceful 45–60s exploration interval)
       -> IDLE               (ready for next cycle)

   Guarantees:
   - Strictly ONE major environmental event active at any time.
   - Zero overlap between asteroid & plasma events.
   - Next cycle is scheduled relative to FULL completion of the previous cycle.
   - Deterministic under Daily Seed RNG.
   - Strictly inert outside Moon Base ('moon').
   ------------------------------------------------------------- */

import { CONFIG } from '../../config.js';
import { MoonAsteroidImpactManager, ASTEROID_PHASE } from './asteroidImpact.js';
import { MoonPlasmaDischargeManager, PLASMA_PHASE } from './plasmaDischarge.js';

export const MOON_EVENT_PHASE = Object.freeze({
    IDLE: 'idle',
    ASTEROID_EVENT: 'asteroid_event',
    ENERGY_ABSORPTION: 'energy_absorption',
    PLASMA_EVENT: 'plasma_event',
    RECOVERY: 'recovery',
    COOLDOWN: 'cooldown'
});

/**
 * Initial configurable balancing values (relative durations, never hardcoded absolute timestamps).
 *   - firstAsteroidSec: ~30s of active gameplay before Cycle 1 starts
 *   - plasmaStartAfterAsteroidSec: ~15s after COMPLETE asteroid finish (inclusive of absorption!)
 *   - postPlasmaCooldownMinSec / MaxSec: 45–60s peaceful lunar interval after plasma recovery
 */
export const MOON_EVENT_TIMING = Object.freeze({
    firstAsteroidSec: 30,
    absorptionDurationSec: 6.0,
    absorptionCompleteNoticeSec: 2.2,
    plasmaStartAfterAsteroidSec: 15,
    coordinatorRecoverySec: 1.5,
    postPlasmaCooldownMinSec: 45,
    postPlasmaCooldownMaxSec: 60
});

function createCraterVeins(rng, count = 8) {
    const veins = [];
    for (let i = 0; i < count; i++) {
        const dir = i % 2 === 0 ? -1 : 1;
        const pts = [{ x: dir * (12 + rng() * 18), y: 2 + rng() * 4 }];
        let cx = pts[0].x;
        let cy = pts[0].y;
        const segs = 4;
        for (let s = 0; s < segs; s++) {
            cx += dir * (22 + rng() * 34);
            cy += 8 + rng() * 16;
            pts.push({ x: cx, y: Math.min(82, cy) });
        }
        veins.push({ pts, offset: rng() * Math.PI * 2 });
    }
    return veins;
}

function tracePolyline(ctx, pts) {
    if (!pts || pts.length < 2) return;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
}

export class MoonEventCoordinator {
    constructor(timingOverrides = {}) {
        this.timing = { ...MOON_EVENT_TIMING, ...timingOverrides };
        // Coordinator strictly owns both managers; asteroid auto-scheduling is OFF.
        this.asteroid = new MoonAsteroidImpactManager({ autoSchedule: false });
        this.plasma = new MoonPlasmaDischargeManager();
        this.reset();
    }

    reset(rngFn = null) {
        this.rng = typeof rngFn === 'function' ? rngFn : Math.random;
        this.phase = MOON_EVENT_PHASE.IDLE;
        this.phaseElapsed = 0;
        this.activeGameplayTime = 0;
        this.nextCycleDelay = this.timing.firstAsteroidSec;
        this.cooldownRemaining = 0;
        this.cycleCount = 0;

        // Crater absorption narrative state
        this.absorptionCraterX = CONFIG.CANVAS_WIDTH * 0.5;
        this.absorptionVeins = [];
        this.absorptionCompleteShown = false;
        this.absorptionSoundPlayed = false;

        // Reset both child managers with the exact same RNG source for Daily Seed determinism
        this.asteroid.reset(this.rng);
        this.plasma.reset(this.rng);
    }

    get stateSnapshot() {
        return {
            phase: this.phase,
            asteroidPhase: this.asteroid.phase,
            plasmaPhase: this.plasma.phase,
            cycleCount: this.cycleCount,
            activeGameplayTime: this.activeGameplayTime,
            cooldownRemaining: this.cooldownRemaining,
            phaseElapsed: this.phaseElapsed
        };
    }

    /**
     * Triggers the Asteroid Impact cycle immediately ONLY when idle/cooldown.
     * Refuses to interrupt any active event.
     */
    triggerAsteroidNow() {
        if (this.phase !== MOON_EVENT_PHASE.IDLE && this.phase !== MOON_EVENT_PHASE.COOLDOWN) {
            return false;
        }
        this._enterAsteroidEvent();
        return true;
    }

    /**
     * Localhost preview helper: safely transitions to a specific chapter for visual QA.
     * Not used during normal gameplay.
     */
    forcePreviewAbsorption(craterX = CONFIG.CANVAS_WIDTH * 0.5) {
        this.asteroid.reset(this.rng);
        this.plasma.reset(this.rng);
        this.absorptionCraterX = craterX;
        this._enterAbsorption();
        return true;
    }

    forcePreviewPlasma(crackX = CONFIG.CANVAS_WIDTH * 0.5) {
        this.asteroid.reset(this.rng);
        this.plasma.reset(this.rng);
        this.phase = MOON_EVENT_PHASE.PLASMA_EVENT;
        this.phaseElapsed = 0;
        return this.plasma.triggerNow(crackX);
    }

    _enterAsteroidEvent() {
        this.phase = MOON_EVENT_PHASE.ASTEROID_EVENT;
        this.phaseElapsed = 0;
        this.cooldownRemaining = 0;
        this.cycleCount += 1;
        this.plasma.reset(this.rng);
        this.asteroid.triggerNow(this.activeGameplayTime);
    }

    _enterAbsorption() {
        this.phase = MOON_EVENT_PHASE.ENERGY_ABSORPTION;
        this.phaseElapsed = 0;
        this.absorptionCompleteShown = false;
        this.absorptionSoundPlayed = false;
        this.absorptionVeins = createCraterVeins(this.rng, 8);
    }

    _enterPlasmaEvent() {
        this.phase = MOON_EVENT_PHASE.PLASMA_EVENT;
        this.phaseElapsed = 0;
        this.absorptionVeins = [];
        // Keep plasma crack near the player's zone or subtly offset from the crater for dramatic variety
        const offset = (this.rng() - 0.5) * 260;
        const crackX = Math.max(260, Math.min(CONFIG.CANVAS_WIDTH - 260, this.absorptionCraterX + offset));
        this.plasma.triggerNow(crackX);
    }

    _enterRecovery() {
        this.phase = MOON_EVENT_PHASE.RECOVERY;
        this.phaseElapsed = 0;
    }

    _enterCooldown() {
        this.phase = MOON_EVENT_PHASE.COOLDOWN;
        this.phaseElapsed = 0;
        const span = Math.max(0, this.timing.postPlasmaCooldownMaxSec - this.timing.postPlasmaCooldownMinSec);
        this.cooldownRemaining = this.timing.postPlasmaCooldownMinSec + this.rng() * span;
    }

    update(dt, survivalTime, playerHitbox, energyManager, sound, worldId = 'moon') {
        // Double safety gate: NEVER run or tick outside Moon Base.
        if (worldId !== 'moon') {
            return { hitPlayer: false, shake: null };
        }
        const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 1 / 60;
        this.activeGameplayTime += safeDt;
        this.phaseElapsed += safeDt;

        switch (this.phase) {
            case MOON_EVENT_PHASE.IDLE: {
                if (this.activeGameplayTime >= this.nextCycleDelay) {
                    this._enterAsteroidEvent();
                }
                return { hitPlayer: false, shake: null };
            }

            case MOON_EVENT_PHASE.ASTEROID_EVENT: {
                // Guarantee plasma cannot start during asteroid phases
                const astRes = this.asteroid.update(safeDt, this.activeGameplayTime, playerHitbox, energyManager, sound);
                if (astRes.justCompleted) {
                    this.absorptionCraterX = this.asteroid.lastImpactX;
                    this._enterAbsorption();
                }
                return {
                    hitPlayer: Boolean(astRes.hitPlayer),
                    hitCause: astRes.hitCause || 'Struck by an Asteroid Fragment!',
                    shake: astRes.shake || null
                };
            }

            case MOON_EVENT_PHASE.ENERGY_ABSORPTION: {
                if (!this.absorptionSoundPlayed) {
                    this.absorptionSoundPlayed = true;
                    sound?.playCoreAbsorption?.();
                }
                if (this.phaseElapsed >= this.timing.absorptionDurationSec) {
                    this.absorptionCompleteShown = true;
                }
                // Wait until the FULL post-asteroid interval (inclusive of absorption) completes
                if (this.phaseElapsed >= this.timing.plasmaStartAfterAsteroidSec) {
                    this._enterPlasmaEvent();
                }
                return { hitPlayer: false, shake: null };
            }

            case MOON_EVENT_PHASE.PLASMA_EVENT: {
                // Guarantee asteroid cannot restart while plasma is active
                const pRes = this.plasma.update(safeDt, playerHitbox, energyManager, sound);
                if (pRes.justCompleted) {
                    this._enterRecovery();
                }
                return {
                    hitPlayer: Boolean(pRes.hitPlayer),
                    hitCause: pRes.hitCause || 'Struck by Deep Core Plasma Discharge!',
                    shake: pRes.shake || null
                };
            }

            case MOON_EVENT_PHASE.RECOVERY: {
                if (this.phaseElapsed >= this.timing.coordinatorRecoverySec) {
                    this._enterCooldown();
                }
                return { hitPlayer: false, shake: null };
            }

            case MOON_EVENT_PHASE.COOLDOWN: {
                this.cooldownRemaining -= safeDt;
                if (this.cooldownRemaining <= 0) {
                    this._enterAsteroidEvent();
                }
                return { hitPlayer: false, shake: null };
            }

            default:
                this.phase = MOON_EVENT_PHASE.IDLE;
                return { hitPlayer: false, shake: null };
        }
    }

    drawUnderlay(ctx, lowPerf = false) {
        if (this.phase === MOON_EVENT_PHASE.ENERGY_ABSORPTION) {
            this._drawAbsorptionUnderlay(ctx, lowPerf);
            return;
        }
        if (this.phase === MOON_EVENT_PHASE.PLASMA_EVENT) {
            this.plasma.drawUnderlay(ctx, lowPerf);
        }
    }

    draw(ctx, lowPerf = false, options = {}) {
        if (this.phase === MOON_EVENT_PHASE.ASTEROID_EVENT) {
            this.asteroid.draw(ctx, lowPerf);
            return;
        }
        if (this.phase === MOON_EVENT_PHASE.ENERGY_ABSORPTION) {
            if (!options.skipUnderlay) this._drawAbsorptionUnderlay(ctx, lowPerf);
            this._drawAbsorptionBanner(ctx, lowPerf);
            return;
        }
        if (this.phase === MOON_EVENT_PHASE.PLASMA_EVENT) {
            this.plasma.draw(ctx, lowPerf, options);
        }
    }

    _drawAbsorptionUnderlay(ctx, lowPerf) {
        const dur = this.timing.absorptionDurationSec;
        if (this.phaseElapsed > dur + 0.5) return; // Surface fully calm after absorption finishes

        const t = Math.max(0, Math.min(1, this.phaseElapsed / dur));
        // Fade in gently -> peak around 35%-70% -> settle calmly by 100%
        const envelope = t < 0.2
            ? t / 0.2
            : t > 0.78
                ? Math.max(0, (1 - t) / 0.22)
                : 1;
        const cx = this.absorptionCraterX;
        const gy = CONFIG.GROUND_Y;

        ctx.save();

        // 1. Faintly glowing impact crater
        const cGrad = ctx.createRadialGradient(cx, gy + 4, 6, cx, gy + 4, 108);
        cGrad.addColorStop(0, `rgba(196, 181, 253, ${envelope * 0.75})`);
        cGrad.addColorStop(0.36, `rgba(56, 189, 248, ${envelope * 0.45})`);
        cGrad.addColorStop(0.70, `rgba(109, 40, 217, ${envelope * 0.22})`);
        cGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = cGrad;
        ctx.beginPath();
        ctx.ellipse(cx, gy + 4, 118, 28, 0, 0, Math.PI * 2);
        ctx.fill();

        // Brief subtle red & blue surface pulse near the end of energy transfer (62%–86%)
        if (t > 0.62 && t < 0.88) {
            const rb = Math.sin(((t - 0.62) / 0.26) * Math.PI);
            const rGrad = ctx.createLinearGradient(0, gy - 12, 0, gy + 70);
            rGrad.addColorStop(0, `rgba(244, 63, 94, ${rb * 0.22})`);
            rGrad.addColorStop(0.5, `rgba(56, 189, 248, ${rb * 0.26})`);
            rGrad.addColorStop(1, 'rgba(15, 23, 42, 0)');
            ctx.fillStyle = rGrad;
            ctx.fillRect(0, gy - 12, CONFIG.CANVAS_WIDTH, 82);
        }

        // Scorched crater bowl fading gracefully as energy sinks beneath surface
        ctx.fillStyle = `rgba(15, 23, 42, ${envelope * 0.72})`;
        ctx.beginPath();
        ctx.ellipse(cx, gy + 6, 54, 11, 0, 0, Math.PI * 2);
        ctx.fill();

        // 2. Blue-violet electrical streams flowing outward & sinking into lunar cracks
        const veinLimit = lowPerf ? 4 : this.absorptionVeins.length;
        for (let i = 0; i < veinLimit; i++) {
            const v = this.absorptionVeins[i];
            const pts = v.pts.map((p) => ({ x: cx + p.x, y: gy + p.y }));
            ctx.strokeStyle = `rgba(96, 165, 250, ${envelope * 0.50})`;
            ctx.lineWidth = 3.2;
            tracePolyline(ctx, pts);
            ctx.stroke();

            ctx.strokeStyle = `rgba(196, 181, 253, ${envelope * 0.85})`;
            ctx.lineWidth = 1.4;
            tracePolyline(ctx, pts);
            ctx.stroke();

            // Traveling energy bead moving outward & disappearing beneath the lunar crust
            const beadT = ((this.phaseElapsed * 0.65 + v.offset / (Math.PI * 2)) % 1);
            const segIdx = Math.min(pts.length - 2, Math.floor(beadT * (pts.length - 1)));
            const localT = (beadT * (pts.length - 1)) - segIdx;
            const p0 = pts[segIdx];
            const p1 = pts[segIdx + 1];
            const bx = p0.x + (p1.x - p0.x) * localT;
            const by = p0.y + (p1.y - p0.y) * localT;
            const beadAlpha = envelope * (1 - beadT * 0.75);

            ctx.fillStyle = `rgba(224, 242, 254, ${beadAlpha})`;
            ctx.beginPath();
            ctx.arc(bx, by, 3.0, 0, Math.PI * 2);
            ctx.fill();
        }

        ctx.restore();
    }

    _drawAbsorptionBanner(ctx, lowPerf) {
        const dur = this.timing.absorptionDurationSec;
        const noticeDur = this.timing.absorptionCompleteNoticeSec;
        const isCompleteMsg = this.phaseElapsed >= dur;
        if (isCompleteMsg && this.phaseElapsed > dur + noticeDur) {
            return; // Calm suspense window before plasma crack
        }

        const w = 486;
        const h = isCompleteMsg ? 74 : 96;
        const x = (CONFIG.CANVAS_WIDTH - w) / 2;
        const y = 104;
        const alpha = isCompleteMsg
            ? Math.min(1, Math.min((this.phaseElapsed - dur) / 0.25, (dur + noticeDur - this.phaseElapsed) / 0.45))
            : Math.min(1, Math.min(this.phaseElapsed / 0.4, (dur - this.phaseElapsed + 0.3) / 0.4));
        if (alpha <= 0.02) return;

        ctx.save();
        ctx.globalAlpha = alpha;

        ctx.fillStyle = 'rgba(10, 14, 28, 0.86)';
        ctx.beginPath();
        ctx.roundRect ? ctx.roundRect(x, y, w, h, 10) : ctx.rect(x, y, w, h);
        ctx.fill();

        const borderColor = isCompleteMsg ? '#38bdf8' : '#8b5cf6';
        ctx.strokeStyle = borderColor;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect ? ctx.roundRect(x, y, w, h, 10) : ctx.rect(x, y, w, h);
        ctx.stroke();

        // Corner accents matching existing lunar warning panels
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2.6;
        const c = 12;
        ctx.beginPath();
        ctx.moveTo(x, y + c); ctx.lineTo(x, y); ctx.lineTo(x + c, y);
        ctx.moveTo(x + w - c, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + c);
        ctx.moveTo(x, y + h - c); ctx.lineTo(x, y + h); ctx.lineTo(x + c, y + h);
        ctx.moveTo(x + w - c, y + h); ctx.lineTo(x + w, y + h); ctx.lineTo(x + w, y + h - c);
        ctx.stroke();

        // Subtle glowing pulse core icon
        const ix = x + 40;
        const iy = y + h * 0.5;
        const p = 0.65 + 0.35 * Math.sin(this.phaseElapsed * 8);
        ctx.fillStyle = isCompleteMsg ? 'rgba(56, 189, 248, 0.25)' : `rgba(139, 92, 246, ${0.24 * p})`;
        ctx.beginPath();
        ctx.arc(ix, iy, 18, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = isCompleteMsg ? '#7dd3fc' : '#c4b5fd';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(ix, iy, 10 + (lowPerf ? 0 : p * 3), 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#e0f2fe';
        ctx.beginPath();
        ctx.arc(ix, iy, 4.5, 0, Math.PI * 2);
        ctx.fill();

        const tx = x + 74;
        ctx.textAlign = 'left';
        if (isCompleteMsg) {
            ctx.fillStyle = '#7dd3fc';
            ctx.font = '800 15px Orbitron, "Space Grotesk", sans-serif';
            ctx.fillText('CORE ENERGY ACCUMULATION COMPLETE', tx, y + 36);
            ctx.fillStyle = '#cbd5e1';
            ctx.font = '600 11px "Space Mono", monospace';
            ctx.fillText('LUNAR SUBSURFACE STABILIZING...', tx, y + 54);
        } else {
            ctx.fillStyle = '#c4b5fd';
            ctx.font = '800 16px Orbitron, "Space Grotesk", sans-serif';
            ctx.fillText('LUNAR CORE ENERGY ABSORPTION', tx, y + 30);

            ctx.fillStyle = '#e0f2fe';
            ctx.font = '700 11px "Space Mono", monospace';
            ctx.fillText('IMPACT ENERGY DETECTED.', tx, y + 50);

            ctx.fillStyle = '#93c5fd';
            ctx.font = '600 10.5px "Space Mono", monospace';
            ctx.fillText('ENERGY TRANSFER TO DEEP CORE IN PROGRESS.', tx, y + 66);

            // Absorption progress bar
            const barW = w - (tx - x) - 20;
            const prog = Math.max(0, Math.min(1, this.phaseElapsed / dur));
            ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
            ctx.fillRect(tx, y + 76, barW, 6);
            const grad = ctx.createLinearGradient(tx, 0, tx + barW, 0);
            grad.addColorStop(0, '#8b5cf6');
            grad.addColorStop(1, '#38bdf8');
            ctx.fillStyle = grad;
            ctx.fillRect(tx, y + 76, barW * prog, 6);
        }

        ctx.restore();
    }
}

export { ASTEROID_PHASE, PLASMA_PHASE };
