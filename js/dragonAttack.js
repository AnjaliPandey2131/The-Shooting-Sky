/* -------------------------------------------------------------
   SHOOTING SKY — CHALLENGE MODE: DRAGON ATTACK SYSTEM
   Exclusive to Challenge Mode ('challenge').
   Uses the player's actual dragon artwork extracted from:
     assets/images/Neon Dragon Attack System Board.png
   Sprites loaded once and reused:
     - assets/images/dragon_side.png  (LEFT, and horizontally flipped for RIGHT)
     - assets/images/dragon_front.png (ABOVE overhead attack)
   5-Stage Progression:
     Stage 1 (0-30s):   1 side wave (3-4 dragons, random LEFT/RIGHT, ~5s)
     Stage 2 (30-60s):  1 side wave (3-4 dragons, random LEFT/RIGHT, ~5s, faster)
     Stage 3 (60-90s):  1 overhead wave (4-5 dragons from ABOVE, ~5s)
     Stage 4 (90-120s): Multi-directional staggered waves (LEFT + RIGHT + ABOVE)
     Stage 5 (120s+):   Extreme escalating combos across all directions
   ------------------------------------------------------------- */

import { CONFIG } from './config.js';
import { FloatingText } from './coins.js';

export const CHALLENGE_STAGES = [
    { level: 1, name: 'FIRST DRAGON ATTACK',   minSec: 0,   hazardSpeedMult: 1.00, spawnRateMult: 1.00 },
    { level: 2, name: 'SECOND DRAGON ATTACK',  minSec: 30,  hazardSpeedMult: 1.10, spawnRateMult: 1.12 },
    { level: 3, name: 'OVERHEAD DRAGON WAVE',  minSec: 60,  hazardSpeedMult: 1.18, spawnRateMult: 1.24 },
    { level: 4, name: 'MULTI-DIRECTIONAL',     minSec: 90,  hazardSpeedMult: 1.26, spawnRateMult: 1.36 },
    { level: 5, name: 'EXTREME DRAGON ASSAULT', minSec: 120, hazardSpeedMult: 1.36, spawnRateMult: 1.50 }
];

const DRAGON_SIDE_SRC  = 'assets/images/dragon_side.png';
const DRAGON_FRONT_SRC = 'assets/images/dragon_front.png';

