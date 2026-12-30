/* -------------------------------------------------------------
   SHOOTING SKY — Moon Base: DEEP CORE PLASMA DISCHARGE
   Strictly exclusive to Moon Base ('moon').
   Visual direction directly inspired by assets/images/:
     - deep blue cracks on moon's crust.jpg (electric cyan crust veins)
     - reference image for cracks.jpg (red-pink + ice-blue glowing fissure)
     - plasma energy burst from deep cracks , reference image.jpg (jagged upward core + violet/cyan branches)
     - reference of energy burst vertically.jpg (braided white-cyan vertical column + ground bloom)
     - deep cracks  and recovery as well.jpg (cooling icy-blue chasm fading to calm regolith)

   Lifecycle:
     IDLE -> CRACK_FORMING (1.6s) -> WARNING (2.0s) -> VERTICAL_BURST (1.55s)
          -> HORIZONTAL_SWEEP (2.35s) -> RESIDUAL (2.1s) -> RECOVERY (2.2s) -> IDLE

   Damage originates STRICTLY from visible active plasma rays during
   VERTICAL_BURST and HORIZONTAL_SWEEP. Zero damage during crack forming,
   warning/charging, residual glow, or recovery.
   ------------------------------------------------------------- */

import { CONFIG } from '../../config.js';

export const PLASMA_PHASE = Object.freeze({
    IDLE: 'idle',
    CRACK_FORMING: 'crack_forming',
    WARNING: 'warning',
    VERTICAL_BURST: 'vertical_burst',
    HORIZONTAL_SWEEP: 'horizontal_sweep',
    RESIDUAL: 'residual',
    RECOVERY: 'recovery'
});

export const PLASMA_TIMING = Object.freeze({
    crackFormingSec: 1.6,
    warningSec: 2.0,
    verticalBurstSec: 1.55,
    horizontalSweepSec: 2.35,
    residualSec: 2.1,
    recoverySec: 2.2
});

const VERTICAL_CORE_HALF_WIDTH = 24;
const SWEEP_BEAM_HEIGHT = 28;
const SWEEP_BEAM_LENGTH = 210;
const MAX_PARTICLES = 70;

function generateFissureGeometry(rng) {
    // Ground fracture branches spreading left & right from fissure origin (local coords, y=0 at GROUND_Y)
    const branches = [];
    const count = 8;
    for (let i = 0; i < count; i++) {
        const dir = i % 2 === 0 ? -1 : 1;
        const pts = [{ x: dir * (6 + rng() * 10), y: 2 + rng() * 4 }];
        const segs = 4 + Math.floor(rng() * 3);
        let cx = pts[0].x;
        let cy = pts[0].y;
        for (let s = 0; s < segs; s++) {
            cx += dir * (18 + rng() * 28);
            cy += 6 + rng() * 14 * (s < 2 ? 0.9 : 0.65);
            pts.push({ x: cx, y: Math.min(82, cy) });
        }
        branches.push({
            pts,
            tint: i % 3 === 0 ? 'red' : i % 3 === 1 ? 'cyan' : 'violet',
            width: 1.4 + rng() * 1.8
        });
    }

    // Small surface mound rock shards flanking the eruption mouth
    const shards = [];
    for (let i = 0; i < 8; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const dist = 16 + rng() * 52;
        const w = 10 + rng() * 16;
        const h = 7 + rng() * 13;
        shards.push({
            x: side * dist,
            w,
            h,
            lean: side * (0.15 + rng() * 0.25)
        });
    }

    return { branches, shards };
}

function generateBoltPath(rng, x1, y1, x2, y2, segments, spread) {
    const pts = [{ x: x1, y: y1 }];
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    for (let i = 1; i < segments; i++) {
        const t = i / segments;
        const env = Math.sin(t * Math.PI);
        const offset = (rng() - 0.5) * 2 * spread * env;
        pts.push({
            x: x1 + dx * t + nx * offset,
            y: y1 + dy * t + ny * offset
        });
    }
    pts.push({ x: x2, y: y2 });
    return pts;
}

function tracePolyline(ctx, pts) {
    if (!pts || pts.length < 2) return;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
}

function rectsOverlap(a, b) {
    return (
        a.x < b.x + b.width &&
        a.x + a.width > b.x &&
        a.y < b.y + b.height &&
        a.y + a.height > b.y
    );
}

export class MoonPlasmaDischargeManager {
    constructor(timingOverrides = {}) {
        this.timing = { ...PLASMA_TIMING, ...timingOverrides };
        this.reset();
    }

    get isActive() {
        return this.phase !== PLASMA_PHASE.IDLE;
    }

    reset(rngFn = null) {
        this.rng = typeof rngFn === 'function' ? rngFn : Math.random;
        this.phase = PLASMA_PHASE.IDLE;
        this.phaseTimer = 0;
        this.phaseDuration = 0;
        this.visualTime = 0;

        this.crackX = CONFIG.CANVAS_WIDTH * 0.5;
        this.crackWidth = 0;
        this.crackIntensity = 0;
        this.sweepDir = 1; // +1 right, -1 left
        this.sweepHeadX = CONFIG.CANVAS_WIDTH * 0.5;
        this.sweepStartX = CONFIG.CANVAS_WIDTH * 0.5;
        this.sweepEndX = CONFIG.CANVAS_WIDTH;
        this.fissure = null;

        this.flashAlpha = 0;
        this.sparks = [];
        this.activeDamageZones = [];
        this.eventsTriggered = 0;

        this._pendingShake = null;
        this._shieldAbsorbCooldown = 0;
        this._humPlayed = false;
        this._warnPlayed = false;
        this._burstPlayed = false;
        this._sweepPlayed = false;
        this._cracklePlayed = false;
        this._fadePlayed = false;
    }

