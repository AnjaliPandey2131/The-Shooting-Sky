/* -------------------------------------------------------------
   SHOOTING SKY — CHALLENGE MODE: DRAGON ATTACK SYSTEM (BALANCED)
   Exclusive to Challenge Mode ('challenge').
   Uses the player's actual dragon artwork:
     - assets/images/dragon_side.png  (LEFT, horizontally flipped for RIGHT)
     - assets/images/dragon_front.png (ABOVE overhead attack)
   Includes:
     - Dragon Shield / Cosmic Fire Protection orb (7.5s dragon-only shield)
     - Red danger atmosphere & clear warning banner (1.6-2.0s lead time)
     - 5 Varied Attack Patterns:
         FIRE_BREATH, BITING_ATTACK, GROUND_FIRE_WAVE,
         DOUBLE_SIDE_FIRE, OVERHEAD_FIRE
     - Balanced 6-stage progression (never resets timer)
   ------------------------------------------------------------- */

import { CONFIG } from './config.js';
import { FloatingText } from './coins.js';

export const DRAGON_SHIELD_DURATION = 7.5; // seconds of dragon-only protection

export const CHALLENGE_STAGES = [
    { level: 1, name: 'FIRST DRAGON ATTACK',    minSec: 0,   hazardSpeedMult: 1.00, spawnRateMult: 1.00 },
    { level: 2, name: 'INCREASING PRESSURE',    minSec: 30,  hazardSpeedMult: 1.08, spawnRateMult: 1.10 },
    { level: 3, name: 'OVERHEAD DRAGON WAVE',   minSec: 60,  hazardSpeedMult: 1.15, spawnRateMult: 1.20 },
    { level: 4, name: 'MULTI-DIRECTIONAL',      minSec: 90,  hazardSpeedMult: 1.22, spawnRateMult: 1.30 },
    { level: 5, name: 'DOUBLE ATTACK WAVES',    minSec: 120, hazardSpeedMult: 1.30, spawnRateMult: 1.40 },
    { level: 6, name: 'EXTREME DRAGON ASSAULT', minSec: 150, hazardSpeedMult: 1.38, spawnRateMult: 1.50 }
];

const DRAGON_SIDE_SRC  = 'assets/images/dragon_side.png';
const DRAGON_FRONT_SRC = 'assets/images/dragon_front.png';

// Shared singleton images — loaded once, reused across all runs
const _spriteCache = { side: null, front: null, initialized: false };

function _ensureSpritesLoaded() {
    if (_spriteCache.initialized) return _spriteCache;
    _spriteCache.initialized = true;
    if (typeof Image !== 'undefined') {
        const sideImg = new Image();
        sideImg.src = DRAGON_SIDE_SRC;
        _spriteCache.side = sideImg;

        const frontImg = new Image();
        frontImg.src = DRAGON_FRONT_SRC;
        _spriteCache.front = frontImg;
    }
    return _spriteCache;
}

export class DragonAttackManager {
    constructor() {
        this.sprites = _ensureSpritesLoaded();
        this.reset();
    }

