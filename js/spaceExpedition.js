/* -------------------------------------------------------------
   SHOOTING SKY — TIME ATTACK: SPACE EXPEDITION ENGINE
   Modular gameplay controller for 120s Survival Expedition (Moderate)
   and 60s Extreme Expedition (Hard). Reuses GameEngine's RAF loop,
   input flags, audio synth, and Firestore save pipeline.
   ------------------------------------------------------------- */

import { CONFIG } from './config.js';
import { FloatingText } from './coins.js';
import { WormholeManager } from './wormholes.js';

export const EXPEDITION_STAGES_120 = [
    { level: 1, name: 'STAGE 1 — 1.25x', minSec: 0,  speedMult: 1.25, eventInterval: 7.5, combinedChance: 0.18, flareWarning: 1.32 },
    { level: 2, name: 'STAGE 2 — 1.50x', minSec: 30, speedMult: 1.50, eventInterval: 6.2, combinedChance: 0.32, flareWarning: 1.18 },
    { level: 3, name: 'STAGE 3 — 1.75x', minSec: 60, speedMult: 1.75, eventInterval: 5.0, combinedChance: 0.48, flareWarning: 1.04 },
    { level: 4, name: 'STAGE 4 — 2.00x', minSec: 90, speedMult: 2.00, eventInterval: 4.0, combinedChance: 0.65, flareWarning: 0.90 }
];

/**
 * Single source of truth for 120-second Time Attack speed multiplier.
 * Always computed directly from active elapsed gameplay time so it never
 * accumulates, double-applies, or resets during wormhole transitions.
 */
export function getExpedition120SpeedMult(elapsedSec = 0) {
    if (elapsedSec >= 90) return 2.00;
    if (elapsedSec >= 60) return 1.75;
    if (elapsedSec >= 30) return 1.50;
    return 1.25;
}

export const EXPEDITION_CONFIGS = {
    time_attack_120: {
        id: 'time_attack_120',
        title: 'SURVIVAL EXPEDITION',
        subtitle: '120 SECONDS · MODERATE MODE',
        duration: 120,
        destination: 'MARS ORBIT',
        rocketType: 'explorer',
        rocketName: 'Explorer MK-I',
        accent: '#38bdf8',
        secondary: '#0ea5e9',
        energyDrainPerSec: 1.55,
        coinEnergyRestore: 8,
        moveSpeed: 310,
        baseScrollSpeed: 155,
        eventInterval: 8.0,
        combinedChance: 0.25,
        asteroidCount: [5, 7],
        asteroidSpeed: [155, 225],
        windForce: 125,
        flareWarningTime: 1.35,
        coinSpawnInterval: 1.45,
        scoreMult: 1.25,
        rewardCoinsBonus: 15,
        xpBonus: 120
    },
    time_attack_60: {
        id: 'time_attack_60',
        title: 'EXTREME EXPEDITION',
        subtitle: '60 SECONDS · HARD MODE',
        duration: 60,
        destination: 'KEPLER CORE',
        rocketType: 'interceptor',
        rocketName: 'Interceptor X-9',
        accent: '#f43f5e',
        secondary: '#fb923c',
        energyDrainPerSec: 2.55,
        coinEnergyRestore: 10,
        moveSpeed: 395,
        baseScrollSpeed: 235,
        eventInterval: 4.8,
        combinedChance: 0.65,
        asteroidCount: [8, 12],
        asteroidSpeed: [215, 315],
        windForce: 195,
        flareWarningTime: 0.95,
        coinSpawnInterval: 1.15,
        scoreMult: 1.75,
        rewardCoinsBonus: 40,
        xpBonus: 260
    }
};

export function isExpeditionMode(modeId) {
    return modeId === 'time_attack_60' || modeId === 'time_attack_120';
}

export class SpaceExpeditionMode {
    constructor() {
        this.reset('time_attack_120');
    }

