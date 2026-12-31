/* -------------------------------------------------------------
   SHOOTING STARS - Difficulty & Level Manager
   Time-based progression system, hazard spawner, and stage transitions
   ------------------------------------------------------------- */

import { CONFIG } from './config.js';
import { ShootingStar, Hailstone, Asteroid, Fireball, ElectricJellyfish, UnderwaterMine, MeteorWaveWarning, TargetedStar, TargetedStrikeWarning } from './hazards.js';
import { getWorldById } from './worlds.js';

export class DifficultyManager {
    constructor() {
        this.reset();
    }

    reset(rngFn = null) {
        this.survivalTime = 0;
        this.currentStageIndex = 0;
        this.spawnTimer = 0;
        this.hazards = [];
        this.warnings = [];
        this.levelJustChanged = false;
        this.rng = typeof rngFn === 'function' ? rngFn : Math.random;
    }

    get currentStage() {
        return CONFIG.STAGES[this.currentStageIndex];
    }

    update(dt, particleSystem, platformManager, sound, hazardSpeedMult = 1.0, worldId = 'earth') {
        this.survivalTime += dt;

        // 1. Check for Level Progression
        let targetIndex = 0;
        if (this.survivalTime >= 120) targetIndex = 4;
        else if (this.survivalTime >= 90) targetIndex = 3;
        else if (this.survivalTime >= 60) targetIndex = 2;
        else if (this.survivalTime >= 30) targetIndex = 1;

        if (targetIndex !== this.currentStageIndex) {
            this.currentStageIndex = targetIndex;
            this.levelJustChanged = true;
            sound.playLevelUp();
        } else {
            this.levelJustChanged = false;
        }

        // 2. Update Platform Deterioration
        platformManager.updateDeterioration(this.currentStage, dt, particleSystem, sound);

        // 3. Update Warnings & Meteor Waves
        for (let i = this.warnings.length - 1; i >= 0; i--) {
            const w = this.warnings[i];
            w.update(dt);
            if (w.isReadyToSpawn) {
                if (w.kind === 'targeted') {
                    // Single locked-trajectory projectile — zero continuous tracking
                    this.hazards.push(new TargetedStar(w.spawnX, w.spawnY, w.vx, w.vy, w.radius));
                } else {
                    // Spawn wave of meteors in targeted lane!
                    for (let k = 0; k < CONFIG.HAZARDS.METEOR_WAVE.METEOR_COUNT; k++) {
                        const spawnX = w.targetX + (Math.random() - 0.5) * (w.width * 0.8);
                        const speed = CONFIG.HAZARDS.METEOR_WAVE.SPEED + Math.random() * 3;
                        this.hazards.push(new Fireball(spawnX, speed));
                    }
                }
                this.warnings.splice(i, 1);
            }
        }

        // 4. Spawn Dynamic Hazards
        this.spawnTimer += dt;
        const currentInterval = this.currentStage.SPAWN_INTERVAL;

        if (this.spawnTimer >= currentInterval) {
            this.spawnTimer = 0;
            this.spawnRandomHazard(worldId);
        }

        // 5. Update Active Hazards
        for (let i = this.hazards.length - 1; i >= 0; i--) {
            const h = this.hazards[i];
            h.update(particleSystem, hazardSpeedMult, dt);
            if (h.isOffscreen) {
                this.hazards.splice(i, 1);
            }
        }
    }

    _pickFairSpawnX() {
        const recentTop = this.hazards.filter(h => h.y < 140);
        for (let attempt = 0; attempt < 5; attempt++) {
            const x = this.rng() * (CONFIG.CANVAS_WIDTH - 60) + 30;
            const tooClose = recentTop.some(h => Math.abs(h.x - x) < 55);
            if (!tooClose) return x;
        }
        return this.rng() * (CONFIG.CANVAS_WIDTH - 60) + 30;
    }

    spawnRandomHazard(worldId = 'earth') {
        const allowedTypes = this.currentStage.TYPES;
        let chosenType = allowedTypes[Math.floor(this.rng() * allowedTypes.length)];
        const overrides = getWorldById(worldId)?.hazardOverrides;
        if (overrides && Array.isArray(overrides.types) && overrides.types.length > 0 && this.rng() < (overrides.chance || 0)) {
            const totalWeight = overrides.types.reduce((sum, entry) => sum + (entry.weight || 0), 0);
            if (totalWeight > 0) {
                let roll = this.rng() * totalWeight;
                for (const entry of overrides.types) {
                    roll -= (entry.weight || 0);
                    if (roll <= 0) {
                        chosenType = entry.type;
                        break;
                    }
                }
            }
        }
        const spawnX = this._pickFairSpawnX();

        // Base speed scales slightly with survival time
        const speedBoost = Math.min(6, this.survivalTime * 0.03);

        switch (chosenType) {
            case 'JELLYFISH': {
                const speed = CONFIG.HAZARDS.SHOOTING_STAR.SPEED_MIN + Math.random() * 2 + speedBoost * 0.7;
                this.hazards.push(new ElectricJellyfish(spawnX, speed));
                break;
            }
            case 'MINE': {
                const speed = CONFIG.HAZARDS.ASTEROID.SPEED_MIN + Math.random() * 2 + speedBoost * 0.6;
                this.hazards.push(new UnderwaterMine(spawnX, speed));
                break;
            }
            case 'SHOOTING_STAR': {
                const speed = CONFIG.HAZARDS.SHOOTING_STAR.SPEED_MIN + Math.random() * 3 + speedBoost;
                this.hazards.push(new ShootingStar(spawnX, speed));
                break;
            }
            case 'HAILSTONE': {
                // Spawn hail in quick mini-burst of 2-3
                const count = Math.floor(Math.random() * 2) + 2;
                for (let b = 0; b < count; b++) {
                    const burstX = spawnX + (Math.random() - 0.5) * 60;
                    const speed = CONFIG.HAZARDS.HAILSTONE.SPEED_MIN + Math.random() * 4 + speedBoost;
                    this.hazards.push(new Hailstone(burstX, speed));
                }
                break;
            }
            case 'ASTEROID': {
                const speed = CONFIG.HAZARDS.ASTEROID.SPEED_MIN + Math.random() * 2 + speedBoost * 0.5;
                this.hazards.push(new Asteroid(spawnX, speed));
                break;
            }
            case 'FIREBALL': {
                const speed = CONFIG.HAZARDS.FIREBALL.SPEED_MIN + Math.random() * 4 + speedBoost;
                this.hazards.push(new Fireball(spawnX, speed));
                break;
            }
            case 'METEOR_WAVE': {
                if (this.warnings.length < 2) {
                    const warningX = Math.random() * (CONFIG.CANVAS_WIDTH - 200) + 100;
                    this.warnings.push(new MeteorWaveWarning(warningX));
                }
                break;
            }
        }
    }

    get activeTargetedCount() {
        let count = 0;
        for (const w of this.warnings) {
            if (w.kind === 'targeted') count++;
        }
        for (const h of this.hazards) {
            if (h.isTargeted) count++;
        }
        return count;
    }

    /**
     * Schedules a single telegraphed locked-trajectory anti-camping projectile
     * through the existing warnings/hazards pipeline (no competing engine).
     */
    spawnTargetedHazard(spec) {
        if (!spec || this.activeTargetedCount >= 1) return false;
        this.warnings.push(new TargetedStrikeWarning(spec));
        return true;
    }

    draw(ctx) {
        // Draw Warnings
        this.warnings.forEach(w => w.draw(ctx));
        // Draw Hazards
        this.hazards.forEach(h => h.draw(ctx));
    }
}
