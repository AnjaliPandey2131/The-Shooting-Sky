/* -------------------------------------------------------------
   SHOOTING SKY — Moon Base: ASTEROID IMPACT EVENT
   Strictly exclusive to Moon Base ('moon').
   Inspired directly by assets/images/:
     - asteroid attack reference image.jpg (massive cratered asteroid, fiery wake)
     - reference image for asteroid attack and impact.jpg (crater burst, sparks, dust)
     - the impact after asteroid attack image.jpg (shockwave ring, flying debris)

   Lifecycle:
     IDLE -> WARNING (3.0s) -> APPROACH (0.82s) -> IMPACT (burst + fragments)
          -> FRAGMENTS (active debris shower) -> RECOVERY (3.0s) -> IDLE (cooldown)
   ------------------------------------------------------------- */

import { CONFIG } from '../../config.js';

export const ASTEROID_PHASE = Object.freeze({
    IDLE: 'idle',
    WARNING: 'warning',
    APPROACH: 'approach',
    IMPACT: 'impact',
    FRAGMENTS: 'fragments',
    RECOVERY: 'recovery'
});

const FIRST_EVENT_DELAY_SEC = 18;
const COOLDOWN_MIN_SEC = 28;
const COOLDOWN_MAX_SEC = 38;
const WARNING_DURATION = 3.0;
const APPROACH_DURATION = 0.82;
const IMPACT_BURST_DURATION = 0.55;
const RECOVERY_DURATION = 3.0;
const ASTEROID_RADIUS = 62;
const MAX_PARTICLES = 90;

function generateAsteroidShape(rng, radius, pointCount = 14) {
    const points = [];
    for (let i = 0; i < pointCount; i++) {
        const angle = (i / pointCount) * Math.PI * 2;
        const jitter = 0.78 + rng() * 0.34;
        const rx = Math.cos(angle) * radius * jitter;
        const ry = Math.sin(angle) * radius * (0.82 + rng() * 0.24) * jitter;
        points.push({ x: rx, y: ry });
    }
    const craters = [];
    const craterCount = Math.max(4, Math.floor(radius * 0.14));
    for (let i = 0; i < craterCount; i++) {
        const a = rng() * Math.PI * 2;
        const dist = rng() * radius * 0.56;
        const cr = Math.max(2.5, radius * (0.09 + rng() * 0.13));
        craters.push({
            x: Math.cos(a) * dist,
            y: Math.sin(a) * dist,
            rx: cr,
            ry: cr * (0.62 + rng() * 0.3),
            rot: rng() * Math.PI
        });
    }
    return { points, craters };
}

function tracePoly(ctx, points) {
    if (!points || points.length === 0) return;
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
    ctx.closePath();
}

export class MoonAsteroidImpactManager {
    constructor(options = {}) {
        this.autoSchedule = options.autoSchedule !== false;
        this.reset();
    }

    get isActive() {
        return this.phase !== ASTEROID_PHASE.IDLE;
    }

    reset(rngFn = null) {
        this.rng = typeof rngFn === 'function' ? rngFn : Math.random;
        this.phase = ASTEROID_PHASE.IDLE;
        this.phaseTimer = 0;
        this.elapsed = 0;
        this.nextEventAt = FIRST_EVENT_DELAY_SEC;

        // Active asteroid state
        this.asteroid = null;
        this.targetX = CONFIG.CANVAS_WIDTH * 0.5;
        this.lastImpactX = CONFIG.CANVAS_WIDTH * 0.5;
        this.lastCompletedAt = null;
        this.approachSide = -1; // -1 from upper-left, +1 from upper-right

        // Impact & aftermath visuals
        this.flashAlpha = 0;
        this.shockwave = null;
        this.crater = null;
        this.fragments = [];
        this.sparks = [];
        this.dust = [];
        this.eventsTriggered = 0;

        // One-shot audio guards (prevent duplicate overlapping playback)
        this._warnSoundPlayed = false;
        this._approachSoundPlayed = false;
        this._impactSoundPlayed = false;
        this._debrisSoundPlayed = false;
        this._pendingShake = null;
    }