    /**
     * Triggers the deep-core crack & plasma sequence.
     * Preferred crackX can come from the coordinator (e.g. near crater or player).
     */
    triggerNow(preferredX = null) {
        if (this.phase !== PLASMA_PHASE.IDLE) return false;
        const r = this.rng;
        const minX = 240;
        const maxX = CONFIG.CANVAS_WIDTH - 240;
        if (Number.isFinite(preferredX)) {
            this.crackX = Math.max(minX, Math.min(maxX, preferredX));
        } else {
            this.crackX = minX + r() * (maxX - minX);
        }

        // Sweep toward the wider side of the screen for a long, dramatic, readable jump sequence
        const distLeft = this.crackX;
        const distRight = CONFIG.CANVAS_WIDTH - this.crackX;
        if (Math.abs(distRight - distLeft) > 120) {
            this.sweepDir = distRight >= distLeft ? 1 : -1;
        } else {
            this.sweepDir = r() < 0.5 ? -1 : 1;
        }
        this.sweepStartX = this.crackX;
        this.sweepEndX = this.sweepDir > 0 ? CONFIG.CANVAS_WIDTH + 40 : -40;
        this.sweepHeadX = this.crackX;

        this.fissure = generateFissureGeometry(r);
        this.crackWidth = 10;
        this.crackIntensity = 0.25;
        this.activeDamageZones = [];
        this.sparks = [];
        this.flashAlpha = 0;
        this.eventsTriggered += 1;

        this._shieldAbsorbCooldown = 0;
        this._humPlayed = false;
        this._warnPlayed = false;
        this._burstPlayed = false;
        this._sweepPlayed = false;
        this._cracklePlayed = false;
        this._fadePlayed = false;

        this._enterPhase(PLASMA_PHASE.CRACK_FORMING, this.timing.crackFormingSec);
        return true;
    }

    _enterPhase(phase, duration) {
        this.phase = phase;
        this.phaseTimer = duration;
        this.phaseDuration = duration;
    }

    _pushSpark(s) {
        if (this.sparks.length >= MAX_PARTICLES) this.sparks.shift();
        this.sparks.push(s);
    }

    /**
     * Exact collision boxes for the currently visible active plasma rays.
     * Guaranteed empty in IDLE, CRACK_FORMING, WARNING, RESIDUAL, and RECOVERY.
     */
    getActiveDamageZones() {
        if (this.phase === PLASMA_PHASE.VERTICAL_BURST) {
            return [{
                kind: 'vertical',
                x: this.crackX - VERTICAL_CORE_HALF_WIDTH,
                y: 0,
                width: VERTICAL_CORE_HALF_WIDTH * 2,
                height: CONFIG.GROUND_Y
            }];
        }
        if (this.phase === PLASMA_PHASE.HORIZONTAL_SWEEP) {
            const head = this.sweepHeadX;
            const tail = head - this.sweepDir * SWEEP_BEAM_LENGTH;
            // Clamp visible ray between fissure origin and canvas edges
            const rawLeft = Math.min(head, tail);
            const rawRight = Math.max(head, tail);
            const left = this.sweepDir > 0
                ? Math.max(this.crackX - 18, rawLeft)
                : Math.max(-20, rawLeft);
            const right = this.sweepDir > 0
                ? Math.min(CONFIG.CANVAS_WIDTH + 20, rawRight)
                : Math.min(this.crackX + 18, rawRight);
            const width = Math.max(0, right - left);
            if (width <= 0) return [];
            return [{
                kind: 'horizontal',
                x: left,
                y: CONFIG.GROUND_Y - SWEEP_BEAM_HEIGHT,
                width,
                height: SWEEP_BEAM_HEIGHT
            }];
        }
        return [];
    }

    _checkPlayerCollision(playerHitbox, energyManager, sound) {
        if (!playerHitbox || this.activeDamageZones.length === 0) return false;
        const r = this.rng;
        for (const zone of this.activeDamageZones) {
            if (!rectsOverlap(playerHitbox, zone)) continue;
            if (energyManager?.shieldActive) {
                if (this._shieldAbsorbCooldown <= 0) {
                    this._shieldAbsorbCooldown = 0.45;
                    for (let i = 0; i < 8; i++) {
                        this._pushSpark({
                            x: playerHitbox.x + playerHitbox.width * 0.5,
                            y: playerHitbox.y + playerHitbox.height * 0.5,
                            vx: (r() - 0.5) * 240,
                            vy: -80 - r() * 160,
                            life: 0.28 + r() * 0.16,
                            maxLife: 0.44,
                            size: 2.0 + r() * 1.8,
                            color: i % 2 === 0 ? '#7dd3fc' : '#c4b5fd'
                        });
                    }
                    sound?.playPlasmaCrackle?.();
                }
                return false;
            }
            return true;
        }
        return false;
    }