    reset(modeId = 'time_attack_120') {
        this.cfg = EXPEDITION_CONFIGS[modeId] || EXPEDITION_CONFIGS.time_attack_120;
        this.phase = 'LAUNCH'; // 'LAUNCH' | 'FLIGHT' | 'VICTORY' | 'ENDED'
        this.launchTimer = 0;
        this.launchDuration = 2.7;
        this.victoryTimer = 0;
        this.victoryDuration = 2.0;

        this.elapsed = 0;
        this.remaining = this.cfg.duration;
        this.progress = 0; // 0..100
        this.stageIndex = 0;
        this.currentStageName = this.cfg.id === 'time_attack_120' ? EXPEDITION_STAGES_120[0].name : this.cfg.destination;
        this.stageBannerTimer = 0;

        // Rocket physics (4-way space navigation)
        this.rocket = {
            x: CONFIG.CANVAS_WIDTH / 2,
            y: CONFIG.CANVAS_HEIGHT - 115,
            vx: 0,
            vy: 0,
            width: 34,
            height: 46,
            tilt: 0
        };

        this.energy = 100;
        this.coinsCollected = 0;
        this.bonusXp = 0;
        this.bonusGems = 0;
        this.score = 0;
        this.nearMisses = 0;
        this.shieldTimer = 0;
        this.lastCountdownBeep = 4;
        if (!this.wormholes) this.wormholes = new WormholeManager();
        this.wormholes.reset(this.cfg.id);

        // Environment & Entities
        this.stars = Array.from({ length: 95 }, (_, i) => ({
            x: Math.random() * CONFIG.CANVAS_WIDTH,
            y: Math.random() * CONFIG.CANVAS_HEIGHT,
            size: i < 60 ? 1.1 : i < 85 ? 2.0 : 2.9,
            speed: i < 60 ? 0.35 : i < 85 ? 0.75 : 1.35,
            alpha: 0.35 + Math.random() * 0.65
        }));

        this.asteroids = [];
        this.flares = [];
        this.coins = [];
        this.thrusterParticles = [];
        this.floatingTexts = [];

        // Environmental event scheduler
        this.eventCooldown = 2.2;
        this.activeWind = { active: false, dir: 1, timer: 0, force: 0 };
        this.activeNebula = { active: false, timer: 0, alpha: 0, clouds: [] };
        this.activeEventLabel = 'CLEAR SPACE';
        this.coinSpawnTimer = 0.9;
        this.hitFlash = 0;
    }