    reset() {
        this.dragons = [];
        this.fireballs = [];
        this.groundWaves = [];
        this.particles = [];
        this.floatingTexts = [];

        // Dragon Shield / Cosmic Fire Protection
        this.shieldOrb = null;        // { x, y, baseY, r, age, life, collected }
        this.dragonShieldTimer = 0;   // active remaining seconds (dragon attacks only)
        this.shieldsBlockedCount = 0;

        this.stageIndex = 0;
        this.elapsed = 0;
        this.stageJustChanged = false;

        this.dangerAlpha = 0;
        this.dangerTarget = 0;
        this.warningBanner = null;
        this.impactFlash = 0;

        this.activeEvent = null;
        this.nextExtremeAt = 158;
        this.extremeWaveCount = 0;

        const pickSide = () => (Math.random() < 0.5 ? 'LEFT' : 'RIGHT');

        // Balanced single-fire scheduler across stages 1-5
        // shieldSpawned flags let a reachable Dragon Shield appear ~2.8s before each attack
        this.schedule = [
            // Stage 1 (0-30s): 3 dragons, gentle fire breath, generous escape route
            { time: 11.5, type: pickSide(),      count: 3, stage: 1, pattern: 'FIRE_BREATH',      shieldSpawned: false, triggered: false },
            // Stage 2 (30-60s): 3-4 dragons + jumpable ground fire wave
            { time: 41.5, type: pickSide(),      count: 3 + (Math.random() < 0.5 ? 1 : 0), stage: 2, pattern: 'GROUND_FIRE_WAVE', shieldSpawned: false, triggered: false },
            // Stage 3 (60-90s): 4-5 overhead dragons with wide dodging gaps
            { time: 72.0, type: 'ABOVE',         count: 4 + (Math.random() < 0.5 ? 1 : 0), stage: 3, pattern: 'OVERHEAD_FIRE',    shieldSpawned: false, triggered: false },
            // Stage 4 (90-120s): coordinated dual-side staggered attack
            { time: 102.0, type: 'DUAL',         count: 4, stage: 4, pattern: 'DOUBLE_SIDE_FIRE', shieldSpawned: false, triggered: false },
            // Stage 5 (120-150s): two attack waves with recovery gap
            { time: 126.0, type: 'DUAL',         count: 4, stage: 5, pattern: 'DOUBLE_SIDE_FIRE', shieldSpawned: false, triggered: false },
            { time: 141.0, type: 'ABOVE',        count: 4, stage: 5, pattern: 'OVERHEAD_FIRE',    shieldSpawned: false, triggered: false }
        ];
    }

    get isDragonShieldActive() {
        return this.dragonShieldTimer > 0;
    }

    get currentStage() {
        return CHALLENGE_STAGES[this.stageIndex] || CHALLENGE_STAGES[0];
    }

    getProgressiveMultipliers() {
        const base = this.currentStage;
        if (this.elapsed <= 150) {
            return { hazardSpeedMult: base.hazardSpeedMult, spawnRateMult: base.spawnRateMult };
        }
        const extraSteps = Math.floor((this.elapsed - 150) / 30);
        return {
            hazardSpeedMult: Math.min(1.52, base.hazardSpeedMult + extraSteps * 0.04),
            spawnRateMult: Math.min(1.70, base.spawnRateMult + extraSteps * 0.05)
        };
    }

    update(dt, playerHitbox, sound) {
        this.elapsed += dt;
        this.stageJustChanged = false;
        if (this.impactFlash > 0) this.impactFlash = Math.max(0, this.impactFlash - dt * 3.5);
        if (this.dragonShieldTimer > 0) {
            this.dragonShieldTimer = Math.max(0, this.dragonShieldTimer - dt);
        }

        // Update floating text notices
        for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
            this.floatingTexts[i].update(dt);
            if (!this.floatingTexts[i].alive) this.floatingTexts.splice(i, 1);
        }

        // Stage progression (every 30s, never resets)
        const nextIdx = Math.min(CHALLENGE_STAGES.length - 1, Math.floor(this.elapsed / 30));
        if (nextIdx > this.stageIndex) {
            this.stageIndex = nextIdx;
            this.stageJustChanged = true;
            const st = this.currentStage;
            this.floatingTexts.push(new FloatingText(CONFIG.CANVAS_WIDTH / 2, 108, `STAGE ${st.level}: ${st.name}`, '#fb7185'));
        }

        // Spawn Dragon Shield collectible ~2.8s before upcoming scheduled attack
        if (!this.shieldOrb && !this.isDragonShieldActive) {
            const upcoming = this.schedule.find(s => !s.triggered && !s.shieldSpawned && (s.time - this.elapsed) <= 3.0 && (s.time - this.elapsed) > 0.2);
            if (upcoming) {
                upcoming.shieldSpawned = true;
                this._spawnShieldOrb(playerHitbox);
            }
        }

        // Update Dragon Shield collectible & check player pickup
        if (this.shieldOrb && !this.shieldOrb.collected) {
            const orb = this.shieldOrb;
            orb.age += dt;
            orb.y = orb.baseY + Math.sin(orb.age * 3.6) * 7;

            if (playerHitbox) {
                const orbHB = { x: orb.x - orb.r, y: orb.y - orb.r, width: orb.r * 2, height: orb.r * 2 };
                if (this._overlaps(playerHitbox, orbHB)) {
                    orb.collected = true;
                    this.shieldOrb = null;
                    this.dragonShieldTimer = DRAGON_SHIELD_DURATION;
                    if (sound && typeof sound.playShieldEarned === 'function') sound.playShieldEarned();
                    this.floatingTexts.push(new FloatingText(orb.x, orb.y - 26, 'DRAGON SHIELD ACTIVE! (7.5s)', '#38bdf8'));
                }
            }
            if (this.shieldOrb && orb.age >= orb.life) {
                this.shieldOrb = null;
            }
        }