    update(dt, playerHitbox, energyManager, sound) {
        const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 1 / 60;
        this.visualTime += safeDt;
        const r = this.rng;

        if (this._shieldAbsorbCooldown > 0) {
            this._shieldAbsorbCooldown = Math.max(0, this._shieldAbsorbCooldown - safeDt);
        }
        if (this.flashAlpha > 0) {
            this.flashAlpha = Math.max(0, this.flashAlpha - safeDt * 3.8);
        }

        // Update electrical sparks
        for (let i = this.sparks.length - 1; i >= 0; i--) {
            const s = this.sparks[i];
            s.life -= safeDt;
            s.x += s.vx * safeDt;
            s.y += s.vy * safeDt;
            s.vy += 260 * safeDt;
            if (s.life <= 0) this.sparks.splice(i, 1);
        }

        const shake = this._pendingShake;
        this._pendingShake = null;

        if (this.phase === PLASMA_PHASE.IDLE) {
            this.activeDamageZones = [];
            return { hitPlayer: false, shake, justCompleted: false };
        }

        this.phaseTimer -= safeDt;
        const progress = this.phaseDuration > 0
            ? Math.max(0, Math.min(1, 1 - this.phaseTimer / this.phaseDuration))
            : 1;

        if (this.phase === PLASMA_PHASE.CRACK_FORMING) {
            if (!this._humPlayed) {
                this._humPlayed = true;
                this._pendingShake = { intensity: 2.8, duration: 0.45 };
                sound?.playPlasmaHum?.();
            }
            this.crackWidth = 10 + progress * 46;
            this.crackIntensity = 0.25 + progress * 0.45;
            this.activeDamageZones = [];

            if (r() < 0.55) {
                this._pushSpark({
                    x: this.crackX + (r() - 0.5) * this.crackWidth * 2.2,
                    y: CONFIG.GROUND_Y - 2,
                    vx: (r() - 0.5) * 90,
                    vy: -(70 + r() * 140),
                    life: 0.25 + r() * 0.25,
                    maxLife: 0.5,
                    size: 1.5 + r() * 1.6,
                    color: r() < 0.35 ? '#fb7185' : '#38bdf8'
                });
            }

            if (this.phaseTimer <= 0) {
                this._enterPhase(PLASMA_PHASE.WARNING, this.timing.warningSec);
            }
            const outShake = this._pendingShake || shake;
            this._pendingShake = null;
            return { hitPlayer: false, shake: outShake, justCompleted: false };
        }

        if (this.phase === PLASMA_PHASE.WARNING) {
            if (!this._warnPlayed) {
                this._warnPlayed = true;
                sound?.playPlasmaWarning?.();
            }
            this.crackWidth = 56 + progress * 48;
            this.crackIntensity = 0.70 + progress * 0.30;
            this.activeDamageZones = [];

            // Charging sparks arcing upwards from fissure
            if (r() < 0.85) {
                this._pushSpark({
                    x: this.crackX + (r() - 0.5) * this.crackWidth * 1.8,
                    y: CONFIG.GROUND_Y - 3,
                    vx: (r() - 0.5) * 140,
                    vy: -(110 + r() * 240),
                    life: 0.26 + r() * 0.26,
                    maxLife: 0.52,
                    size: 1.6 + r() * 2.2,
                    color: r() < 0.25 ? '#f43f5e' : r() < 0.65 ? '#38bdf8' : '#a78bfa'
                });
            }

            if (this.phaseTimer <= 0) {
                this._enterPhase(PLASMA_PHASE.VERTICAL_BURST, this.timing.verticalBurstSec);
                this.flashAlpha = 0.90;
                this._pendingShake = { intensity: 11, duration: 0.40 };
                if (!this._burstPlayed) {
                    this._burstPlayed = true;
                    sound?.playPlasmaVerticalBurst?.();
                }
                for (let i = 0; i < 24; i++) {
                    this._pushSpark({
                        x: this.crackX + (r() - 0.5) * 42,
                        y: CONFIG.GROUND_Y - r() * 140,
                        vx: (r() - 0.5) * 320,
                        vy: -(140 + r() * 380),
                        life: 0.35 + r() * 0.42,
                        maxLife: 0.77,
                        size: 2.0 + r() * 2.4,
                        color: i % 4 === 0 ? '#fb7185' : i % 3 === 0 ? '#c4b5fd' : '#e0f2fe'
                    });
                }
            }
            const outShake = this._pendingShake || shake;
            this._pendingShake = null;
            return { hitPlayer: false, shake: outShake, justCompleted: false };
        }

        if (this.phase === PLASMA_PHASE.VERTICAL_BURST) {
            this.crackIntensity = 1.0;
            this.crackWidth = 108;
            this.activeDamageZones = this.getActiveDamageZones();

            if (r() < 0.9) {
                this._pushSpark({
                    x: this.crackX + (r() - 0.5) * 58,
                    y: CONFIG.GROUND_Y - r() * 360,
                    vx: (r() - 0.5) * 260,
                    vy: -(80 + r() * 240),
                    life: 0.22 + r() * 0.26,
                    maxLife: 0.48,
                    size: 1.5 + r() * 2.2,
                    color: r() < 0.22 ? '#f43f5e' : r() < 0.6 ? '#7dd3fc' : '#c084fc'
                });
            }

            const hitPlayer = this._checkPlayerCollision(playerHitbox, energyManager, sound);

            if (this.phaseTimer <= 0) {
                this._enterPhase(PLASMA_PHASE.HORIZONTAL_SWEEP, this.timing.horizontalSweepSec);
                this.sweepHeadX = this.sweepStartX;
                this._pendingShake = { intensity: 6.5, duration: 0.28 };
                if (!this._sweepPlayed) {
                    this._sweepPlayed = true;
                    sound?.playPlasmaSweep?.();
                }
            }
            const outShake = this._pendingShake || shake;
            this._pendingShake = null;
            return {
                hitPlayer,
                hitCause: 'Vaporized by Deep Core Plasma Burst!',
                shake: outShake,
                justCompleted: false
            };
        }

        if (this.phase === PLASMA_PHASE.HORIZONTAL_SWEEP) {
            const eased = progress < 0.12
                ? progress * 0.65
                : 0.078 + ((progress - 0.12) / 0.88) * 0.922;
            this.sweepHeadX = this.sweepStartX + (this.sweepEndX - this.sweepStartX) * eased;
            this.crackIntensity = Math.max(0.55, 1.0 - progress * 0.45);
            this.activeDamageZones = this.getActiveDamageZones();

            if (r() < 0.95) {
                this._pushSpark({
                    x: this.sweepHeadX - this.sweepDir * r() * 90,
                    y: CONFIG.GROUND_Y - 6 - r() * 22,
                    vx: -this.sweepDir * (40 + r() * 140),
                    vy: -(80 + r() * 190),
                    life: 0.20 + r() * 0.22,
                    maxLife: 0.42,
                    size: 1.5 + r() * 2.0,
                    color: r() < 0.2 ? '#fb7185' : r() < 0.6 ? '#38bdf8' : '#c4b5fd'
                });
            }

            const hitPlayer = this._checkPlayerCollision(playerHitbox, energyManager, sound);

            if (this.phaseTimer <= 0) {
                this._enterPhase(PLASMA_PHASE.RESIDUAL, this.timing.residualSec);
                this.activeDamageZones = [];
                if (!this._cracklePlayed) {
                    this._cracklePlayed = true;
                    sound?.playPlasmaCrackle?.();
                }
            }
            return {
                hitPlayer,
                hitCause: 'Struck by Horizontal Plasma Sweep!',
                shake,
                justCompleted: false
            };
        }

        if (this.phase === PLASMA_PHASE.RESIDUAL) {
            this.activeDamageZones = [];
            this.crackIntensity = Math.max(0.18, 0.55 * (1 - progress * 0.72));
            if (r() < 0.35 * (1 - progress)) {
                this._pushSpark({
                    x: this.crackX + (r() - 0.5) * this.crackWidth * 1.4,
                    y: CONFIG.GROUND_Y - 2,
                    vx: (r() - 0.5) * 90,
                    vy: -(50 + r() * 120),
                    life: 0.2 + r() * 0.2,
                    maxLife: 0.4,
                    size: 1.3 + r() * 1.3,
                    color: r() < 0.5 ? '#38bdf8' : '#a78bfa'
                });
            }

            if (this.phaseTimer <= 0) {
                this._enterPhase(PLASMA_PHASE.RECOVERY, this.timing.recoverySec);
                if (!this._fadePlayed) {
                    this._fadePlayed = true;
                    sound?.playPlasmaFade?.();
                }
            }
            return { hitPlayer: false, shake, justCompleted: false };
        }

        if (this.phase === PLASMA_PHASE.RECOVERY) {
            this.activeDamageZones = [];
            this.crackIntensity = Math.max(0, 0.18 * (1 - progress));
            if (this.phaseTimer <= 0) {
                // Guarantee zero lingering state after recovery
                this.phase = PLASMA_PHASE.IDLE;
                this.crackWidth = 0;
                this.crackIntensity = 0;
                this.fissure = null;
                this.sparks.length = 0;
                this.activeDamageZones = [];
                this.flashAlpha = 0;
                return { hitPlayer: false, shake, justCompleted: true };
            }
            return { hitPlayer: false, shake, justCompleted: false };
        }

        return { hitPlayer: false, shake, justCompleted: false };
    }