    update(dt, keys, sound, particles, callbacks = {}) {
        if (this.phase === 'ENDED') return;

        // Update floating texts & thruster particles
        this._updateParticlesAndText(dt);
        if (this.hitFlash > 0) this.hitFlash = Math.max(0, this.hitFlash - dt);

        // ── 1. Introductory Rocket Launch Sequence ────────────────────────────
        if (this.phase === 'LAUNCH') {
            this.launchTimer += dt;
            const t = this.launchTimer;
            const countdownNum = Math.ceil(Math.max(0, 1.5 - t) / 0.5);
            if (t < 1.5 && countdownNum < this.lastCountdownBeep && countdownNum >= 1) {
                this.lastCountdownBeep = countdownNum;
                sound.playCoin(0);
            }

            // Ignition & lift-off from Earth launchpad
            if (t >= 1.35) {
                const liftProgress = Math.min(1, (t - 1.35) / (this.launchDuration - 1.35));
                const eased = liftProgress * liftProgress * (3 - 2 * liftProgress);
                this.rocket.y = (CONFIG.CANVAS_HEIGHT - 105) - eased * 130;
                this._spawnThrusterFlame(3);
                if (Math.random() < 0.45) {
                    particles.createTrail(
                        this.rocket.x + (Math.random() - 0.5) * 18,
                        this.rocket.y + 32,
                        this.cfg.secondary,
                        4.5
                    );
                }
            } else {
                // Pre-launch rumble smoke
                if (Math.random() < 0.35) {
                    particles.createTrail(
                        this.rocket.x + (Math.random() - 0.5) * 26,
                        CONFIG.CANVAS_HEIGHT - 70,
                        '#94a3b8',
                        5
                    );
                }
            }

            // Scroll stars gently once airborne
            if (t >= 1.5) {
                this._updateStars(dt, 0.4 + (t - 1.5));
            }

            if (this.launchTimer >= this.launchDuration) {
                this.phase = 'FLIGHT';
                this.rocket.y = CONFIG.CANVAS_HEIGHT - 130;
                sound.playLevelUp();
                this.floatingTexts.push(new FloatingText(CONFIG.CANVAS_WIDTH / 2, 160, `HEADING TO ${this.cfg.destination}!`, this.cfg.accent));
                if (callbacks.onLaunchComplete) callbacks.onLaunchComplete();
            }
            return;
        }

        // ── 1b. Victory Celebration Glide (NO explosion!) ─────────────────────
        if (this.phase === 'VICTORY') {
            this.victoryTimer += dt;
            this._updateStars(dt, 1.3);
            this._spawnThrusterFlame(2);
            this.rocket.y = Math.max(85, this.rocket.y - 125 * dt);
            this.rocket.tilt *= 0.9;
            if (this.victoryTimer >= this.victoryDuration) {
                this.phase = 'ENDED';
                if (callbacks.onEnd) callbacks.onEnd(true, `Arrived safely at ${this.cfg.destination}!`);
            }
            return;
        }

        // ── 2. Active Space Expedition Flight ─────────────────────────────────
        // Update Wormholes first; pause countdown & hazard updates during cinematic transition
        const whPull = this.wormholes.update(dt, this.rocket, sound, (def, mgr) => {
            this._applyWormholeOutcome(def, mgr, sound, particles);
        }, this.elapsed);
        if (this.wormholes.isTransitioning()) {
            return;
        }

        this.elapsed += dt;
        this.remaining = Math.max(0, this.cfg.duration - this.elapsed);
        this.progress = Math.min(100, (this.elapsed / this.cfg.duration) * 100);
        if (this.stageBannerTimer > 0) this.stageBannerTimer = Math.max(0, this.stageBannerTimer - dt);

        // 120-Second 4-Stage Progressive Speed (exact 30s boundaries, active gameplay time only)
        if (this.cfg.id === 'time_attack_120') {
            const nextIdx = Math.min(EXPEDITION_STAGES_120.length - 1, Math.floor(this.elapsed / 30));

            if (nextIdx !== this.stageIndex) {
                this.stageIndex = nextIdx;
                const st = EXPEDITION_STAGES_120[nextIdx];
                this.currentStageName = st.name;
                this.stageBannerTimer = 2.6;
                sound.playLevelUp();
                this.floatingTexts.push(new FloatingText(CONFIG.CANVAS_WIDTH / 2, 96, `SPEED UP: ${st.speedMult.toFixed(2)}x!`, '#38bdf8'));
            }
        }

        if (this.shieldTimer > 0) this.shieldTimer = Math.max(0, this.shieldTimer - dt);

        // Energy drain
        this.energy = Math.max(0, this.energy - this.cfg.energyDrainPerSec * dt);
        if (this.energy <= 0) {
            this.phase = 'ENDED';
            if (callbacks.onEnd) callbacks.onEnd(false, 'Out of Spacecraft Energy!');
            return;
        }

        // Destination reached! Start Victory Glide instead of automatic burst
        if (this.remaining <= 0) {
            this.phase = 'VICTORY';
            this.victoryTimer = 0;
            this.asteroids = [];
            this.flares = [];
            this.activeWind.active = false;
            this.activeNebula.active = false;
            this.score += 1200 * this.cfg.scoreMult;
            sound.playShieldEarned();
            return;
        }

        // Score accumulation
        this.score += dt * 120 * this.cfg.scoreMult;

        // Single source of truth for world/obstacle speed multiplier
        const stageCfg = this.cfg.id === 'time_attack_120' ? EXPEDITION_STAGES_120[this.stageIndex] : null;
        const speedMult = this.cfg.id === 'time_attack_120'
            ? getExpedition120SpeedMult(this.elapsed)
            : (1 + (this.progress / 100) * 0.35);
        this.currentSpeedMult = speedMult;
        this._updateStars(dt, speedMult);
        this._spawnThrusterFlame(this.cfg.rocketType === 'interceptor' ? 2 : 1);

        // 4-way Spacecraft Movement + Solar Wind force (keep controls responsive, never over-boosted)
        const spd = this.cfg.moveSpeed;
        let ax = 0;
        let ay = 0;
        if (keys.left) ax -= 1;
        if (keys.right) ax += 1;
        if (keys.jump) ay -= 1;
        if (keys.down) ay += 1;
        if (ax !== 0 && ay !== 0) {
            const inv = 1 / Math.SQRT2;
            ax *= inv;
            ay *= inv;
        }

        const targetVx = ax * spd + (this.activeWind.active ? this.activeWind.dir * this.activeWind.force : 0) + (whPull.pullVx || 0);
        const targetVy = ay * (spd * 0.88) + (whPull.pullVy || 0);

        const accel = this.cfg.rocketType === 'interceptor' ? 11 : 8.5;
        this.rocket.vx += (targetVx - this.rocket.vx) * Math.min(1, dt * accel);
        this.rocket.vy += (targetVy - this.rocket.vy) * Math.min(1, dt * accel);

        this.rocket.x = Math.max(28, Math.min(CONFIG.CANVAS_WIDTH - 28, this.rocket.x + this.rocket.vx * dt));
        this.rocket.y = Math.max(70, Math.min(CONFIG.CANVAS_HEIGHT - 45, this.rocket.y + this.rocket.vy * dt));
        this.rocket.tilt += ((ax * 0.28) - this.rocket.tilt) * Math.min(1, dt * 10);

        // Environmental Hazard Event Scheduler
        this._updateEvents(dt, sound);

        // Coins / Energy Cells (store baseVy so speedMult scales cleanly every frame)
        this.coinSpawnTimer -= dt;
        if (this.coinSpawnTimer <= 0) {
            this.coinSpawnTimer = this.cfg.coinSpawnInterval * (0.75 + Math.random() * 0.5);
            const baseVy = this.cfg.baseScrollSpeed * (0.85 + Math.random() * 0.3);
            this.coins.push({
                x: 50 + Math.random() * (CONFIG.CANVAS_WIDTH - 100),
                y: -20,
                baseVy,
                vy: baseVy * speedMult,
                radius: 12,
                age: 0
            });
        }

        const rHB = this.getRocketHitbox();

        for (let i = this.coins.length - 1; i >= 0; i--) {
            const c = this.coins[i];
            c.age += dt;
            const cBaseVy = c.baseVy !== undefined ? c.baseVy : c.vy;
            c.vy = cBaseVy * speedMult;
            c.y += c.vy * dt;
            if (c.y > CONFIG.CANVAS_HEIGHT + 30) {
                this.coins.splice(i, 1);
                continue;
            }
            if (this._rectsOverlap(rHB, { x: c.x - c.radius, y: c.y - c.radius, width: c.radius * 2, height: c.radius * 2 })) {
                this.coinsCollected++;
                this.energy = Math.min(100, this.energy + this.cfg.coinEnergyRestore);
                this.score += 100 * this.cfg.scoreMult;
                sound.playCoin(this.coinsCollected % 6);
                particles.createExplosion(c.x, c.y, '#facc15', 8, 0.8);
                this.floatingTexts.push(new FloatingText(c.x, c.y - 10, `+${this.cfg.coinEnergyRestore}% ⚡`, '#facc15'));
                this.coins.splice(i, 1);
            }
        }

        // Update Asteroids & Check Collisions (apply speedMult to unmultiplied baseVx/baseVy)
        for (let i = this.asteroids.length - 1; i >= 0; i--) {
            const a = this.asteroids[i];
            const baseVx = a.baseVx !== undefined ? a.baseVx : a.vx;
            const baseVy = a.baseVy !== undefined ? a.baseVy : a.vy;
            a.vx = baseVx * speedMult;
            a.vy = baseVy * speedMult;
            a.x += a.vx * dt;
            a.y += a.vy * dt;
            a.rot += a.vRot * dt;

            if (a.y > CONFIG.CANVAS_HEIGHT + 60 || a.x < -70 || a.x > CONFIG.CANVAS_WIDTH + 70) {
                this.asteroids.splice(i, 1);
                continue;
            }

            const aHB = { x: a.x - a.r * 0.78, y: a.y - a.r * 0.78, width: a.r * 1.56, height: a.r * 1.56 };
            if (this._rectsOverlap(rHB, aHB)) {
                if (this.shieldTimer > 0) {
                    particles.createExplosion(a.x, a.y, this.cfg.accent, 14, 1.1);
                    this.asteroids.splice(i, 1);
                    continue;
                }
                this.phase = 'ENDED';
                if (callbacks.onEnd) callbacks.onEnd(false, 'Hull breached by an Asteroid Belt!');
                return;
            } else if (!a._nearMissed) {
                const dist = Math.hypot(this.rocket.x - a.x, this.rocket.y - a.y);
                if (dist < a.r + 36) {
                    a._nearMissed = true;
                    this.nearMisses++;
                    this.score += 60 * this.cfg.scoreMult;
                    sound.playNearMiss();
                    this.floatingTexts.push(new FloatingText(this.rocket.x, this.rocket.y - 26, 'CLOSE FLYBY! +60', '#38bdf8'));
                }
            }
        }

        // Update Solar Flares & Check Collisions
        for (let i = this.flares.length - 1; i >= 0; i--) {
            const f = this.flares[i];
            f.timer -= dt;
            if (f.state === 'WARN' && f.timer <= 0) {
                f.state = 'ACTIVE';
                f.timer = 1.05;
                sound.playImpact();
            } else if (f.state === 'ACTIVE') {
                const fHB = { x: f.x - f.width / 2, y: 0, width: f.width, height: CONFIG.CANVAS_HEIGHT };
                if (this._rectsOverlap(rHB, fHB) && this.shieldTimer <= 0) {
                    this.phase = 'ENDED';
                    if (callbacks.onEnd) callbacks.onEnd(false, 'Vaporized by a Solar Flare wave!');
                    return;
                }
                if (f.timer <= 0) {
                    this.flares.splice(i, 1);
                }
            }
        }
    }