        // Trigger scheduled attack events (single-fire per slot)
        if (!this.activeEvent) {
            const slot = this.schedule.find(s => !s.triggered && this.elapsed >= s.time);
            if (slot) {
                slot.triggered = true;
                this._beginEvent(slot.type, slot.count, slot.stage, slot.pattern, sound);
            } else if (this.elapsed >= 150 && this.elapsed >= this.nextExtremeAt) {
                const types = ['LEFT', 'RIGHT', 'ABOVE', 'DUAL'];
                const patterns = ['FIRE_BREATH', 'GROUND_FIRE_WAVE', 'BITING_ATTACK', 'OVERHEAD_FIRE'];
                const type = types[Math.floor(Math.random() * types.length)];
                const pattern = type === 'ABOVE'
                    ? 'OVERHEAD_FIRE'
                    : (type === 'DUAL' ? 'DOUBLE_SIDE_FIRE' : patterns[Math.floor(Math.random() * 3)]);
                const count = Math.min(5, 4 + Math.floor(this.extremeWaveCount / 3));
                this._spawnShieldOrb(playerHitbox);
                this._beginEvent(type, count, 6, pattern, sound);
                this.extremeWaveCount++;
                const gap = Math.max(9.5, 13.0 - this.extremeWaveCount * 0.45);
                this.nextExtremeAt = this.elapsed + gap;
            }
        }

        // Update active event phase (WARN -> ATTACK -> FADE)
        if (this.activeEvent) {
            const ev = this.activeEvent;
            ev.timer += dt;
            if (ev.phase === 'WARN') {
                this.dangerTarget = 1;
                if (ev.timer >= ev.warnDuration) {
                    ev.phase = 'ATTACK';
                    ev.timer = 0;
                    ev.spawned = true;
                    this._spawnDragons(ev.type, ev.count, ev.stage, ev.pattern, sound);
                }
            } else if (ev.phase === 'ATTACK') {
                this.dangerTarget = 0.65;
                if (ev.timer >= ev.eventDuration && this.dragons.length === 0 && this.fireballs.length === 0 && this.groundWaves.length === 0) {
                    this.activeEvent = null;
                    this.warningBanner = null;
                    this.dangerTarget = 0;
                } else if (ev.timer >= ev.eventDuration) {
                    this.dangerTarget = 0.2;
                    this.warningBanner = null;
                }
            }
        } else {
            this.dangerTarget = 0;
        }

        // Smooth fade for red danger environment
        const fadeSpeed = this.dangerTarget > this.dangerAlpha ? 1.8 : 1.1;
        this.dangerAlpha += (this.dangerTarget - this.dangerAlpha) * Math.min(1, dt * fadeSpeed * 2.5);
        if (this.dangerTarget === 0 && this.dangerAlpha < 0.01) this.dangerAlpha = 0;

        if (this.warningBanner) {
            this.warningBanner.timer -= dt;
            if (this.warningBanner.timer <= 0) this.warningBanner = null;
        }

        let hitPlayer = false;
        let hitCause = '';