// Shared singleton images — loaded once, reused across all runs
const _spriteCache = {
    side: null,
    front: null,
    initialized: false
};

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
        this.particles = [];
        this.floatingTexts = [];

        this.stageIndex = 0;
        this.elapsed = 0;
        this.stageJustChanged = false;

        // Red danger environment state (smoothly fades 0 -> 1 -> 0)
        this.dangerAlpha = 0;
        this.dangerTarget = 0;
        this.warningBanner = null; // { text, dirText, timer, duration }
        this.impactFlash = 0;

        this.activeEvent = null; // { dir, phase, timer, warnDuration, eventDuration, spawned }
        this.nextExtremeAt = 128;
        this.extremeWaveCount = 0;

        const pickSide = () => (Math.random() < 0.5 ? 'LEFT' : 'RIGHT');

        // Proper single-fire scheduler across stages 1-4 (5s active waves)
        this.schedule = [
            // Stage 1 (0-30s): 1 event, 3-4 dragons from random LEFT or RIGHT
            { time: 10.0, type: pickSide(), count: 3 + (Math.random() < 0.5 ? 1 : 0), stage: 1, triggered: false },
            // Stage 2 (30-60s): 1 event, 3-4 dragons from random LEFT or RIGHT
            { time: 41.0, type: pickSide(), count: 3 + (Math.random() < 0.5 ? 1 : 0), stage: 2, triggered: false },
            // Stage 3 (60-90s): 1 overhead event, 4-5 dragons from ABOVE
            { time: 71.0, type: 'ABOVE',    count: 4 + (Math.random() < 0.5 ? 1 : 0), stage: 3, triggered: false },
            // Stage 4 (90-120s): multi-directional coordinated waves (staggered)
            { time: 96.0,  type: 'DUAL',    count: 4, stage: 4, triggered: false },
            { time: 109.0, type: 'ABOVE',   count: 4, stage: 4, triggered: false }
        ];
    }

    get currentStage() {
        return CHALLENGE_STAGES[this.stageIndex] || CHALLENGE_STAGES[0];
    }

    getProgressiveMultipliers() {
        const base = this.currentStage;
        if (this.elapsed <= 120) {
            return {
                hazardSpeedMult: base.hazardSpeedMult,
                spawnRateMult: base.spawnRateMult
            };
        }
        const extraSteps = Math.floor((this.elapsed - 120) / 30);
        return {
            hazardSpeedMult: Math.min(1.55, base.hazardSpeedMult + extraSteps * 0.05),
            spawnRateMult: Math.min(1.75, base.spawnRateMult + extraSteps * 0.06)
        };
    }

    update(dt, playerHitbox, sound) {
        this.elapsed += dt;
        this.stageJustChanged = false;
        if (this.impactFlash > 0) this.impactFlash = Math.max(0, this.impactFlash - dt * 3.5);

        // Update floating text notices
        for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
            this.floatingTexts[i].update(dt);
            if (!this.floatingTexts[i].alive) this.floatingTexts.splice(i, 1);
        }

        // Update stage progression (never resets timer or difficulty)
        const nextIdx = Math.min(CHALLENGE_STAGES.length - 1, Math.floor(this.elapsed / 30));
        if (nextIdx > this.stageIndex) {
            this.stageIndex = nextIdx;
            this.stageJustChanged = true;
            const st = this.currentStage;
            this.floatingTexts.push(new FloatingText(
                CONFIG.CANVAS_WIDTH / 2,
                110,
                `STAGE ${st.level}: ${st.name}`,
                '#fb7185'
            ));
        }

        // Trigger scheduled attack events (each fires at most once)
        if (!this.activeEvent) {
            const slot = this.schedule.find(s => !s.triggered && this.elapsed >= s.time);
            if (slot) {
                slot.triggered = true;
                this._beginEvent(slot.type, slot.count, slot.stage, sound);
            } else if (this.elapsed >= 120 && this.elapsed >= this.nextExtremeAt) {
                // Stage 5 (120s+): escalating combos across LEFT, RIGHT, ABOVE, DUAL
                const pool = ['LEFT', 'RIGHT', 'ABOVE', 'DUAL'];
                const pick = pool[Math.floor(Math.random() * pool.length)];
                const count = Math.min(6, 4 + Math.floor(this.extremeWaveCount / 2));
                this._beginEvent(pick, count, 5, sound);
                this.extremeWaveCount++;
                const gap = Math.max(7.2, 10.5 - this.extremeWaveCount * 0.45);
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
                    this._spawnDragons(ev.type, ev.count, ev.stage, sound);
                }
            } else if (ev.phase === 'ATTACK') {
                this.dangerTarget = 0.72;
                if (ev.timer >= ev.eventDuration && this.dragons.length === 0 && this.fireballs.length === 0) {
                    this.activeEvent = null;
                    this.warningBanner = null;
                    this.dangerTarget = 0;
                } else if (ev.timer >= ev.eventDuration) {
                    // Stop keeping danger high once the 5s window completes; dragons exit smoothly
                    this.dangerTarget = 0.25;
                    this.warningBanner = null;
                }
            }
        } else {
            this.dangerTarget = 0;
        }

        // Smooth transition into / out of red danger atmosphere
        const fadeSpeed = this.dangerTarget > this.dangerAlpha ? 1.8 : 1.1;
        this.dangerAlpha += (this.dangerTarget - this.dangerAlpha) * Math.min(1, dt * fadeSpeed * 2.5);
        if (this.dangerTarget === 0 && this.dangerAlpha < 0.01) this.dangerAlpha = 0;

        if (this.warningBanner) {
            this.warningBanner.timer -= dt;
            if (this.warningBanner.timer <= 0) this.warningBanner = null;
        }

        // Update dragons & check tight bite collision
        let hitPlayer = false;
        let hitCause = '';

        for (let i = this.dragons.length - 1; i >= 0; i--) {
            const d = this.dragons[i];
            d.age += dt;
            if (d.age < d.delay) continue;

            const activeAge = d.age - d.delay;
            // Smooth enter/cruise/exit motion across playable area
            d.x += d.vx * dt;
            d.y += d.vy * dt;

            // Gentle bobbing + forward bite lunge pulse
            const biteWave = Math.sin(activeAge * 6.5 + d.phaseOffset);
            d.biteScale = 1 + Math.max(0, biteWave) * 0.09;
            if (d.dir === 'LEFT' || d.dir === 'RIGHT') {
                d.y += Math.sin(activeAge * 2.8 + d.phaseOffset) * 28 * dt;
            } else {
                d.x += Math.sin(activeAge * 2.6 + d.phaseOffset) * 26 * dt;
            }

            // Fire-breathing attack: emit aimed flame projectile from mouth while inside viewport
            const inView = d.x > 30 && d.x < CONFIG.CANVAS_WIDTH - 30 && d.y > 25 && d.y < CONFIG.CANVAS_HEIGHT - 80;
            if (inView && d.shotsFired < d.maxShots) {
                d.fireTimer -= dt;
                if (d.fireTimer <= 0) {
                    d.fireTimer = d.fireCooldown;
                    d.shotsFired++;
                    this._spawnFireball(d, playerHitbox, sound);
                }
            }

            // Tight head/mouth hitbox (decorative trail & transparent outer pixels excluded)
            if (!d.hasHit && !hitPlayer && inView) {
                const dhb = this._getDragonHitbox(d);
                if (playerHitbox && this._overlaps(playerHitbox, dhb)) {
                    d.hasHit = true;
                    hitPlayer = true;
                    hitCause = `Bitten by a Cosmic Dragon (${d.dir})!`;
                    this.impactFlash = 1;
                }
            }

            // Cleanup once fully past opposite edge
            if (
                d.age > d.maxLife ||
                (d.dir === 'LEFT'  && d.x > CONFIG.CANVAS_WIDTH + 220) ||
                (d.dir === 'RIGHT' && d.x < -220) ||
                (d.dir === 'ABOVE' && d.y > CONFIG.CANVAS_HEIGHT + 180)
            ) {
                this.dragons.splice(i, 1);
            }
        }

        // Update fireballs & check fireball collision
        const maxParticles = window.__ssLowPerf ? 35 : 85;
        for (let i = this.fireballs.length - 1; i >= 0; i--) {
            const f = this.fireballs[i];
            f.age += dt;
            f.x += f.vx * dt;
            f.y += f.vy * dt;

            // Spawn orange/red/yellow flame trail particles (decorative only, NO hitbox)
            if (this.particles.length < maxParticles && Math.random() < 0.7) {
                const colors = ['#fef08a', '#fb923c', '#ef4444'];
                this.particles.push({
                    x: f.x + (Math.random() - 0.5) * 10,
                    y: f.y + (Math.random() - 0.5) * 10,
                    vx: -f.vx * 0.12 + (Math.random() - 0.5) * 35,
                    vy: -f.vy * 0.12 + (Math.random() - 0.5) * 35,
                    r: 3 + Math.random() * 4.5,
                    life: 0.35 + Math.random() * 0.2,
                    maxLife: 0.55,
                    color: colors[Math.floor(Math.random() * colors.length)]
                });
            }

            if (!f.hasHit && !hitPlayer && playerHitbox) {
                const fhb = { x: f.x - f.r * 0.75, y: f.y - f.r * 0.75, width: f.r * 1.5, height: f.r * 1.5 };
                if (this._overlaps(playerHitbox, fhb)) {
                    f.hasHit = true;
                    hitPlayer = true;
                    hitCause = 'Scorched by Dragon Fire!';
                    this.impactFlash = 1;
                }
            }

            if (
                f.hasHit ||
                f.age > 5.0 ||
                f.x < -60 || f.x > CONFIG.CANVAS_WIDTH + 60 ||
                f.y < -60 || f.y > CONFIG.CANVAS_HEIGHT + 60
            ) {
                this.fireballs.splice(i, 1);
            }
        }

        // Update decorative flame particles
        for (let i = this.particles.length - 1; i >= 0; i--) {
            const p = this.particles[i];
            p.life -= dt;
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            if (p.life <= 0) this.particles.splice(i, 1);
        }

        return { hitPlayer, hitCause };
    }

    _beginEvent(type, count, stage, sound) {
        const dirLabels = {
            LEFT:  'APPROACHING FROM THE LEFT ▶',
            RIGHT: '◀ APPROACHING FROM THE RIGHT',
            ABOVE: '▼ APPROACHING FROM ABOVE ▼',
            DUAL:  '◀ APPROACHING FROM BOTH SIDES ▶'
        };
        this.activeEvent = {
            type,
            count,
            stage,
            phase: 'WARN',
            timer: 0,
            warnDuration: 1.55,
            eventDuration: 5.0,
            spawned: false
        };
        this.warningBanner = {
            text: '⚠ DRAGON ATTACK INCOMING!',
            dirText: dirLabels[type] || dirLabels.LEFT,
            timer: 2.2,
            duration: 2.2
        };
        if (sound && typeof sound.playNearMiss === 'function') sound.playNearMiss();
    }

    _spawnDragons(type, count, stage, sound) {
        if (sound && typeof sound.playImpact === 'function') sound.playImpact();
        const W = CONFIG.CANVAS_WIDTH;
        const speedBoost = 1 + (stage - 1) * 0.11;

        if (type === 'LEFT' || type === 'RIGHT') {
            const lanesY = [245, 360, 470, 550];
            for (let i = 0; i < count; i++) {
                const y = lanesY[i % lanesY.length] + (Math.random() - 0.5) * 24;
                const vx = (type === 'LEFT' ? 1 : -1) * (290 + Math.random() * 55) * speedBoost;
                this.dragons.push({
                    dir: type,
                    x: type === 'LEFT' ? -145 - i * 35 : W + 145 + i * 35,
                    y: Math.max(195, Math.min(CONFIG.GROUND_Y - 52, y)),
                    vx,
                    vy: 0,
                    w: 156,
                    h: 109, // natural 279:195 ratio
                    delay: i * 0.58,
                    age: 0,
                    maxLife: 8.5,
                    phaseOffset: i * 1.1,
                    biteScale: 1,
                    fireTimer: 0.45 + Math.random() * 0.35,
                    fireCooldown: stage >= 4 ? 1.35 : 1.75,
                    shotsFired: 0,
                    maxShots: stage >= 2 ? 2 : 1,
                    hasHit: false
                });
            }
        } else if (type === 'ABOVE') {
            // Evenly spaced horizontal lanes with fair dodging gaps
            const margin = 150;
            const span = W - margin * 2;
            for (let i = 0; i < count; i++) {
                const x = margin + (count === 1 ? span / 2 : (span * i) / (count - 1));
                this.dragons.push({
                    dir: 'ABOVE',
                    x,
                    y: -140 - (i % 2) * 50,
                    vx: 0,
                    vy: (185 + Math.random() * 35) * speedBoost,
                    w: 104,
                    h: 133, // natural 147:188 ratio
                    delay: i * 0.42,
                    age: 0,
                    maxLife: 7.5,
                    phaseOffset: i * 0.9,
                    biteScale: 1,
                    fireTimer: 0.55 + Math.random() * 0.25,
                    fireCooldown: 1.85,
                    shotsFired: 0,
                    maxShots: 1,
                    hasHit: false
                });
            }
        } else if (type === 'DUAL') {
            // Coordinated staggered LEFT + RIGHT dragons with fair escape openings
            const perSide = Math.max(2, Math.floor(count / 2));
            for (let i = 0; i < perSide; i++) {
                const yL = 290 + i * 145;
                const yR = 355 + i * 145;
                this.dragons.push({
                    dir: 'LEFT',
                    x: -145,
                    y: Math.min(CONFIG.GROUND_Y - 52, yL),
                    vx: 300 * speedBoost,
                    vy: 0,
                    w: 156,
                    h: 109,
                    delay: i * 0.85,
                    age: 0,
                    maxLife: 8.0,
                    phaseOffset: i,
                    biteScale: 1,
                    fireTimer: 0.55,
                    fireCooldown: 1.65,
                    shotsFired: 0,
                    maxShots: 1,
                    hasHit: false
                });
                this.dragons.push({
                    dir: 'RIGHT',
                    x: W + 145,
                    y: Math.min(CONFIG.GROUND_Y - 52, yR),
                    vx: -300 * speedBoost,
                    vy: 0,
                    w: 156,
                    h: 109,
                    delay: i * 0.85 + 0.42, // staggered for fairness
                    age: 0,
                    maxLife: 8.0,
                    phaseOffset: i + 1.5,
                    biteScale: 1,
                    fireTimer: 0.55,
                    fireCooldown: 1.65,
                    shotsFired: 0,
                    maxShots: 1,
                    hasHit: false
                });
            }
        }
    }

    _spawnFireball(dragon, playerHitbox, sound) {
        let mx = dragon.x;
        let my = dragon.y;
        let dirX = 1;
        let dirY = 0.28;

        if (dragon.dir === 'LEFT') {
            mx = dragon.x + dragon.w * 0.36;
            my = dragon.y + dragon.h * 0.14;
            dirX = 1;
            dirY = 0.25;
        } else if (dragon.dir === 'RIGHT') {
            mx = dragon.x - dragon.w * 0.36;
            my = dragon.y + dragon.h * 0.14;
            dirX = -1;
            dirY = 0.25;
        } else {
            mx = dragon.x;
            my = dragon.y + dragon.h * 0.34;
            dirX = 0;
            dirY = 1;
        }

        // Gently bias trajectory toward player while keeping predictable dodgeable paths
        if (playerHitbox && dragon.dir !== 'ABOVE') {
            const px = playerHitbox.x + playerHitbox.width / 2;
            const py = playerHitbox.y + playerHitbox.height / 2;
            const dx = px - mx;
            const dy = py - my;
            const len = Math.hypot(dx, dy);
            if (len > 40 && Math.sign(dx) === Math.sign(dirX)) {
                dirX = dx / len;
                dirY = Math.max(-0.25, Math.min(0.65, dy / len));
            }
        }
        const nLen = Math.hypot(dirX, dirY) || 1;
        const speed = 330 + this.stageIndex * 22;

        this.fireballs.push({
            x: mx,
            y: my,
            vx: (dirX / nLen) * speed,
            vy: (dirY / nLen) * speed,
            r: 13,
            age: 0,
            hasHit: false
        });
        if (sound && typeof sound.playNearMiss === 'function' && this.fireballs.length <= 3) {
            sound.playNearMiss();
        }
    }

    _getDragonHitbox(d) {
        // Tight central mouth/head box (ignores transparent sprite margins & horns)
        if (d.dir === 'ABOVE') {
            return { x: d.x - 28, y: d.y - 10, width: 56, height: 62 };
        }
        const faceOffset = d.dir === 'LEFT' ? 14 : -66;
        return { x: d.x + faceOffset, y: d.y - 24, width: 52, height: 50 };
    }

    _overlaps(a, b) {
        return (
            a.x < b.x + b.width &&
            a.x + a.width > b.x &&
            a.y < b.y + b.height &&
            a.y + a.height > b.y
        );
    }

    draw(ctx, perfMode = false) {
        const W = CONFIG.CANVAS_WIDTH;
        const H = CONFIG.CANVAS_HEIGHT;

        // 1. Red Danger Environment Overlay (smoothly tinted, never hides gameplay)
        if (this.dangerAlpha > 0.01) {
            const pulse = 0.85 + 0.15 * Math.sin(this.elapsed * 9);
            const alpha = Math.min(0.32, this.dangerAlpha * 0.28 * pulse);
            ctx.save();
            ctx.fillStyle = `rgba(185, 28, 28, ${alpha})`;
            ctx.fillRect(0, 0, W, H);

            // Subtle pulsing red border vignette
            ctx.strokeStyle = `rgba(244, 63, 94, ${Math.min(0.75, this.dangerAlpha * 0.65 * pulse)})`;
            ctx.lineWidth = 8;
            ctx.strokeRect(4, 4, W - 8, H - 8);
            ctx.restore();
        }

        // 2. Decorative flame trail particles
        for (const p of this.particles) {
            const a = Math.max(0, p.life / p.maxLife);
            ctx.save();
            ctx.globalAlpha = a * 0.85;
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.r * a, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }

        // 3. Fire-breathing projectiles
        for (const f of this.fireballs) {
            ctx.save();
            if (!perfMode && !window.__ssLowPerf) {
                ctx.shadowColor = '#f97316';
                ctx.shadowBlur = 14;
            }
            const g = ctx.createRadialGradient(f.x, f.y, 2, f.x, f.y, f.r * 1.35);
            g.addColorStop(0, '#fef9c3');
            g.addColorStop(0.45, '#fb923c');
            g.addColorStop(0.85, '#dc2626');
            g.addColorStop(1, 'rgba(220, 38, 38, 0)');
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(f.x, f.y, f.r * 1.35, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }

        // 4. Actual Dragon Sprite Artwork
        for (const d of this.dragons) {
            if (d.age < d.delay) continue;
            const img = d.dir === 'ABOVE' ? this.sprites.front : this.sprites.side;
            ctx.save();
            ctx.translate(d.x, d.y);
            if (d.dir === 'RIGHT') ctx.scale(-1, 1);
            ctx.scale(d.biteScale, d.biteScale);

            if (!perfMode && !window.__ssLowPerf) {
                ctx.shadowColor = '#f43f5e';
                ctx.shadowBlur = 16;
            }

            if (img && img.complete && img.naturalWidth > 0) {
                ctx.drawImage(img, -d.w / 2, -d.h / 2, d.w, d.h);
            } else {
                // Lightweight fallback while sprite loads on slow network
                ctx.fillStyle = '#9f1239';
                ctx.beginPath();
                ctx.ellipse(0, 0, d.w * 0.35, d.h * 0.32, 0, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.restore();
        }

        // 5. Impact flash on bite / fire hit
        if (this.impactFlash > 0.01) {
            ctx.save();
            ctx.fillStyle = `rgba(255, 80, 60, ${this.impactFlash * 0.35})`;
            ctx.fillRect(0, 0, W, H);
            ctx.restore();
        }

        // 6. Incoming Dragon Warning Banner
        if (this.warningBanner) {
            const b = this.warningBanner;
            const pulse = 0.78 + 0.22 * Math.sin(this.elapsed * 16);
            ctx.save();
            ctx.globalAlpha = Math.min(1, b.timer / 0.4) * pulse;
            const bw = Math.min(520, W - 48);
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
            ctx.font = 'bold 12px Orbitron, sans-serif';
            ctx.fillText(b.dirText, W / 2, by + 50);
            ctx.restore();
        }

        // 7. Floating stage announcements
        for (const ft of this.floatingTexts) {
            ft.draw(ctx);
        }
    }
}