    _applyWormholeOutcome(def, mgr, sound, particles) {
        // Brief emergence invulnerability so the player never dies on exit frame
        this.shieldTimer = Math.max(this.shieldTimer, 1.35);
        this.rocket.vx = 0;
        this.rocket.vy = 0;
        particles.createExplosion(this.rocket.x, this.rocket.y, def.primary, 24, 1.3);

        if (def.id === 'BLUE') {
            this.energy = Math.min(100, this.energy + 20);
            sound.playPowerUp();
            mgr.showOutcomePopup({
                badge: 'BLUE ENERGY WORMHOLE',
                title: 'ENERGY RESTORED +20%',
                subtitle: 'Your spacecraft absorbed cyan plasma energy!',
                color: '#38bdf8',
                accent: '#e0f2fe'
            });
        } else if (def.id === 'VIOLET') {
            mgr.violetCombo++;
            const mult = 1 + Math.min(4, mgr.violetCombo - 1) * 0.25;
            const bonus = Math.round(250 * mult);
            this.score += bonus;
            sound.playShieldEarned();
            const label = mgr.violetCombo > 1 ? `COSMIC BONUS +${bonus} (x${mgr.violetCombo})` : 'COSMIC BONUS +250';
            mgr.showOutcomePopup({
                badge: 'VIOLET BONUS WORMHOLE',
                title: label,
                subtitle: 'Bonus points added to your expedition score!',
                color: '#c084fc',
                accent: '#f5d0fe'
            });
        } else if (def.id === 'GOLDEN') {
            sound.playGem();
            const pool = ['coins', 'xp', 'capsule', 'gem'];
            const pick = pool[Math.floor(Math.random() * pool.length)];
            let detail = '+25 Rare Cosmic Coins awarded!';
            if (pick === 'coins') {
                this.coinsCollected += 25;
                detail = '+25 Rare Cosmic Coins awarded!';
            } else if (pick === 'xp') {
                this.bonusXp += 150;
                detail = '+150 Bonus XP added to your profile!';
            } else if (pick === 'capsule') {
                this.energy = Math.min(100, this.energy + 35);
                detail = 'Energy Capsule restored +35% Energy!';
            } else {
                this.bonusGems += 1;
                detail = '+1 Rare Cosmic Gem collected!';
            }
            mgr.showOutcomePopup({
                badge: 'GOLDEN RARE WORMHOLE',
                title: 'RARE COSMIC REWARD!',
                subtitle: detail,
                color: '#facc15',
                accent: '#fef9c3'
            });
        } else if (def.id === 'RED') {
            // Teleport rocket to center and spawn a dangerous combined hazard wave
            this.rocket.x = CONFIG.CANVAS_WIDTH / 2;
            this.rocket.y = CONFIG.CANVAS_HEIGHT - 125;
            this.asteroids = [];
            this.flares = [];
            sound.playImpact();
            this._triggerSingleEvent('ASTEROID_BELT', sound);
            this._triggerSingleEvent(this.cfg.rocketType === 'interceptor' ? 'SOLAR_FLARE' : 'SOLAR_WIND', sound);
            this.activeEventLabel = '⚠ WORMHOLE DANGER ZONE';
            mgr.showOutcomePopup({
                badge: 'RED UNSTABLE WORMHOLE',
                title: 'TELEPORTED TO DANGER ZONE!',
                subtitle: 'Unstable vortex pulled you into hazards — SURVIVE!',
                color: '#f43f5e',
                accent: '#fecdd3'
            });
        }
    }