        // Update dragons & tight head/mouth bite collision
        for (let i = this.dragons.length - 1; i >= 0; i--) {
            const d = this.dragons[i];
            d.age += dt;
            if (d.age < d.delay) continue;

            const activeAge = d.age - d.delay;
            d.x += d.vx * dt;
            d.y += d.vy * dt;

            // Gentle bobbing + forward bite lunge scale pulse
            const biteWave = Math.sin(activeAge * 5.8 + d.phaseOffset);
            d.biteScale = 1 + Math.max(0, biteWave) * 0.08;
            if (d.dir === 'LEFT' || d.dir === 'RIGHT') {
                d.y += Math.sin(activeAge * 2.2 + d.phaseOffset) * 18 * dt;
            } else {
                d.x += Math.sin(activeAge * 2.0 + d.phaseOffset) * 16 * dt;
            }

            // Controlled fire-breath emission inside viewport
            const inView = d.x > 60 && d.x < CONFIG.CANVAS_WIDTH - 60 && d.y > 40 && d.y < CONFIG.CANVAS_HEIGHT - 120;
            if (inView && d.shotsFired < d.maxShots) {
                d.fireTimer -= dt;
                if (d.fireTimer <= 0) {
                    d.fireTimer = d.fireCooldown;
                    d.shotsFired++;
                    if (d.pattern === 'GROUND_FIRE_WAVE' && d.shotsFired === 1 && this.groundWaves.length === 0) {
                        this._spawnGroundWave(d.dir);
                    } else if (d.pattern !== 'BITING_ATTACK') {
                        this._spawnFireball(d, sound);
                    }
                }
            }

            // Bite collision (blocked cleanly by Dragon Shield)
            if (!d.hasHit && !hitPlayer && inView && playerHitbox) {
                const dhb = this._getDragonHitbox(d);
                if (this._overlaps(playerHitbox, dhb)) {
                    d.hasHit = true;
                    if (this.isDragonShieldActive) {
                        this.shieldsBlockedCount++;
                        this.floatingTexts.push(new FloatingText(d.x, d.y - 30, 'BLOCKED!', '#38bdf8'));
                    } else {
                        hitPlayer = true;
                        hitCause = `Bitten by a Cosmic Dragon (${d.dir})!`;
                        this.impactFlash = 1;
                    }
                }
            }

            if (
                d.age > d.maxLife ||
                (d.dir === 'LEFT'  && d.x > CONFIG.CANVAS_WIDTH + 220) ||
                (d.dir === 'RIGHT' && d.x < -220) ||
                (d.dir === 'ABOVE' && d.y > CONFIG.CANVAS_HEIGHT + 180)
            ) {
                this.dragons.splice(i, 1);
            }
        }

        // Update fireballs (predictable dodgeable lanes, tight hitbox matching visible core)
        const maxParticles = window.__ssLowPerf ? 28 : 70;
        for (let i = this.fireballs.length - 1; i >= 0; i--) {
            const f = this.fireballs[i];
            f.age += dt;
            f.x += f.vx * dt;
            f.y += f.vy * dt;

            if (this.particles.length < maxParticles && Math.random() < 0.55) {
                const colors = ['#fef08a', '#fb923c', '#ef4444'];
                this.particles.push({
                    x: f.x + (Math.random() - 0.5) * 6,
                    y: f.y + (Math.random() - 0.5) * 6,
                    vx: -f.vx * 0.1 + (Math.random() - 0.5) * 20,
                    vy: -f.vy * 0.1 + (Math.random() - 0.5) * 20,
                    r: 2.5 + Math.random() * 3.5,
                    life: 0.28 + Math.random() * 0.16,
                    maxLife: 0.44,
                    color: colors[Math.floor(Math.random() * colors.length)]
                });
            }

            if (!f.hasHit && !hitPlayer && playerHitbox) {
                const hr = f.r * 0.65; // tight hitbox matches visible bright core
                const fhb = { x: f.x - hr, y: f.y - hr, width: hr * 2, height: hr * 2 };
                if (this._overlaps(playerHitbox, fhb)) {
                    f.hasHit = true;
                    if (this.isDragonShieldActive) {
                        this.shieldsBlockedCount++;
                        this.floatingTexts.push(new FloatingText(f.x, f.y - 16, 'SHIELDED!', '#38bdf8'));
                    } else {
                        hitPlayer = true;
                        hitCause = 'Scorched by Dragon Fire!';
                        this.impactFlash = 1;
                    }
                }
            }

            if (f.hasHit || f.age > 5.0 || f.x < -60 || f.x > CONFIG.CANVAS_WIDTH + 60 || f.y < -60 || f.y > CONFIG.CANVAS_HEIGHT + 60) {
                this.fireballs.splice(i, 1);
            }
        }