    /**
     * Draws ground fissures, red-blue crust glow, and cooling chasm beneath the astronaut.
     */
    drawUnderlay(ctx, lowPerf = false) {
        if (this.phase === PLASMA_PHASE.IDLE || this.crackIntensity <= 0.01) return;
        this._drawFissure(ctx, lowPerf);
    }

    /**
     * Draws vertical plasma column, horizontal electrical sweep, sparks, flash & warning UI.
     * Passing { skipUnderlay: true } avoids double-drawing when caller already invoked drawUnderlay().
     */
    draw(ctx, lowPerf = false, options = {}) {
        if (this.phase === PLASMA_PHASE.IDLE && this.sparks.length === 0 && this.flashAlpha <= 0.01) {
            return;
        }

        if (!options.skipUnderlay && this.crackIntensity > 0.01) {
            this._drawFissure(ctx, lowPerf);
        }

        if (this.phase === PLASMA_PHASE.VERTICAL_BURST) {
            this._drawVerticalBurst(ctx, lowPerf);
        }

        if (this.phase === PLASMA_PHASE.HORIZONTAL_SWEEP) {
            this._drawHorizontalSweep(ctx, lowPerf);
        }

        if (this.phase === PLASMA_PHASE.RESIDUAL) {
            this._drawResidualArcs(ctx, lowPerf);
        }

        // Direction preview chevrons near end of vertical burst so sweep feels fair & readable
        if (this.phase === PLASMA_PHASE.VERTICAL_BURST && this.phaseTimer < 0.45) {
            this._drawSweepDirectionCue(ctx);
        }

        // Electrical sparks
        for (const s of this.sparks) {
            const a = Math.max(0, s.life / s.maxLife);
            ctx.save();
            ctx.globalAlpha = a;
            ctx.fillStyle = s.color;
            ctx.beginPath();
            ctx.arc(s.x, s.y, s.size, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }

        // Intense white-cyan initial burst flash
        if (this.flashAlpha > 0.01) {
            ctx.save();
            ctx.fillStyle = `rgba(210, 244, 255, ${this.flashAlpha * 0.50})`;
            ctx.fillRect(0, 0, CONFIG.CANVAS_WIDTH, CONFIG.CANVAS_HEIGHT);
            ctx.restore();
        }

        // Emergency warning overlay strictly during WARNING phase
        if (this.phase === PLASMA_PHASE.WARNING) {
            this._drawWarningOverlay(ctx, lowPerf);
        }
    }

    _drawFissure(ctx, lowPerf) {
        const cx = this.crackX;
        const gy = CONFIG.GROUND_Y;
        const halfW = this.crackWidth * 0.5;
        const intensity = this.crackIntensity;
        const pulse = 0.72 + 0.28 * Math.sin(this.visualTime * (this.phase === PLASMA_PHASE.WARNING ? 18 : 7));
        const glowA = Math.min(1, intensity * pulse);

        ctx.save();

        // 1. Wide subsurface illumination fanning across lunar regolith (red-pink + cyan split)
        const baseGlow = ctx.createRadialGradient(cx, gy + 4, 8, cx, gy + 4, Math.max(60, halfW * 3.1));
        baseGlow.addColorStop(0, `rgba(224, 242, 254, ${glowA * 0.85})`);
        baseGlow.addColorStop(0.28, `rgba(56, 189, 248, ${glowA * 0.55})`);
        baseGlow.addColorStop(0.62, `rgba(139, 92, 246, ${glowA * 0.24})`);
        baseGlow.addColorStop(1, 'rgba(14, 165, 233, 0)');
        ctx.fillStyle = baseGlow;
        ctx.beginPath();
        ctx.ellipse(cx, gy + 4, Math.max(70, halfW * 3.2), 34, 0, 0, Math.PI * 2);
        ctx.fill();

        // Subtle warm crimson edge sheen (from reference image for cracks.jpg)
        if (this.phase !== PLASMA_PHASE.RECOVERY) {
            const redGlow = ctx.createRadialGradient(cx + 12, gy + 8, 4, cx + 12, gy + 8, Math.max(48, halfW * 1.9));
            redGlow.addColorStop(0, `rgba(244, 63, 94, ${glowA * 0.52})`);
            redGlow.addColorStop(1, 'rgba(244, 63, 94, 0)');
            ctx.fillStyle = redGlow;
            ctx.beginPath();
            ctx.ellipse(cx + 12, gy + 8, Math.max(48, halfW * 2.0), 22, 0, 0, Math.PI * 2);
            ctx.fill();
        }

        // 2. Dark jagged basalt chasm cut into lunar surface
        ctx.fillStyle = `rgba(3, 7, 18, ${Math.min(0.95, 0.35 + intensity * 0.6)})`;
        ctx.beginPath();
        ctx.moveTo(cx - halfW, gy);
        ctx.lineTo(cx - halfW * 0.55, gy + 16);
        ctx.lineTo(cx - halfW * 0.15, gy + 28);
        ctx.lineTo(cx + halfW * 0.25, gy + 24);
        ctx.lineTo(cx + halfW * 0.68, gy + 14);
        ctx.lineTo(cx + halfW, gy);
        ctx.closePath();
        ctx.fill();

        // Bevelled glowing seam right down the fissure rim (ice-blue + magenta-pink!)
        ctx.strokeStyle = `rgba(56, 189, 248, ${glowA * 0.95})`;
        ctx.lineWidth = 3.0;
        ctx.beginPath();
        ctx.moveTo(cx - halfW, gy + 1);
        ctx.lineTo(cx - halfW * 0.38, gy + 9);
        ctx.lineTo(cx + 2, gy + 14);
        ctx.stroke();

        ctx.strokeStyle = `rgba(244, 63, 94, ${glowA * 0.85})`;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(cx + 2, gy + 14);
        ctx.lineTo(cx + halfW * 0.45, gy + 8);
        ctx.lineTo(cx + halfW, gy + 1);
        ctx.stroke();

        // Hot white-cyan seam inside the core chasm
        ctx.strokeStyle = `rgba(240, 249, 255, ${glowA})`;
        ctx.lineWidth = 1.8 + intensity * 1.6;
        ctx.beginPath();
        ctx.moveTo(cx - halfW * 0.5, gy + 3);
        ctx.lineTo(cx, gy + 9);
        ctx.lineTo(cx + halfW * 0.5, gy + 3);
        ctx.stroke();

        // 3. Spreading crust veins radiating outward across lunar floor
        if (this.fissure) {
            const scale = this.phase === PLASMA_PHASE.CRACK_FORMING
                ? Math.max(0.25, 1 - this.phaseTimer / this.phaseDuration)
                : 1;
            const branchLimit = lowPerf ? 4 : this.fissure.branches.length;
            for (let i = 0; i < branchLimit; i++) {
                const b = this.fissure.branches[i];
                const pts = b.pts.map((p) => ({ x: cx + p.x * scale, y: gy + p.y * scale }));
                // Outer colored vein glow
                ctx.strokeStyle = b.tint === 'red'
                    ? `rgba(244, 63, 94, ${glowA * 0.72})`
                    : b.tint === 'violet'
                        ? `rgba(167, 139, 250, ${glowA * 0.75})`
                        : `rgba(56, 189, 248, ${glowA * 0.85})`;
                ctx.lineWidth = b.width * 2.2;
                tracePolyline(ctx, pts);
                ctx.stroke();

                // Sharp white-blue inner crack filament
                ctx.strokeStyle = `rgba(240, 249, 255, ${glowA * 0.88})`;
                ctx.lineWidth = Math.max(0.8, b.width * 0.65);
                tracePolyline(ctx, pts);
                ctx.stroke();
            }

            // Jagged lunar rock shards flanking eruption mouth (from plasma energy burst reference)
            for (const sh of this.fissure.shards) {
                const sx = cx + sh.x * (0.6 + intensity * 0.4);
                ctx.fillStyle = '#1e293b';
                ctx.beginPath();
                ctx.moveTo(sx - sh.w * 0.5, gy + 3);
                ctx.lineTo(sx + sh.w * sh.lean, gy - sh.h);
                ctx.lineTo(sx + sh.w * 0.5, gy + 3);
                ctx.closePath();
                ctx.fill();
                // Cyan rim-light facing the fissure
                ctx.strokeStyle = `rgba(125, 211, 252, ${glowA * 0.78})`;
                ctx.lineWidth = 1.4;
                ctx.beginPath();
                ctx.moveTo(sx + sh.w * sh.lean, gy - sh.h);
                ctx.lineTo(sx + (sh.x < 0 ? sh.w * 0.5 : -sh.w * 0.5), gy + 3);
                ctx.stroke();
            }
        }

        // 4. Proximity charge zone marker during CRACK_FORMING & WARNING (purely visual cue!)
        if (this.phase === PLASMA_PHASE.CRACK_FORMING || this.phase === PLASMA_PHASE.WARNING) {
            const dangerAlpha = this.phase === PLASMA_PHASE.WARNING ? 0.35 + pulse * 0.35 : 0.16;
            const colGrad = ctx.createLinearGradient(0, gy, 0, gy - 190);
            colGrad.addColorStop(0, `rgba(56, 189, 248, ${dangerAlpha * 0.65})`);
            colGrad.addColorStop(0.5, `rgba(244, 63, 94, ${dangerAlpha * 0.20})`);
            colGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
            ctx.fillStyle = colGrad;
            ctx.fillRect(cx - VERTICAL_CORE_HALF_WIDTH, gy - 190, VERTICAL_CORE_HALF_WIDTH * 2, 190);

            ctx.strokeStyle = `rgba(251, 191, 36, ${dangerAlpha})`;
            ctx.lineWidth = 1.6;
            ctx.setLineDash([6, 6]);
            ctx.beginPath();
            ctx.moveTo(cx - VERTICAL_CORE_HALF_WIDTH, gy);
            ctx.lineTo(cx - VERTICAL_CORE_HALF_WIDTH, 232);
            ctx.moveTo(cx + VERTICAL_CORE_HALF_WIDTH, gy);
            ctx.lineTo(cx + VERTICAL_CORE_HALF_WIDTH, 232);
            ctx.stroke();
            ctx.setLineDash([]);
        }

        ctx.restore();
    }

    _drawVerticalBurst(ctx, lowPerf) {
        const cx = this.crackX;
        const gy = CONFIG.GROUND_Y;
        const progress = 1 - Math.max(0, this.phaseTimer / this.phaseDuration);
        const fade = progress > 0.85 ? (1 - progress) / 0.15 : 1;
        // Deterministic frame-stepped flicker for crisp high-voltage arcs
        const flick = Math.floor(this.visualTime * 30);
        const arcRng = (() => {
            let s = ((flick * 2654435761) ^ Math.round(cx * 17)) >>> 0;
            return () => {
                s = (s + 0x6d2b79f5) >>> 0;
                let t = Math.imul(s ^ (s >>> 15), 1 | s);
                t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
                return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
            };
        })();

        ctx.save();
        ctx.globalAlpha = fade;

        // 1. Wide atmospheric cyan bloom radiating from lunar floor up into space
        const beamH = ctx.createLinearGradient(cx - 140, 0, cx + 140, 0);
        beamH.addColorStop(0, 'rgba(14, 165, 233, 0)');
        beamH.addColorStop(0.28, 'rgba(14, 165, 233, 0.24)');
        beamH.addColorStop(0.50, 'rgba(186, 230, 253, 0.60)');
        beamH.addColorStop(0.72, 'rgba(14, 165, 233, 0.24)');
        beamH.addColorStop(1, 'rgba(14, 165, 233, 0)');
        ctx.fillStyle = beamH;
        ctx.fillRect(cx - 140, 0, 280, gy + 4);

        // Bright ground reflection disc illuminating regolith around the fissure
        const gBloom = ctx.createRadialGradient(cx, gy, 10, cx, gy, 240);
        gBloom.addColorStop(0, 'rgba(240, 249, 255, 0.90)');
        gBloom.addColorStop(0.32, 'rgba(56, 189, 248, 0.50)');
        gBloom.addColorStop(1, 'rgba(14, 165, 233, 0)');
        ctx.fillStyle = gBloom;
        ctx.beginPath();
        ctx.ellipse(cx, gy, 240, 56, 0, 0, Math.PI * 2);
        ctx.fill();

        // 2. Braided core plasma column (white-blue center matching exact hitbox width!)
        const coreGrad = ctx.createLinearGradient(cx - VERTICAL_CORE_HALF_WIDTH, 0, cx + VERTICAL_CORE_HALF_WIDTH, 0);
        coreGrad.addColorStop(0, 'rgba(56, 189, 248, 0.35)');
        coreGrad.addColorStop(0.25, 'rgba(186, 230, 253, 0.85)');
        coreGrad.addColorStop(0.50, 'rgba(255, 255, 255, 0.98)');
        coreGrad.addColorStop(0.75, 'rgba(186, 230, 253, 0.85)');
        coreGrad.addColorStop(1, 'rgba(56, 189, 248, 0.35)');
        ctx.fillStyle = coreGrad;
        ctx.fillRect(cx - VERTICAL_CORE_HALF_WIDTH, 0, VERTICAL_CORE_HALF_WIDTH * 2, gy + 4);

        // 3. Twisted braided lightning strands inside the vertical core (reference of energy burst vertically.jpg)
        for (let b = 0; b < 3; b++) {
            const path = generateBoltPath(arcRng, cx + (b - 1) * 6, gy + 2, cx + (b - 1) * 8, 0, 14, 16);
            ctx.strokeStyle = b === 1 ? '#ffffff' : '#7dd3fc';
            ctx.lineWidth = b === 1 ? 3.8 : 2.2;
            tracePolyline(ctx, path);
            ctx.stroke();
        }

        // 4. Sprawling violet & red & cyan secondary lightning tendrils shooting outward/upward
        const branchCount = lowPerf ? 4 : 9;
        for (let i = 0; i < branchCount; i++) {
            const side = i % 2 === 0 ? -1 : 1;
            const startY = gy - 40 - arcRng() * (gy * 0.72);
            const endX = cx + side * (55 + arcRng() * 145);
            const endY = Math.max(10, startY - (75 + arcRng() * 165));
            const bolt = generateBoltPath(arcRng, cx, startY, endX, endY, 7, 22);
            const color = i % 3 === 0 ? 'rgba(244, 63, 94, 0.82)' : i % 3 === 1 ? 'rgba(167, 139, 250, 0.90)' : 'rgba(56, 189, 248, 0.88)';
            ctx.strokeStyle = color;
            ctx.lineWidth = 2.0 + (i % 2) * 0.8;
            tracePolyline(ctx, bolt);
            ctx.stroke();

            ctx.strokeStyle = 'rgba(248, 250, 252, 0.75)';
            ctx.lineWidth = 0.8;
            tracePolyline(ctx, bolt);
            ctx.stroke();
        }

        ctx.restore();
    }

    _drawHorizontalSweep(ctx, lowPerf) {
        const zones = this.getActiveDamageZones();
        if (zones.length === 0) return;
        const z = zones[0];
        const gy = CONFIG.GROUND_Y;
        const headX = this.sweepHeadX;
        const midY = gy - SWEEP_BEAM_HEIGHT * 0.5;
        const flick = Math.floor(this.visualTime * 28);
        const arcRng = (() => {
            let s = ((flick * 1597334677) ^ Math.round(headX * 13)) >>> 0;
            return () => {
                s = (s + 0x6d2b79f5) >>> 0;
                let t = Math.imul(s ^ (s >>> 15), 1 | s);
                t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
                return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
            };
        })();

        ctx.save();

        // 1. Subtle cyan ground reflection stretching beneath the active ray
        const rGrad = ctx.createLinearGradient(z.x, 0, z.x + z.width, 0);
        if (this.sweepDir > 0) {
            rGrad.addColorStop(0, 'rgba(56, 189, 248, 0.08)');
            rGrad.addColorStop(0.7, 'rgba(56, 189, 248, 0.52)');
            rGrad.addColorStop(1, 'rgba(224, 242, 254, 0.90)');
        } else {
            rGrad.addColorStop(0, 'rgba(224, 242, 254, 0.90)');
            rGrad.addColorStop(0.3, 'rgba(56, 189, 248, 0.52)');
            rGrad.addColorStop(1, 'rgba(56, 189, 248, 0.08)');
        }
        ctx.fillStyle = rGrad;
        ctx.fillRect(z.x, gy - 4, z.width, 18);

        // 2. Main jumpable horizontal plasma beam matching exact collision rect
        const bGrad = ctx.createLinearGradient(0, z.y, 0, z.y + z.height);
        bGrad.addColorStop(0, 'rgba(56, 189, 248, 0.25)');
        bGrad.addColorStop(0.28, 'rgba(125, 211, 252, 0.90)');
        bGrad.addColorStop(0.52, 'rgba(255, 255, 255, 0.98)');
        bGrad.addColorStop(0.78, 'rgba(167, 139, 250, 0.80)');
        bGrad.addColorStop(1, 'rgba(244, 63, 94, 0.35)');
        ctx.fillStyle = bGrad;
        ctx.fillRect(z.x, z.y, z.width, z.height);

        // 3. Jagged electric core arcs along the travelling beam
        const corePath = generateBoltPath(arcRng, z.x, midY, z.x + z.width, midY, 10, 9);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 3.0;
        tracePolyline(ctx, corePath);
        ctx.stroke();

        const violetCount = lowPerf ? 1 : 3;
        for (let i = 0; i < violetCount; i++) {
            const p = generateBoltPath(arcRng, z.x, midY, z.x + z.width, midY, 8, 16);
            ctx.strokeStyle = i === 0 ? 'rgba(244, 63, 94, 0.72)' : 'rgba(167, 139, 250, 0.86)';
            ctx.lineWidth = 1.6;
            tracePolyline(ctx, p);
            ctx.stroke();
        }

        // 4. Bright leading plasma wave head (clearly shows travelling direction!)
        const headGlow = ctx.createRadialGradient(headX, midY, 4, headX, midY, 38);
        headGlow.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
        headGlow.addColorStop(0.35, 'rgba(56, 189, 248, 0.85)');
        headGlow.addColorStop(0.7, 'rgba(139, 92, 246, 0.35)');
        headGlow.addColorStop(1, 'rgba(139, 92, 246, 0)');
        ctx.fillStyle = headGlow;
        ctx.beginPath();
        ctx.arc(headX, midY, 38, 0, Math.PI * 2);
        ctx.fill();

        // Crisp directional chevron right ahead of the plasma head
        const arrowX = headX + this.sweepDir * 30;
        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(arrowX - this.sweepDir * 10, midY - 12);
        ctx.lineTo(arrowX, midY);
        ctx.lineTo(arrowX - this.sweepDir * 10, midY + 12);
        ctx.stroke();

        ctx.restore();
    }

    _drawSweepDirectionCue(ctx) {
        const cx = this.crackX + this.sweepDir * 68;
        const gy = CONFIG.GROUND_Y - 22;
        const pulse = 0.55 + 0.45 * Math.sin(this.visualTime * 22);
        ctx.save();
        ctx.globalAlpha = pulse;
        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = 3.2;
        for (let i = 0; i < 2; i++) {
            const ax = cx + this.sweepDir * i * 18;
            ctx.beginPath();
            ctx.moveTo(ax - this.sweepDir * 10, gy - 12);
            ctx.lineTo(ax, gy);
            ctx.lineTo(ax - this.sweepDir * 10, gy + 12);
            ctx.stroke();
        }
        ctx.restore();
    }

    _drawResidualArcs(ctx, lowPerf) {
        const cx = this.crackX;
        const gy = CONFIG.GROUND_Y;
        const progress = 1 - Math.max(0, this.phaseTimer / this.phaseDuration);
        const a = Math.max(0, (1 - progress) * 0.85);
        const flick = Math.floor(this.visualTime * 14);
        const arcRng = (() => {
            let s = ((flick * 2246822519) ^ 991) >>> 0;
            return () => {
                s = (s + 0x6d2b79f5) >>> 0;
                let t = Math.imul(s ^ (s >>> 15), 1 | s);
                t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
                return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
            };
        })();

        ctx.save();
        ctx.globalAlpha = a;
        const count = lowPerf ? 2 : 4;
        for (let i = 0; i < count; i++) {
            const bx = cx + (arcRng() - 0.5) * this.crackWidth * 0.8;
            const ex = bx + (arcRng() - 0.5) * 65;
            const ey = gy - (24 + arcRng() * 54) * (1 - progress * 0.5);
            const path = generateBoltPath(arcRng, bx, gy, ex, ey, 5, 11);
            ctx.strokeStyle = i % 2 === 0 ? '#7dd3fc' : '#c4b5fd';
            ctx.lineWidth = 1.6;
            tracePolyline(ctx, path);
            ctx.stroke();
        }
        ctx.restore();
    }

    _drawWarningOverlay(ctx, lowPerf) {
        const w = 520;
        const h = 128;
        const x = (CONFIG.CANVAS_WIDTH - w) / 2;
        const y = 104;
        const pulse = 0.5 + 0.5 * Math.sin(this.visualTime * 14);
        const progress = Math.max(0, Math.min(1, 1 - this.phaseTimer / this.phaseDuration));

        ctx.save();

        // Dark translucent panel matching lunar emergency aesthetic
        ctx.fillStyle = 'rgba(8, 12, 24, 0.90)';
        ctx.beginPath();
        ctx.roundRect ? ctx.roundRect(x, y, w, h, 10) : ctx.rect(x, y, w, h);
        ctx.fill();

        if (!lowPerf) {
            const scanY = y + 8 + ((this.visualTime * 150) % (h - 16));
            ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
            ctx.fillRect(x + 2, scanY, w - 4, 3);
        }

        // Animated red & amber emergency border
        ctx.strokeStyle = `rgba(245, 158, 11, ${0.60 + pulse * 0.40})`;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.roundRect ? ctx.roundRect(x, y, w, h, 10) : ctx.rect(x, y, w, h);
        ctx.stroke();

        // Sharp red corner brackets
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 3;
        const c = 14;
        ctx.beginPath();
        ctx.moveTo(x, y + c); ctx.lineTo(x, y); ctx.lineTo(x + c, y);
        ctx.moveTo(x + w - c, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + c);
        ctx.moveTo(x, y + h - c); ctx.lineTo(x, y + h); ctx.lineTo(x + c, y + h);
        ctx.moveTo(x + w - c, y + h); ctx.lineTo(x + w, y + h); ctx.lineTo(x + w, y + h - c);
        ctx.stroke();

        // Custom electrical warning icon (left side)
        const ix = x + 46;
        const iy = y + 58;
        ctx.fillStyle = `rgba(239, 68, 68, ${0.22 + pulse * 0.22})`;
        ctx.beginPath();
        ctx.moveTo(ix, iy - 28);
        ctx.lineTo(ix + 28, iy + 22);
        ctx.lineTo(ix - 28, iy + 22);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 2.2;
        ctx.stroke();

        // Crisp electric bolt symbol inside triangle
        ctx.fillStyle = '#e0f2fe';
        ctx.beginPath();
        ctx.moveTo(ix + 3, iy - 14);
        ctx.lineTo(ix - 8, iy + 3);
        ctx.lineTo(ix + 1, iy + 3);
        ctx.lineTo(ix - 4, iy + 16);
        ctx.lineTo(ix + 10, iy - 2);
        ctx.lineTo(ix + 1, iy - 2);
        ctx.closePath();
        ctx.fill();

        // Alert typography (exact required strings)
        const tx = x + 88;
        ctx.textAlign = 'left';
        ctx.fillStyle = '#f59e0b';
        ctx.font = '900 18px Orbitron, "Space Grotesk", sans-serif';
        ctx.fillText('CORE ENERGY WARNING', tx, y + 30);

        ctx.fillStyle = '#fef3c7';
        ctx.font = '700 13px "Space Grotesk", sans-serif';
        ctx.fillText('EXTREME ENERGY DETECTED', tx, y + 50);

        ctx.fillStyle = '#bae6fd';
        ctx.font = '600 10.5px "Space Mono", monospace';
        ctx.fillText('DEEP LUNAR CORE INSTABILITY DETECTED.', tx, y + 68);

        ctx.fillStyle = '#fca5a5';
        ctx.font = '700 10.5px "Space Mono", monospace';
        ctx.fillText('PLASMA DISCHARGE CAN CAUSE CRITICAL DAMAGE.', tx, y + 83);

        ctx.fillStyle = '#fef08a';
        ctx.font = '700 10px "Space Mono", monospace';
        ctx.fillText('MOVE AWAY FROM THE CRACKED SURFACE IMMEDIATELY.', tx, y + 98);

        // Countdown readout
        ctx.textAlign = 'right';
        ctx.fillStyle = '#fef08a';
        ctx.font = '700 13px "Space Mono", monospace';
        ctx.fillText(`T-${Math.max(0, this.phaseTimer).toFixed(1)}s`, x + w - 16, y + 30);

        // Charging / discharge progress bar
        const barX = tx;
        const barY = y + 109;
        const barW = w - (tx - x) - 18;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.fillRect(barX, barY, barW, 8);
        const barGrad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
        barGrad.addColorStop(0, '#38bdf8');
        barGrad.addColorStop(0.55, '#f59e0b');
        barGrad.addColorStop(1, '#ef4444');
        ctx.fillStyle = barGrad;
        ctx.fillRect(barX, barY, barW * progress, 8);

        ctx.restore();
    }
}