    /**
     * Immediately begins the warning sequence (safe for deterministic testing & preview).
     */
    triggerNow(currentTime = null) {
        if (this.phase !== ASTEROID_PHASE.IDLE) return false;
        if (Number.isFinite(currentTime)) this.elapsed = currentTime;
        this._enterWarning();
        return true;
    }

    _enterWarning() {
        const r = this.rng;
        this.phase = ASTEROID_PHASE.WARNING;
        this.phaseTimer = WARNING_DURATION;
        this.approachSide = r() < 0.5 ? -1 : 1;
        this.targetX = 260 + r() * (CONFIG.CANVAS_WIDTH - 520);
        this._warnSoundPlayed = false;
        this._approachSoundPlayed = false;
        this._impactSoundPlayed = false;
        this._debrisSoundPlayed = false;
        this.eventsTriggered += 1;

        const startX = this.targetX + this.approachSide * 430;
        const startY = -170;
        const shape = generateAsteroidShape(r, ASTEROID_RADIUS, 14);
        this.asteroid = {
            startX,
            startY,
            endX: this.targetX,
            endY: CONFIG.GROUND_Y - 14,
            x: startX,
            y: startY,
            vx: 0,
            vy: 0,
            radius: ASTEROID_RADIUS,
            rotation: r() * Math.PI * 2,
            rotSpeed: this.approachSide * -2.6,
            shape,
            trail: []
        };
    }

    _enterApproach(sound) {
        this.phase = ASTEROID_PHASE.APPROACH;
        this.phaseTimer = APPROACH_DURATION;
        if (!this._approachSoundPlayed) {
            this._approachSoundPlayed = true;
            sound?.playAsteroidApproach?.();
        }
    }

    _triggerImpact(sound) {
        this.phase = ASTEROID_PHASE.IMPACT;
        this.phaseTimer = IMPACT_BURST_DURATION;
        this.flashAlpha = 0.85;
        this._pendingShake = { intensity: 13, duration: 0.44 };

        if (!this._impactSoundPlayed) {
            this._impactSoundPlayed = true;
            sound?.playAsteroidImpact?.();
        }

        const ix = this.targetX;
        const iy = CONFIG.GROUND_Y;
        this.lastImpactX = ix;

        this.shockwave = {
            x: ix,
            y: iy,
            radius: 16,
            maxRadius: 430,
            life: 0.72,
            maxLife: 0.72
        };

        this.crater = {
            x: ix,
            y: iy,
            width: 118,
            glow: 1.0,
            alpha: 1.0
        };

        const r = this.rng;
        // Layered orange-gold ejecta sparks
        for (let i = 0; i < 38; i++) {
            const angle = -Math.PI + (0.12 + r() * 0.76) * Math.PI;
            const speed = 180 + r() * 480;
            this._pushSpark({
                x: ix + (r() - 0.5) * 44,
                y: iy - 4,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed - 60,
                life: 0.45 + r() * 0.55,
                maxLife: 1.0,
                size: 1.8 + r() * 2.8,
                hot: r() > 0.35
            });
        }

        // Billowing grey lunar dust plumes
        for (let i = 0; i < 24; i++) {
            const dir = r() < 0.5 ? -1 : 1;
            this._pushDust({
                x: ix + (r() - 0.5) * 60,
                y: iy - 6 - r() * 16,
                vx: dir * (40 + r() * 165),
                vy: -(25 + r() * 135),
                radius: 12 + r() * 24,
                life: 0.9 + r() * 1.1,
                maxLife: 2.0,
                shade: r() > 0.5 ? '#94a3b8' : '#64748b'
            });
        }

        // Fragmentation — spawn varied rocky projectiles from the impact site
        this._spawnFragments(ix, iy);
        if (!this._debrisSoundPlayed) {
            this._debrisSoundPlayed = true;
            sound?.playAsteroidDebris?.();
        }
    }