        // Update jumpable Ground Fire Waves
        for (let i = this.groundWaves.length - 1; i >= 0; i--) {
            const w = this.groundWaves[i];
            w.x += w.vx * dt;
            w.age += dt;
            if (!w.hasHit && !hitPlayer && playerHitbox) {
                // Low height (36px) so a normal jump cleanly clears it
                const whb = { x: w.x - 24, y: CONFIG.GROUND_Y - 36, width: 48, height: 34 };
                if (this._overlaps(playerHitbox, whb)) {
                    w.hasHit = true;
                    if (this.isDragonShieldActive) {
                        this.shieldsBlockedCount++;
                        this.floatingTexts.push(new FloatingText(w.x, CONFIG.GROUND_Y - 56, 'BLOCKED!', '#38bdf8'));
                    } else {
                        hitPlayer = true;
                        hitCause = 'Hit by a Ground Fire Wave! (Jump over it)';
                        this.impactFlash = 1;
                    }
                }
            }
            if (w.hasHit || w.x < -80 || w.x > CONFIG.CANVAS_WIDTH + 80) {
                this.groundWaves.splice(i, 1);
            }
        }

        // Decorative particles cleanup
        for (let i = this.particles.length - 1; i >= 0; i--) {
            const p = this.particles[i];
            p.life -= dt;
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            if (p.life <= 0) this.particles.splice(i, 1);
        }