    _updateEvents(dt, sound) {
        // Active Solar Wind
        if (this.activeWind.active) {
            this.activeWind.timer -= dt;
            if (this.activeWind.timer <= 0) {
                this.activeWind.active = false;
            }
        }

        // Active Nebula Storm
        if (this.activeNebula.active) {
            this.activeNebula.timer -= dt;
            this.activeNebula.alpha = Math.min(0.62, this.activeNebula.alpha + dt * 0.7);
            for (const cl of this.activeNebula.clouds) {
                cl.y += 55 * (this.currentSpeedMult || 1) * dt;
                if (cl.y > CONFIG.CANVAS_HEIGHT + cl.r) cl.y = -cl.r;
            }
            if (this.activeNebula.timer <= 0) {
                this.activeNebula.active = false;
            }
        } else if (this.activeNebula.alpha > 0) {
            this.activeNebula.alpha = Math.max(0, this.activeNebula.alpha - dt * 0.8);
        }

        // Schedule new Environmental Events
        const stageCfg = this.cfg.id === 'time_attack_120' ? EXPEDITION_STAGES_120[this.stageIndex] : null;
        const effectiveInterval = stageCfg ? stageCfg.eventInterval : this.cfg.eventInterval;
        const effectiveCombined = stageCfg ? stageCfg.combinedChance : this.cfg.combinedChance;

        this.eventCooldown -= dt;
        if (this.eventCooldown <= 0) {
            this.eventCooldown = effectiveInterval * (0.85 + Math.random() * 0.35);
            const isCombined = Math.random() < effectiveCombined;
            if (isCombined) {
                const combos = [
                    ['SOLAR_WIND', 'ASTEROID_BELT'],
                    ['SOLAR_FLARE', 'NEBULA_STORM'],
                    ['SOLAR_WIND', 'SOLAR_FLARE']
                ];
                const pair = combos[Math.floor(Math.random() * combos.length)];
                this._triggerSingleEvent(pair[0], sound);
                this._triggerSingleEvent(pair[1], sound);
                this.activeEventLabel = '⚠ COMBINED HAZARDS';
            } else {
                const pool = ['SOLAR_WIND', 'SOLAR_FLARE', 'NEBULA_STORM', 'ASTEROID_BELT'];
                const pick = pool[Math.floor(Math.random() * pool.length)];
                this._triggerSingleEvent(pick, sound);
            }
        } else if (!this.activeWind.active && !this.activeNebula.active && this.flares.length === 0 && this.asteroids.length === 0) {
            this.activeEventLabel = 'CRUISING';
        }
    }