    _spawnFragments(ix, iy) {
        const r = this.rng;
        this.fragments = [];
        const total = 9 + Math.floor(r() * 4); // 9–12 rocky fragments

        for (let i = 0; i < total; i++) {
            const isLeft = i % 2 === 0;
            const dir = isLeft ? -1 : 1;
            const radius = 9 + r() * 7.5;
            const shape = generateAsteroidShape(r, radius, 8);

            let vx, vy, gravity, canBounce = false;
            const kind = i % 3;
            if (kind === 0) {
                // Diagonal high arc across gameplay area
                vx = dir * (165 + r() * 210);
                vy = -(310 + r() * 165);
                gravity = 520;
                canBounce = r() < 0.45;
            } else if (kind === 1) {
                // Low horizontal skimmer (jumpable!)
                vx = dir * (250 + r() * 180);
                vy = -(95 + r() * 65);
                gravity = 240;
                canBounce = r() < 0.5;
            } else {
                // Mid-height fast flyby (crouchable or dodgeable!)
                vx = dir * (215 + r() * 195);
                vy = -(185 + r() * 85);
                gravity = 320;
                canBounce = false;
            }

            this.fragments.push({
                x: ix + (r() - 0.5) * 30,
                y: iy - 20 - r() * 14,
                vx,
                vy,
                gravity,
                radius,
                rotation: r() * Math.PI * 2,
                rotSpeed: dir * (3.2 + r() * 4.5),
                shape,
                canBounce,
                bounced: false,
                graceTimer: 0.24, // brief fair grace right at impact burst
                life: 5.5,
                trail: []
            });
        }
    }

    _pushSpark(s) {
        if (this.sparks.length >= MAX_PARTICLES) this.sparks.shift();
        this.sparks.push(s);
    }

    _pushDust(d) {
        if (this.dust.length >= MAX_PARTICLES) this.dust.shift();
        this.dust.push(d);
    }