        return { hitPlayer, hitCause };
    }

    _spawnShieldOrb(playerHitbox) {
        const px = playerHitbox ? (playerHitbox.x + playerHitbox.width / 2) : CONFIG.CANVAS_WIDTH / 2;
        // Place within easy walking reach (120-260px away from player) inside safe screen bounds
        const offset = (px > CONFIG.CANVAS_WIDTH / 2 ? -1 : 1) * (150 + Math.random() * 90);
        const x = Math.max(180, Math.min(CONFIG.CANVAS_WIDTH - 180, px + offset));
        const baseY = CONFIG.GROUND_Y - 62;
        this.shieldOrb = { x, y: baseY, baseY, r: 22, age: 0, life: 10.0, collected: false };
    }

    _beginEvent(type, count, stage, pattern, sound) {
        const dirLabels = {
            LEFT:  'APPROACHING FROM THE LEFT ▶',
            RIGHT: '◀ APPROACHING FROM THE RIGHT',
            ABOVE: '▼ APPROACHING FROM ABOVE ▼',
            DUAL:  '◀ BOTH SIDES (STAY CENTER!) ▶'
        };
        const shieldHint = (this.shieldOrb && !this.shieldOrb.collected) ? '  •  🛡 GRAB SHIELD!' : '';
        this.activeEvent = {
            type,
            count,
            stage,
            pattern,
            phase: 'WARN',
            timer: 0,
            warnDuration: 1.75,
            eventDuration: 5.0,
            spawned: false
        };
        this.warningBanner = {
            text: '⚠ DRAGON ATTACK INCOMING!',
            dirText: `${dirLabels[type] || dirLabels.LEFT}${shieldHint}`,
            timer: 2.3,
            duration: 2.3
        };
        if (sound && typeof sound.playNearMiss === 'function') sound.playNearMiss();
    }

    _spawnDragons(type, count, stage, pattern, sound) {
        if (sound && typeof sound.playImpact === 'function') sound.playImpact();
        const W = CONFIG.CANVAS_WIDTH;
        const speedBoost = 1 + (stage - 1) * 0.08;

        if (type === 'LEFT' || type === 'RIGHT') {
            // Keep lanes clearly above ground-level player path for fair vertical dodge space
            const lanesY = [205, 295, 385, 445];
            for (let i = 0; i < count; i++) {
                const y = lanesY[i % lanesY.length];
                const vx = (type === 'LEFT' ? 1 : -1) * (250 + Math.random() * 40) * speedBoost;
                this.dragons.push({
                    dir: type,
                    pattern,
                    x: type === 'LEFT' ? -150 - i * 40 : W + 150 + i * 40,
                    y,
                    vx,
                    vy: 0,
                    w: 148,
                    h: 103, // natural 279:195 ratio
                    delay: i * 0.85,
                    age: 0,
                    maxLife: 9.0,
                    phaseOffset: i * 1.1,
                    biteScale: 1,
                    fireTimer: 0.65 + i * 0.15,
                    fireCooldown: stage >= 4 ? 1.8 : 2.2,
                    shotsFired: 0,
                    maxShots: stage >= 4 ? 2 : 1,
                    hasHit: false
                });
            }
        } else if (type === 'ABOVE') {
            // Generous horizontal spacing so safe corridors are always obvious
            const margin = 175;
            const span = W - margin * 2;
            for (let i = 0; i < count; i++) {
                const x = margin + (count === 1 ? span / 2 : (span * i) / (count - 1));
                this.dragons.push({
                    dir: 'ABOVE',
                    pattern: 'OVERHEAD_FIRE',
                    x,
                    y: -140 - (i % 2) * 70,
                    vx: 0,
                    vy: (155 + Math.random() * 25) * speedBoost,
                    w: 100,
                    h: 128, // natural 147:188 ratio
                    delay: i * 0.58,
                    age: 0,
                    maxLife: 8.5,
                    phaseOffset: i * 0.9,
                    biteScale: 1,
                    fireTimer: 0.75,
                    fireCooldown: 2.2,
                    shotsFired: 0,
                    maxShots: 1,
                    hasHit: false
                });
            }
        } else if (type === 'DUAL') {
            const perSide = Math.max(2, Math.floor(count / 2));
            for (let i = 0; i < perSide; i++) {
                const yL = 225 + i * 135;
                const yR = 290 + i * 135;
                this.dragons.push({
                    dir: 'LEFT',
                    pattern: 'DOUBLE_SIDE_FIRE',
                    x: -150,
                    y: yL,
                    vx: 255 * speedBoost,
                    vy: 0,
                    w: 148,
                    h: 103,
                    delay: i * 1.15,
                    age: 0,
                    maxLife: 9.0,
                    phaseOffset: i,
                    biteScale: 1,
                    fireTimer: 0.75,
                    fireCooldown: 2.2,
                    shotsFired: 0,
                    maxShots: 1,
                    hasHit: false
                });
                this.dragons.push({
                    dir: 'RIGHT',
                    pattern: 'DOUBLE_SIDE_FIRE',
                    x: W + 150,
                    y: yR,
                    vx: -255 * speedBoost,
                    vy: 0,
                    w: 148,
                    h: 103,
                    delay: i * 1.15 + 0.58, // staggered so player has clear timing
                    age: 0,
                    maxLife: 9.0,
                    phaseOffset: i + 1.5,
                    biteScale: 1,
                    fireTimer: 0.75,
                    fireCooldown: 2.2,
                    shotsFired: 0,
                    maxShots: 1,
                    hasHit: false
                });
            }
        }
    }

    _spawnFireball(dragon, sound) {
        let mx = dragon.x;
        let my = dragon.y;
        let vx = 0;
        let vy = 0;
        const speed = 240 + Math.min(60, this.stageIndex * 14);

        // Predictable, visible straight/shallow-lane trajectories (no unfair homing)
        if (dragon.dir === 'LEFT') {
            mx = dragon.x + dragon.w * 0.34;
            my = dragon.y + dragon.h * 0.14;
            vx = speed;
            vy = speed * 0.22;
        } else if (dragon.dir === 'RIGHT') {
            mx = dragon.x - dragon.w * 0.34;
            my = dragon.y + dragon.h * 0.14;
            vx = -speed;
            vy = speed * 0.22;
        } else {
            mx = dragon.x;
            my = dragon.y + dragon.h * 0.36;
            vx = 0;
            vy = speed;
        }

        this.fireballs.push({ x: mx, y: my, vx, vy, r: 13, age: 0, hasHit: false });
        if (sound && typeof sound.playNearMiss === 'function' && this.fireballs.length <= 2) {
            sound.playNearMiss();
        }
    }

    _spawnGroundWave(dir) {
        const fromLeft = dir !== 'RIGHT';
        this.groundWaves.push({
            x: fromLeft ? 20 : CONFIG.CANVAS_WIDTH - 20,
            vx: (fromLeft ? 1 : -1) * 320,
            age: 0,
            hasHit: false
        });
    }

    _getDragonHitbox(d) {
        if (d.dir === 'ABOVE') {
            return { x: d.x - 24, y: d.y - 8, width: 48, height: 56 };
        }
        const faceOffset = d.dir === 'LEFT' ? 12 : -60;
        return { x: d.x + faceOffset, y: d.y - 20, width: 48, height: 42 };
    }

    _overlaps(a, b) {
        return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
    }

    /** Draw protective cyan energy bubble around player when Dragon Shield is active. */
    drawPlayerShield(ctx, player) {
        if (!this.isDragonShieldActive || !player) return;
        const cx = player.x + player.width / 2;
        const cy = player.y + player.height / 2;
        const r = Math.max(player.width, player.height) * 0.66;
        const blink = this.dragonShieldTimer < 1.5 ? (Math.sin(this.elapsed * 18) > 0 ? 0.9 : 0.35) : 0.9;
        ctx.save();
        ctx.globalAlpha = blink;
        const g = ctx.createRadialGradient(cx, cy, r * 0.3, cx, cy, r);
        g.addColorStop(0, 'rgba(56, 189, 248, 0.08)');
        g.addColorStop(0.75, 'rgba(56, 189, 248, 0.28)');
        g.addColorStop(1, 'rgba(125, 211, 252, 0.85)');
        ctx.fillStyle = g;
        ctx.strokeStyle = '#7dd3fc';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
    }

    draw(ctx, perfMode = false) {
        const W = CONFIG.CANVAS_WIDTH;
        const H = CONFIG.CANVAS_HEIGHT;

        // 1. Red danger environment tint (smooth, never obscures gameplay)
        if (this.dangerAlpha > 0.01) {
            const pulse = 0.86 + 0.14 * Math.sin(this.elapsed * 9);
            ctx.save();
            ctx.fillStyle = `rgba(185, 28, 28, ${Math.min(0.28, this.dangerAlpha * 0.24 * pulse)})`;
            ctx.fillRect(0, 0, W, H);
            ctx.strokeStyle = `rgba(244, 63, 94, ${Math.min(0.72, this.dangerAlpha * 0.62 * pulse)})`;
            ctx.lineWidth = 7;
            ctx.strokeRect(3.5, 3.5, W - 7, H - 7);
            ctx.restore();
        }

        // 2. Dragon Shield Collectible Orb (cyan glowing energy orb + shield emblem)
        if (this.shieldOrb && !this.shieldOrb.collected) {
            const o = this.shieldOrb;
            const pulse = 0.88 + 0.12 * Math.sin(o.age * 7);
            ctx.save();
            if (!perfMode && !window.__ssLowPerf) {
                ctx.shadowColor = '#38bdf8';
                ctx.shadowBlur = 18;
            }
            const g = ctx.createRadialGradient(o.x, o.y, 4, o.x, o.y, o.r * 1.45 * pulse);
            g.addColorStop(0, '#e0f2fe');
            g.addColorStop(0.5, 'rgba(56, 189, 248, 0.72)');
            g.addColorStop(1, 'rgba(14, 165, 233, 0)');
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(o.x, o.y, o.r * 1.45 * pulse, 0, Math.PI * 2);
            ctx.fill();

            // Shield emblem inside orb
            ctx.fillStyle = '#0284c7';
            ctx.strokeStyle = '#e0f2fe';
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.moveTo(o.x, o.y - 12);
            ctx.lineTo(o.x + 11, o.y - 7);
            ctx.lineTo(o.x + 9, o.y + 5);
            ctx.lineTo(o.x, o.y + 13);
            ctx.lineTo(o.x - 9, o.y + 5);
            ctx.lineTo(o.x - 11, o.y - 7);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            ctx.shadowBlur = 0;
            ctx.fillStyle = '#bae6fd';
            ctx.font = 'bold 9.5px Orbitron, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('DRAGON SHIELD', o.x, o.y - 28);
            ctx.restore();
        }

        // 3. Decorative flame trail particles
        for (const p of this.particles) {
            const a = Math.max(0, p.life / p.maxLife);
            ctx.save();
            ctx.globalAlpha = a * 0.8;
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.r * a, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }

        // 4. Fire-breathing projectiles
        for (const f of this.fireballs) {
            ctx.save();
            if (!perfMode && !window.__ssLowPerf) {
                ctx.shadowColor = '#f97316';
                ctx.shadowBlur = 12;
            }
            const g = ctx.createRadialGradient(f.x, f.y, 2, f.x, f.y, f.r * 1.15);
            g.addColorStop(0, '#fef9c3');
            g.addColorStop(0.5, '#fb923c');
            g.addColorStop(0.9, '#dc2626');
            g.addColorStop(1, 'rgba(220, 38, 38, 0)');
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(f.x, f.y, f.r * 1.15, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }

        // 5. Jumpable Ground Fire Waves
        for (const w of this.groundWaves) {
            ctx.save();
            if (!perfMode && !window.__ssLowPerf) {
                ctx.shadowColor = '#f97316';
                ctx.shadowBlur = 14;
            }
            ctx.fillStyle = '#ef4444';
            ctx.beginPath();
            ctx.moveTo(w.x - 28, CONFIG.GROUND_Y);
            ctx.quadraticCurveTo(w.x - 10, CONFIG.GROUND_Y - 46, w.x, CONFIG.GROUND_Y - 38);
            ctx.quadraticCurveTo(w.x + 12, CONFIG.GROUND_Y - 48, w.x + 28, CONFIG.GROUND_Y);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = '#fef08a';
            ctx.beginPath();
            ctx.moveTo(w.x - 14, CONFIG.GROUND_Y);
            ctx.quadraticCurveTo(w.x, CONFIG.GROUND_Y - 26, w.x + 14, CONFIG.GROUND_Y);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
        }

        // 6. Actual Dragon Sprite Artwork
        for (const d of this.dragons) {
            if (d.age < d.delay) continue;
            const img = d.dir === 'ABOVE' ? this.sprites.front : this.sprites.side;
            ctx.save();
            ctx.translate(d.x, d.y);
            if (d.dir === 'RIGHT') ctx.scale(-1, 1);
            ctx.scale(d.biteScale, d.biteScale);
            if (!perfMode && !window.__ssLowPerf) {
                ctx.shadowColor = '#f43f5e';
                ctx.shadowBlur = 14;
            }
            if (img && img.complete && img.naturalWidth > 0) {
                ctx.drawImage(img, -d.w / 2, -d.h / 2, d.w, d.h);
            } else {
                ctx.fillStyle = '#9f1239';
                ctx.beginPath();
                ctx.ellipse(0, 0, d.w * 0.34, d.h * 0.3, 0, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.restore();
        }

        // 7. Impact flash
        if (this.impactFlash > 0.01) {
            ctx.save();
            ctx.fillStyle = `rgba(255, 80, 60, ${this.impactFlash * 0.3})`;
            ctx.fillRect(0, 0, W, H);
            ctx.restore();
        }

        // 8. Dragon Shield Active Duration Pill
        if (this.isDragonShieldActive) {
            const pw = 232;
            const ph = 28;
            const px = (W - pw) / 2;
            const py = 16;
            const ratio = Math.min(1, this.dragonShieldTimer / DRAGON_SHIELD_DURATION);
            ctx.save();
            ctx.fillStyle = 'rgba(8, 22, 42, 0.88)';
            ctx.strokeStyle = '#38bdf8';
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.roundRect(px, py, pw, ph, 999);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = 'rgba(56, 189, 248, 0.32)';
            ctx.beginPath();
            ctx.roundRect(px + 2, py + 2, (pw - 4) * ratio, ph - 4, 999);
            ctx.fill();

            ctx.fillStyle = '#e0f2fe';
            ctx.font = 'bold 11px Orbitron, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(`🛡 DRAGON SHIELD  ${this.dragonShieldTimer.toFixed(1)}s`, W / 2, py + ph / 2);
            ctx.restore();
        }

        // 9. Incoming Dragon Warning Banner
        if (this.warningBanner) {
            const b = this.warningBanner;
            const pulse = 0.8 + 0.2 * Math.sin(this.elapsed * 16);
            ctx.save();
            ctx.globalAlpha = Math.min(1, b.timer / 0.4) * pulse;
            const bw = Math.min(540, W - 48);
            const bh = 66;
            const bx = (W - bw) / 2;
            const by = 86;
            ctx.fillStyle = 'rgba(28, 6, 12, 0.88)';
            ctx.strokeStyle = '#f43f5e';
            ctx.lineWidth = 2.4;
            ctx.beginPath();
            ctx.roundRect(bx, by, bw, bh, 12);
            ctx.fill();
            ctx.stroke();

            ctx.textAlign = 'center';
            ctx.fillStyle = '#fecdd3';
            ctx.font = '900 18px Orbitron, sans-serif';
            ctx.fillText(b.text, W / 2, by + 28);

            ctx.fillStyle = '#fb923c';
            ctx.font = 'bold 11.5px Orbitron, sans-serif';
            ctx.fillText(b.dirText, W / 2, by + 50);
            ctx.restore();
        }

        for (const ft of this.floatingTexts) {
            ft.draw(ctx);
        }
    }
}