    _triggerSingleEvent(type, sound) {
        if (type === 'SOLAR_WIND') {
            this.activeWind = {
                active: true,
                dir: Math.random() < 0.5 ? -1 : 1,
                timer: 4.5,
                force: this.cfg.windForce
            };
            this.activeEventLabel = `☀ SOLAR WIND ${this.activeWind.dir > 0 ? '→' : '←'}`;
            this.floatingTexts.push(new FloatingText(CONFIG.CANVAS_WIDTH / 2, 110, this.activeEventLabel, '#fbbf24'));
        } else if (type === 'SOLAR_FLARE') {
            const stageCfg = this.cfg.id === 'time_attack_120' ? EXPEDITION_STAGES_120[this.stageIndex] : null;
            const warnTime = stageCfg ? stageCfg.flareWarning : this.cfg.flareWarningTime;
            const count = this.cfg.rocketType === 'interceptor' ? 2 : 1;
            for (let i = 0; i < count; i++) {
                this.flares.push({
                    x: 90 + Math.random() * (CONFIG.CANVAS_WIDTH - 180),
                    width: this.cfg.rocketType === 'interceptor' ? 92 : 76,
                    state: 'WARN',
                    timer: warnTime
                });
            }
            this.activeEventLabel = '🔥 SOLAR FLARE';
            sound.playNearMiss();
        } else if (type === 'NEBULA_STORM') {
            this.activeNebula.active = true;
            this.activeNebula.timer = 5.5;
            this.activeNebula.clouds = Array.from({ length: 7 }, () => ({
                x: Math.random() * CONFIG.CANVAS_WIDTH,
                y: Math.random() * CONFIG.CANVAS_HEIGHT,
                r: 95 + Math.random() * 85,
                color: Math.random() < 0.5 ? '168, 85, 247' : '236, 72, 153'
            }));
            this.activeEventLabel = '🌫 NEBULA STORM';
            this.floatingTexts.push(new FloatingText(CONFIG.CANVAS_WIDTH / 2, 110, 'NEBULA STORM — LOW VISIBILITY!', '#e879f9'));
        } else if (type === 'ASTEROID_BELT') {
            const stageCfg = this.cfg.id === 'time_attack_120' ? EXPEDITION_STAGES_120[this.stageIndex] : null;
            const [minC, maxC] = this.cfg.asteroidCount;
            const [minS, maxS] = this.cfg.asteroidSpeed;
            const count = minC + Math.floor(Math.random() * (maxC - minC + 1)) + (stageCfg && stageCfg.level >= 3 ? 2 : 0);
            // Guarantee a navigable gap lane
            const gapX = 110 + Math.random() * (CONFIG.CANVAS_WIDTH - 220);
            for (let i = 0; i < count; i++) {
                let x = 40 + Math.random() * (CONFIG.CANVAS_WIDTH - 80);
                if (Math.abs(x - gapX) < 52) {
                    x = x < gapX ? Math.max(35, gapX - 65) : Math.min(CONFIG.CANVAS_WIDTH - 35, gapX + 65);
                }
                const r = 13 + Math.random() * 14;
                // Store unmultiplied baseVx/baseVy; speedMult is applied once per frame in update()
                const baseVx = (Math.random() - 0.5) * 65;
                const baseVy = minS + Math.random() * (maxS - minS);
                this.asteroids.push({
                    x,
                    y: -30 - Math.random() * 160,
                    baseVx,
                    baseVy,
                    vx: baseVx,
                    vy: baseVy,
                    r,
                    rot: Math.random() * Math.PI * 2,
                    vRot: (Math.random() - 0.5) * 3.5
                });
            }
            this.activeEventLabel = '☄ ASTEROID BELT';
        }
    }

    _updateStars(dt, speedMult = 1) {
        const base = this.cfg.baseScrollSpeed * speedMult;
        for (const s of this.stars) {
            s.y += base * s.speed * dt;
            if (s.y > CONFIG.CANVAS_HEIGHT + 5) {
                s.y = -5;
                s.x = Math.random() * CONFIG.CANVAS_WIDTH;
            }
        }
    }

    _spawnThrusterFlame(count = 1) {
        for (let i = 0; i < count; i++) {
            this.thrusterParticles.push({
                x: this.rocket.x + (Math.random() - 0.5) * 10,
                y: this.rocket.y + 24,
                vx: (Math.random() - 0.5) * 28,
                vy: 140 + Math.random() * 110,
                r: 2.5 + Math.random() * 3.5,
                alpha: 0.9,
                color: this.cfg.rocketType === 'interceptor' ? (Math.random() < 0.5 ? '#f43f5e' : '#fb923c') : '#38bdf8'
            });
        }
    }