    update(dt, survivalTime, playerHitbox, energyManager, sound) {
        const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 1 / 60;
        this.elapsed = Number.isFinite(survivalTime) ? survivalTime : this.elapsed + safeDt;
        const r = this.rng;
        let hitPlayer = false;
        const shake = this._pendingShake;
        this._pendingShake = null;

        // Fade impact flash rapidly
        if (this.flashAlpha > 0) {
            this.flashAlpha = Math.max(0, this.flashAlpha - safeDt * 3.4);
        }

        // Update expanding shockwave ring
        if (this.shockwave) {
            this.shockwave.life -= safeDt;
            const prog = 1 - Math.max(0, this.shockwave.life / this.shockwave.maxLife);
            this.shockwave.radius = 16 + (this.shockwave.maxRadius - 16) * (1 - Math.pow(1 - prog, 2.5));
            if (this.shockwave.life <= 0) this.shockwave = null;
        }

        // Update sparks
        for (let i = this.sparks.length - 1; i >= 0; i--) {
            const s = this.sparks[i];
            s.life -= safeDt;
            s.vy += 420 * safeDt;
            s.x += s.vx * safeDt;
            s.y += s.vy * safeDt;
            if (s.life <= 0 || s.y > CONFIG.GROUND_Y + 30) {
                this.sparks.splice(i, 1);
            }
        }

        // Update dust plumes
        for (let i = this.dust.length - 1; i >= 0; i--) {
            const d = this.dust[i];
            d.life -= safeDt;
            d.x += d.vx * safeDt;
            d.y += d.vy * safeDt;
            d.vx *= Math.pow(0.28, safeDt);
            d.vy += 55 * safeDt;
            d.radius += 16 * safeDt;
            if (d.life <= 0) this.dust.splice(i, 1);
        }

        // State machine
        if (this.phase === ASTEROID_PHASE.IDLE) {
            if (this.autoSchedule && this.elapsed >= this.nextEventAt) {
                this._enterWarning();
            }
            return { hitPlayer: false, shake, justCompleted: false };
        }

        if (this.phase === ASTEROID_PHASE.WARNING) {
            if (!this._warnSoundPlayed) {
                this._warnSoundPlayed = true;
                sound?.playAsteroidWarning?.();
            }
            this.phaseTimer -= safeDt;
            if (this.phaseTimer <= 0) {
                this._enterApproach(sound);
            }
            return { hitPlayer: false, shake };
        }

        if (this.phase === ASTEROID_PHASE.APPROACH && this.asteroid) {
            const a = this.asteroid;
            this.phaseTimer -= safeDt;
            const rawProg = Math.min(1, 1 - this.phaseTimer / APPROACH_DURATION);
            const eased = Math.pow(rawProg, 1.85); // accelerates dramatically toward impact
            const prevX = a.x;
            const prevY = a.y;
            a.x = a.startX + (a.endX - a.startX) * eased;
            a.y = a.startY + (a.endY - a.startY) * eased;
            a.vx = (a.x - prevX) / safeDt;
            a.vy = (a.y - prevY) / safeDt;
            a.rotation += a.rotSpeed * safeDt;

            a.trail.push({ x: a.x, y: a.y, life: 0.28 });
            for (let i = a.trail.length - 1; i >= 0; i--) {
                a.trail[i].life -= safeDt;
                if (a.trail[i].life <= 0) a.trail.splice(i, 1);
            }

            // Ember sparks shed from blazing wake
            if (r() < 0.9) {
                this._pushSpark({
                    x: a.x + (r() - 0.5) * 44,
                    y: a.y + (r() - 0.5) * 44,
                    vx: -a.vx * 0.14 + (r() - 0.5) * 90,
                    vy: -a.vy * 0.14 + (r() - 0.5) * 90,
                    life: 0.25 + r() * 0.22,
                    maxLife: 0.48,
                    size: 1.8 + r() * 2.4,
                    hot: true
                });
            }

            if (rawProg >= 1) {
                this.asteroid = null;
                this._triggerImpact(sound);
            }
            const outShake = this._pendingShake || shake;
            this._pendingShake = null;
            return { hitPlayer: false, shake: outShake };
        }

        if (this.phase === ASTEROID_PHASE.IMPACT) {
            this.phaseTimer -= safeDt;
            this._updateFragments(safeDt, playerHitbox, energyManager, sound, (hit) => { if (hit) hitPlayer = true; });
            if (this.phaseTimer <= 0) {
                this.phase = ASTEROID_PHASE.FRAGMENTS;
            }
            return { hitPlayer, hitCause: 'Struck by an Asteroid Fragment!', shake };
        }

        if (this.phase === ASTEROID_PHASE.FRAGMENTS) {
            this._updateFragments(safeDt, playerHitbox, energyManager, sound, (hit) => { if (hit) hitPlayer = true; });
            if (this.crater) {
                this.crater.glow = Math.max(0, this.crater.glow - safeDt * 0.28);
            }
            if (this.fragments.length === 0) {
                this.phase = ASTEROID_PHASE.RECOVERY;
                this.phaseTimer = RECOVERY_DURATION;
            }
            return { hitPlayer, hitCause: 'Struck by an Asteroid Fragment!', shake };
        }

        if (this.phase === ASTEROID_PHASE.RECOVERY) {
            this.phaseTimer -= safeDt;
            if (this.crater) {
                this.crater.glow = Math.max(0, this.crater.glow - safeDt * 0.5);
                this.crater.alpha = Math.max(0, this.phaseTimer / RECOVERY_DURATION);
            }
            if (this.phaseTimer <= 0) {
                this.crater = null;
                this.sparks.length = 0;
                this.dust.length = 0;
                this.shockwave = null;
                this.lastCompletedAt = this.elapsed;
                this.phase = ASTEROID_PHASE.IDLE;
                if (this.autoSchedule) {
                    const cooldown = COOLDOWN_MIN_SEC + r() * (COOLDOWN_MAX_SEC - COOLDOWN_MIN_SEC);
                    this.nextEventAt = this.elapsed + cooldown;
                }
                return { hitPlayer: false, shake, justCompleted: true };
            }
            return { hitPlayer: false, shake, justCompleted: false };
        }

        return { hitPlayer: false, shake };
    }

    _updateFragments(dt, playerHitbox, energyManager, sound, onHit) {
        const r = this.rng;
        for (let i = this.fragments.length - 1; i >= 0; i--) {
            const f = this.fragments[i];
            f.life -= dt;
            if (f.graceTimer > 0) f.graceTimer = Math.max(0, f.graceTimer - dt);

            f.vy += f.gravity * dt;
            f.x += f.vx * dt;
            f.y += f.vy * dt;
            f.rotation += f.rotSpeed * dt;

            // Single surface bounce for designated chunks
            if (f.y + f.radius >= CONFIG.GROUND_Y && f.vy > 0) {
                if (f.canBounce && !f.bounced) {
                    f.bounced = true;
                    f.y = CONFIG.GROUND_Y - f.radius;
                    f.vy = -Math.max(155, f.vy * 0.52);
                    f.vx *= 0.85;
                    this._pushDust({
                        x: f.x,
                        y: CONFIG.GROUND_Y - 3,
                        vx: (r() - 0.5) * 40,
                        vy: -25,
                        radius: 6,
                        life: 0.45,
                        maxLife: 0.45,
                        shade: '#94a3b8'
                    });
                } else {
                    this.fragments.splice(i, 1);
                    continue;
                }
            }

            // Record compact heat trail
            f.trail.push({ x: f.x, y: f.y });
            if (f.trail.length > 5) f.trail.shift();

            // Remove offscreen / expired
            if (f.life <= 0 || f.x < -60 || f.x > CONFIG.CANVAS_WIDTH + 60 || f.y > CONFIG.CANVAS_HEIGHT + 40) {
                this.fragments.splice(i, 1);
                continue;
            }

            // Fair collision check against existing player hitbox
            if (playerHitbox && f.graceTimer <= 0) {
                const hitR = f.radius * 0.72;
                if (
                    playerHitbox.x < f.x + hitR &&
                    playerHitbox.x + playerHitbox.width > f.x - hitR &&
                    playerHitbox.y < f.y + hitR &&
                    playerHitbox.y + playerHitbox.height > f.y - hitR
                ) {
                    if (energyManager?.shieldActive) {
                        // Shield absorbs fragment cleanly with sparks
                        for (let k = 0; k < 6; k++) {
                            this._pushSpark({
                                x: f.x,
                                y: f.y,
                                vx: (r() - 0.5) * 200,
                                vy: (r() - 0.5) * 200,
                                life: 0.3,
                                maxLife: 0.3,
                                size: 2.2,
                                hot: false
                            });
                        }
                        this.fragments.splice(i, 1);
                        continue;
                    }
                    onHit(true);
                    sound?.playImpact?.();
                }
            }
        }
    }