    _updateParticlesAndText(dt) {
        for (let i = this.thrusterParticles.length - 1; i >= 0; i--) {
            const p = this.thrusterParticles[i];
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.alpha -= dt * 2.6;
            if (p.alpha <= 0) this.thrusterParticles.splice(i, 1);
        }
        for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
            this.floatingTexts[i].update(dt);
            if (!this.floatingTexts[i].alive) this.floatingTexts.splice(i, 1);
        }
    }

    getRocketHitbox() {
        return {
            x: this.rocket.x - 11,
            y: this.rocket.y - 17,
            width: 22,
            height: 34
        };
    }

    _rectsOverlap(a, b) {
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

        // 1. Deep Space Expedition Backdrop
        const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
        if (this.cfg.rocketType === 'interceptor') {
            bgGrad.addColorStop(0, '#14051a');
            bgGrad.addColorStop(0.55, '#1e0b2e');
            bgGrad.addColorStop(1, '#090312');
        } else {
            bgGrad.addColorStop(0, '#02091c');
            bgGrad.addColorStop(0.6, '#061936');
            bgGrad.addColorStop(1, '#020612');
        }
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, W, H);

        // 2. Parallax Starfield
        for (const s of this.stars) {
            ctx.globalAlpha = s.alpha;
            ctx.fillStyle = '#e0f2fe';
            ctx.beginPath();
            ctx.arc(s.x, s.y, s.size * 0.7, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.globalAlpha = 1;

        // 3. Destination Planet (grows closer as progress reaches 100%)
        if (this.phase === 'FLIGHT') {
            const pScale = 0.25 + (this.progress / 100) * 0.85;
            const py = -40 + (this.progress / 100) * 105;
            ctx.save();
            ctx.globalAlpha = 0.45 + (this.progress / 100) * 0.4;
            const pGrad = ctx.createRadialGradient(W * 0.5 - 14, py - 14, 6, W * 0.5, py, 64 * pScale);
            pGrad.addColorStop(0, this.cfg.accent);
            pGrad.addColorStop(1, '#0f172a');
            ctx.fillStyle = pGrad;
            ctx.beginPath();
            ctx.arc(W * 0.5, py, 64 * pScale, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }

        // 4. Earth Launchpad (during LAUNCH phase)
        if (this.phase === 'LAUNCH') {
            const liftOffset = this.launchTimer > 1.35 ? Math.min(180, (this.launchTimer - 1.35) * 130) : 0;
            const earthY = H - 55 + liftOffset;
            ctx.save();
            const earthGrad = ctx.createRadialGradient(W / 2, earthY + 260, 120, W / 2, earthY + 260, 340);
            earthGrad.addColorStop(0, '#38bdf8');
            earthGrad.addColorStop(0.75, '#0369a1');
            earthGrad.addColorStop(1, '#020617');
            ctx.fillStyle = earthGrad;
            ctx.beginPath();
            ctx.arc(W / 2, earthY + 260, 340, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }

        // 5. Solar Flares (warning + active energy beam)
        for (const f of this.flares) {
            ctx.save();
            if (f.state === 'WARN') {
                ctx.fillStyle = 'rgba(251, 146, 60, 0.16)';
                ctx.fillRect(f.x - f.width / 2, 0, f.width, H);
                ctx.strokeStyle = '#fb923c';
                ctx.lineWidth = 2;
                ctx.setLineDash([8, 8]);
                ctx.strokeRect(f.x - f.width / 2, 0, f.width, H);
                ctx.fillStyle = '#fde047';
                ctx.font = 'bold 13px Orbitron, sans-serif';
                ctx.textAlign = 'center';
                ctx.fillText('☀ SOLAR FLARE', f.x, 48);
            } else {
                const beamGrad = ctx.createLinearGradient(f.x - f.width / 2, 0, f.x + f.width / 2, 0);
                beamGrad.addColorStop(0, 'rgba(251, 146, 60, 0)');
                beamGrad.addColorStop(0.5, 'rgba(254, 240, 138, 0.92)');
                beamGrad.addColorStop(1, 'rgba(251, 146, 60, 0)');
                ctx.fillStyle = beamGrad;
                ctx.fillRect(f.x - f.width / 2, 0, f.width, H);
            }
            ctx.restore();
        }

        // 6. Solar Wind Streaks
        if (this.activeWind.active) {
            ctx.save();
            ctx.strokeStyle = 'rgba(250, 204, 21, 0.42)';
            ctx.lineWidth = 1.6;
            for (let i = 0; i < 14; i++) {
                const windScroll = this.currentSpeedMult || 1;
                const wy = ((i * 39 + this.elapsed * 90 * windScroll) % H);
                const wx = ((i * 97 + this.elapsed * 420 * windScroll * this.activeWind.dir) % W + W) % W;
                ctx.beginPath();
                ctx.moveTo(wx, wy);
                ctx.lineTo(wx + 34 * this.activeWind.dir, wy);
                ctx.stroke();
            }
            ctx.restore();
        }

        // 7. Coins / Fuel Cells
        for (const c of this.coins) {
            ctx.save();
            if (!perfMode) {
                ctx.shadowColor = '#facc15';
                ctx.shadowBlur = 12;
            }
            ctx.fillStyle = '#facc15';
            ctx.beginPath();
            ctx.arc(c.x, c.y, c.radius, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#fef9c3';
            ctx.beginPath();
            ctx.arc(c.x - 3, c.y - 3, c.radius * 0.35, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }

        // 8. Asteroids
        for (const a of this.asteroids) {
            ctx.save();
            ctx.translate(a.x, a.y);
            ctx.rotate(a.rot);
            ctx.fillStyle = '#475569';
            ctx.strokeStyle = '#94a3b8';
            ctx.lineWidth = 2;
            ctx.beginPath();
            for (let k = 0; k < 7; k++) {
                const ang = (k / 7) * Math.PI * 2;
                const rad = a.r * (k % 2 === 0 ? 1 : 0.78);
                if (k === 0) ctx.moveTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
                else ctx.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
            }
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.restore();
        }

        // 9. Thruster Particles & Player Rocket & Cosmic Wormholes
        for (const p of this.thrusterParticles) {
            ctx.save();
            ctx.globalAlpha = Math.max(0, p.alpha);
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }

        this._drawRocket(ctx, perfMode);
        this.wormholes.draw(ctx, perfMode);

        // 10. Nebula Storm Fog Overlay (reduces visibility dynamically)
        if (this.activeNebula.alpha > 0.01) {
            ctx.save();
            for (const cl of this.activeNebula.clouds) {
                const grad = ctx.createRadialGradient(cl.x, cl.y, 10, cl.x, cl.y, cl.r);
                grad.addColorStop(0, `rgba(${cl.color}, ${this.activeNebula.alpha})`);
                grad.addColorStop(1, `rgba(${cl.color}, 0)`);
                ctx.fillStyle = grad;
                ctx.beginPath();
                ctx.arc(cl.x, cl.y, cl.r, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.restore();
        }

        // 11. Launch Countdown OR Victory Overlay Text
        if (this.phase === 'LAUNCH') {
            ctx.save();
            ctx.textAlign = 'center';
            ctx.fillStyle = '#f8fafc';
            ctx.font = '900 32px Orbitron, sans-serif';
            const msg = this.launchTimer < 0.5 ? '3' : this.launchTimer < 1.0 ? '2' : this.launchTimer < 1.45 ? '1' : 'LIFTOFF!';
            ctx.fillText(msg, W / 2, H / 2 - 40);
            ctx.font = '700 12px Orbitron, sans-serif';
            ctx.fillStyle = this.cfg.accent;
            ctx.fillText(`${this.cfg.rocketName.toUpperCase()} → ${this.cfg.destination}`, W / 2, H / 2 - 12);
            ctx.restore();
        } else if (this.phase === 'VICTORY') {
            ctx.save();
            ctx.textAlign = 'center';
            ctx.fillStyle = '#34d399';
            ctx.font = '900 28px Orbitron, sans-serif';
            ctx.fillText('MISSION SURVIVED', W / 2, H / 2 - 22);
            ctx.fillStyle = '#fef08a';
            ctx.font = '700 15px Orbitron, sans-serif';
            ctx.fillText(`${this.cfg.duration} SECONDS COMPLETED!`, W / 2, H / 2 + 8);
            ctx.restore();
        }

        // 12. Floating Texts
        for (const ft of this.floatingTexts) {
            ft.draw(ctx);
        }
    }

    _drawRocket(ctx, perfMode) {
        const r = this.rocket;
        ctx.save();
        ctx.translate(r.x, r.y);
        ctx.rotate(r.tilt);

        if (!perfMode) {
            ctx.shadowColor = this.cfg.accent;
            ctx.shadowBlur = 16;
        }

        if (this.cfg.rocketType === 'interceptor') {
            // 60s Extreme: Red/Orange Delta-Wing Interceptor
            ctx.fillStyle = '#f43f5e';
            ctx.beginPath();
            ctx.moveTo(0, -25);
            ctx.lineTo(18, 16);
            ctx.lineTo(6, 12);
            ctx.lineTo(0, 20);
            ctx.lineTo(-6, 12);
            ctx.lineTo(-18, 16);
            ctx.closePath();
            ctx.fill();

            ctx.fillStyle = '#fb923c';
            ctx.beginPath();
            ctx.moveTo(0, -18);
            ctx.lineTo(7, 8);
            ctx.lineTo(-7, 8);
            ctx.closePath();
            ctx.fill();

            // Canopy
            ctx.fillStyle = '#fef08a';
            ctx.beginPath();
            ctx.ellipse(0, -5, 3.5, 7, 0, 0, Math.PI * 2);
            ctx.fill();
        } else {
            // 120s Moderate: Blue/Cyan Explorer Spacecraft
            ctx.fillStyle = '#0ea5e9';
            ctx.beginPath();
            ctx.moveTo(0, -24);
            ctx.quadraticCurveTo(13, -4, 11, 16);
            ctx.lineTo(-11, 16);
            ctx.quadraticCurveTo(-13, -4, 0, -24);
            ctx.fill();

            // Stabilizer fins
            ctx.fillStyle = '#38bdf8';
            ctx.beginPath();
            ctx.moveTo(-11, 4);
            ctx.lineTo(-18, 18);
            ctx.lineTo(-9, 16);
            ctx.closePath();
            ctx.fill();
            ctx.beginPath();
            ctx.moveTo(11, 4);
            ctx.lineTo(18, 18);
            ctx.lineTo(9, 16);
            ctx.closePath();
            ctx.fill();

            // Canopy
            ctx.fillStyle = '#e0f2fe';
            ctx.beginPath();
            ctx.arc(0, -5, 5, 0, Math.PI * 2);
            ctx.fill();
        }

        ctx.restore();
    }
}