    draw(ctx, lowPerf = false) {
        if (this.phase === ASTEROID_PHASE.IDLE && !this.crater && this.sparks.length === 0 && this.dust.length === 0) {
            return;
        }

        // 1. Temporary impact crater & molten afterglow
        if (this.crater) {
            this._drawCrater(ctx, this.crater);
        }

        // 2. Trajectory reticle during WARNING & APPROACH
        if (this.phase === ASTEROID_PHASE.WARNING || this.phase === ASTEROID_PHASE.APPROACH) {
            this._drawTrajectoryGuide(ctx);
        }

        // 3. Expanding shockwave ring on ground
        if (this.shockwave) {
            this._drawShockwave(ctx, this.shockwave);
        }

        // 4. Lunar dust plumes
        for (const d of this.dust) {
            const a = Math.max(0, d.life / d.maxLife) * 0.55;
            ctx.save();
            ctx.globalAlpha = a;
            ctx.fillStyle = d.shade;
            ctx.beginPath();
            ctx.arc(d.x, d.y, d.radius, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }

        // 5. Massive approaching asteroid + blazing wake
        if (this.asteroid) {
            this._drawApproachingAsteroid(ctx, this.asteroid, lowPerf);
        }

        // 6. Flying rocky fragments
        for (const f of this.fragments) {
            this._drawFragment(ctx, f, lowPerf);
        }

        // 7. Sparks & embers
        for (const s of this.sparks) {
            const a = Math.max(0, s.life / s.maxLife);
            ctx.save();
            ctx.globalAlpha = a;
            ctx.fillStyle = s.hot ? (a > 0.55 ? '#fef08a' : '#f97316') : '#38bdf8';
            ctx.beginPath();
            ctx.arc(s.x, s.y, s.size, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }

        // 8. Brief bright impact flash
        if (this.flashAlpha > 0.01) {
            ctx.save();
            ctx.fillStyle = `rgba(255, 232, 190, ${this.flashAlpha * 0.58})`;
            ctx.fillRect(0, 0, CONFIG.CANVAS_WIDTH, CONFIG.CANVAS_HEIGHT);
            ctx.restore();
        }

        // 9. Cinematic lunar emergency warning panel
        if (this.phase === ASTEROID_PHASE.WARNING) {
            this._drawWarningOverlay(ctx, lowPerf);
        }
    }

    _drawCrater(ctx, c) {
        ctx.save();
        ctx.globalAlpha = c.alpha;
        // Dark scorched impact bowl
        ctx.fillStyle = 'rgba(12, 10, 10, 0.85)';
        ctx.beginPath();
        ctx.ellipse(c.x, c.y + 8, c.width * 0.55, 16, 0, 0, Math.PI * 2);
        ctx.fill();

        // Raised rocky rim
        ctx.strokeStyle = 'rgba(203, 213, 225, 0.45)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(c.x, c.y + 4, c.width * 0.58, 12, 0, Math.PI, Math.PI * 2);
        ctx.stroke();

        // Molten ember afterglow
        if (c.glow > 0.02) {
            const grad = ctx.createRadialGradient(c.x, c.y + 2, 4, c.x, c.y + 2, c.width * 0.65);
            grad.addColorStop(0, `rgba(254, 240, 138, ${c.glow * 0.85})`);
            grad.addColorStop(0.35, `rgba(249, 115, 22, ${c.glow * 0.55})`);
            grad.addColorStop(1, 'rgba(249, 115, 22, 0)');
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.ellipse(c.x, c.y + 2, c.width * 0.72, 26, 0, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
    }

    _drawShockwave(ctx, sw) {
        const a = Math.max(0, sw.life / sw.maxLife);
        ctx.save();
        // Expanding glowing amber-orange shockwave ellipse hugging the ground
        ctx.strokeStyle = `rgba(251, 146, 60, ${a * 0.9})`;
        ctx.lineWidth = 2 + a * 8;
        ctx.beginPath();
        ctx.ellipse(sw.x, sw.y + 2, sw.radius, sw.radius * 0.14 + 4, 0, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = `rgba(254, 249, 195, ${a * 0.8})`;
        ctx.lineWidth = 1.5 + a * 2.5;
        ctx.beginPath();
        ctx.ellipse(sw.x, sw.y + 2, sw.radius * 0.92, sw.radius * 0.11 + 3, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
    }

    _drawTrajectoryGuide(ctx) {
        const a = this.asteroid;
        if (!a) return;
        const pulse = 0.5 + 0.5 * Math.sin(this.phaseTimer * 14);
        ctx.save();

        // Subtle dashed approach trajectory line from sky to ground impact point
        ctx.strokeStyle = `rgba(251, 146, 60, ${0.24 + pulse * 0.28})`;
        ctx.lineWidth = 2.5;
        ctx.setLineDash([12, 10]);
        ctx.beginPath();
        ctx.moveTo(a.startX, Math.max(0, a.startY));
        ctx.lineTo(this.targetX, CONFIG.GROUND_Y);
        ctx.stroke();
        ctx.setLineDash([]);

        // Glowing target zone on the lunar ground
        const warnGrad = ctx.createRadialGradient(this.targetX, CONFIG.GROUND_Y, 6, this.targetX, CONFIG.GROUND_Y, 96);
        warnGrad.addColorStop(0, `rgba(239, 68, 68, ${0.42 + pulse * 0.24})`);
        warnGrad.addColorStop(0.55, `rgba(249, 115, 22, ${0.18 + pulse * 0.12})`);
        warnGrad.addColorStop(1, 'rgba(249, 115, 22, 0)');
        ctx.fillStyle = warnGrad;
        ctx.beginPath();
        ctx.ellipse(this.targetX, CONFIG.GROUND_Y, 96, 18, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = `rgba(251, 146, 60, ${0.65 + pulse * 0.3})`;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.ellipse(this.targetX, CONFIG.GROUND_Y, 54 + pulse * 10, 10, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
    }

    _drawApproachingAsteroid(ctx, a, lowPerf) {
        // 1. Blazing amber-orange-white wake behind asteroid
        const dx = a.endX - a.startX;
        const dy = a.endY - a.startY;
        const len = Math.hypot(dx, dy) || 1;
        const ux = dx / len;
        const uy = dy / len;

        ctx.save();
        const tailLen = lowPerf ? 180 : 270;
        const wakeGrad = ctx.createLinearGradient(a.x, a.y, a.x - ux * tailLen, a.y - uy * tailLen);
        wakeGrad.addColorStop(0, 'rgba(254, 240, 138, 0.92)');
        wakeGrad.addColorStop(0.22, 'rgba(249, 115, 22, 0.78)');
        wakeGrad.addColorStop(0.60, 'rgba(220, 38, 38, 0.30)');
        wakeGrad.addColorStop(1, 'rgba(220, 38, 38, 0)');
        ctx.fillStyle = wakeGrad;
        ctx.beginPath();
        ctx.moveTo(a.x + -uy * a.radius * 0.9, a.y + ux * a.radius * 0.9);
        ctx.lineTo(a.x - ux * tailLen, a.y - uy * tailLen);
        ctx.lineTo(a.x + uy * a.radius * 0.9, a.y - ux * a.radius * 0.9);
        ctx.closePath();
        ctx.fill();
        ctx.restore();

        // 2. Massive rugged cratered asteroid body
        ctx.save();
        ctx.translate(a.x, a.y);
        ctx.rotate(a.rotation);

        if (!lowPerf) {
            ctx.shadowColor = '#f97316';
            ctx.shadowBlur = 24;
        }
        tracePoly(ctx, a.shape.points);
        const bodyGrad = ctx.createRadialGradient(-a.radius * 0.25, -a.radius * 0.25, 6, 0, 0, a.radius * 1.15);
        bodyGrad.addColorStop(0, '#6b5e54');
        bodyGrad.addColorStop(0.45, '#3b3532');
        bodyGrad.addColorStop(0.82, '#1d1a1a');
        bodyGrad.addColorStop(1, '#09090b');
        ctx.fillStyle = bodyGrad;
        ctx.fill();
        ctx.shadowBlur = 0;

        // Clipped craters & rugged fissures
        ctx.save();
        tracePoly(ctx, a.shape.points);
        ctx.clip();
        for (const c of a.shape.craters) {
            ctx.save();
            ctx.translate(c.x, c.y);
            ctx.rotate(c.rot);
            ctx.fillStyle = 'rgba(214, 211, 209, 0.22)';
            ctx.beginPath();
            ctx.ellipse(1.5, 1.5, c.rx + 1.5, c.ry + 1.2, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = 'rgba(10, 9, 10, 0.80)';
            ctx.beginPath();
            ctx.ellipse(0, 0, c.rx, c.ry, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }
        ctx.restore();

        // Heated glowing amber-orange edge
        tracePoly(ctx, a.shape.points);
        ctx.strokeStyle = 'rgba(251, 146, 60, 0.85)';
        ctx.lineWidth = 3.2;
        ctx.stroke();

        ctx.restore();
    }

    _drawFragment(ctx, f, lowPerf) {
        // Short streaking ember tail so fragments pop unmistakably vs rocks/coins
        if (f.trail.length >= 2) {
            const head = f.trail[f.trail.length - 1];
            const tail = f.trail[0];
            const tGrad = ctx.createLinearGradient(head.x, head.y, tail.x, tail.y);
            tGrad.addColorStop(0, 'rgba(249, 115, 22, 0.65)');
            tGrad.addColorStop(1, 'rgba(249, 115, 22, 0)');
            ctx.save();
            ctx.strokeStyle = tGrad;
            ctx.lineWidth = Math.max(3, f.radius * 0.7);
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(head.x, head.y);
            ctx.lineTo(tail.x, tail.y);
            ctx.stroke();
            ctx.restore();
        }

        ctx.save();
        ctx.translate(f.x, f.y);
        ctx.rotate(f.rotation);
        if (!lowPerf) {
            ctx.shadowColor = '#ea580c';
            ctx.shadowBlur = 8;
        }
        tracePoly(ctx, f.shape.points);
        ctx.fillStyle = '#3c3633';
        ctx.fill();
        ctx.shadowBlur = 0;

        // Tiny crater accent
        const c = f.shape.craters[0];
        if (c) {
            ctx.fillStyle = 'rgba(10, 10, 12, 0.72)';
            ctx.beginPath();
            ctx.ellipse(c.x * 0.6, c.y * 0.6, Math.max(1.5, c.rx * 0.7), Math.max(1.2, c.ry * 0.7), 0, 0, Math.PI * 2);
            ctx.fill();
        }

        ctx.strokeStyle = '#fb923c';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.restore();
    }

    _drawWarningOverlay(ctx, lowPerf) {
        const w = 470;
        const h = 114;
        const x = (CONFIG.CANVAS_WIDTH - w) / 2;
        const y = 94;
        const pulse = 0.5 + 0.5 * Math.sin(this.phaseTimer * 12);
        const progress = Math.max(0, Math.min(1, 1 - this.phaseTimer / WARNING_DURATION));

        ctx.save();

        // Dark translucent lunar emergency alert panel
        ctx.fillStyle = 'rgba(10, 14, 24, 0.88)';
        ctx.beginPath();
        ctx.roundRect ? ctx.roundRect(x, y, w, h, 10) : ctx.rect(x, y, w, h);
        ctx.fill();

        // Subtle horizontal scanline sweep
        if (!lowPerf) {
            const scanY = y + 8 + ((WARNING_DURATION - this.phaseTimer) * 140) % (h - 16);
            ctx.fillStyle = 'rgba(249, 115, 22, 0.14)';
            ctx.fillRect(x + 2, scanY, w - 4, 4);
        }

        // Amber/orange glowing border + red corner accents
        ctx.strokeStyle = `rgba(249, 115, 22, ${0.65 + pulse * 0.35})`;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.roundRect ? ctx.roundRect(x, y, w, h, 10) : ctx.rect(x, y, w, h);
        ctx.stroke();

        // Crisp red corner brackets
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 3;
        const c = 14;
        ctx.beginPath();
        ctx.moveTo(x, y + c); ctx.lineTo(x, y); ctx.lineTo(x + c, y);
        ctx.moveTo(x + w - c, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + c);
        ctx.moveTo(x, y + h - c); ctx.lineTo(x, y + h); ctx.lineTo(x + c, y + h);
        ctx.moveTo(x + w - c, y + h); ctx.lineTo(x + w, y + h); ctx.lineTo(x + w, y + h - c);
        ctx.stroke();

        // Custom asteroid-impact alert icon (left side)
        const ix = x + 46;
        const iy = y + 52;
        ctx.fillStyle = `rgba(239, 68, 68, ${0.20 + pulse * 0.20})`;
        ctx.beginPath();
        ctx.moveTo(ix, iy - 26);
        ctx.lineTo(ix + 26, iy + 20);
        ctx.lineTo(ix - 26, iy + 20);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#fb923c';
        ctx.lineWidth = 2.2;
        ctx.stroke();

        // Mini falling asteroid inside alert icon
        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(ix - 10, iy - 8);
        ctx.lineTo(ix + 2, iy + 6);
        ctx.stroke();
        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.arc(ix + 4, iy + 8, 5, 0, Math.PI * 2);
        ctx.fill();

        // Alert typography
        const tx = x + 88;
        ctx.textAlign = 'left';
        ctx.fillStyle = '#fb923c';
        ctx.font = '900 18px Orbitron, "Space Grotesk", sans-serif';
        ctx.fillText('LUNAR IMPACT WARNING', tx, y + 34);

        ctx.fillStyle = '#fef3c7';
        ctx.font = '700 13px "Space Grotesk", sans-serif';
        ctx.fillText('MASSIVE ASTEROID DETECTED', tx, y + 56);

        ctx.fillStyle = '#fca5a5';
        ctx.font = '600 11px "Space Mono", monospace';
        ctx.fillText('IMPACT TRAJECTORY CONFIRMED — TAKE COVER', tx, y + 75);

        // Countdown text + progress bar
        ctx.textAlign = 'right';
        ctx.fillStyle = '#fef08a';
        ctx.font = '700 13px "Space Mono", monospace';
        ctx.fillText(`T-${Math.max(0, this.phaseTimer).toFixed(1)}s`, x + w - 16, y + 34);

        const barX = tx;
        const barY = y + 88;
        const barW = w - (tx - x) - 18;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.fillRect(barX, barY, barW, 8);
        const barGrad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
        barGrad.addColorStop(0, '#f59e0b');
        barGrad.addColorStop(1, '#ef4444');
        ctx.fillStyle = barGrad;
        ctx.fillRect(barX, barY, barW * progress, 8);

        ctx.restore();
    }
}
