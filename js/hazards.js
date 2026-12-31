/* -------------------------------------------------------------
   SHOOTING STARS - Hazard Classes & Spawner
   Shooting Stars, Hailstones, Asteroids, Fireballs & Meteor Waves
   ------------------------------------------------------------- */

import { CONFIG } from './config.js';

// Base Hazard Class
export class Hazard {
    constructor(x, y, radius, vx, vy, color, scoreValue) {
        this.x = x;
        this.y = y;
        this.radius = radius;
        this.vx = vx;
        this.vy = vy;
        this.color = color;
        this.scoreValue = scoreValue;
        this.isOffscreen = false;
        this.rotation = Math.random() * Math.PI * 2;
        this.rotSpeed = (Math.random() - 0.5) * 0.08;
    }

    update(particleSystem, speedMult = 1.0, dt = 1 / 60) {
        const frameScale = dt * 60;
        this.x += this.vx * speedMult * frameScale;
        this.y += this.vy * speedMult * frameScale;
        this.rotation += this.rotSpeed * speedMult * frameScale;

        if (this.y - this.radius > CONFIG.CANVAS_HEIGHT ||
            this.x + this.radius < -50 ||
            this.x - this.radius > CONFIG.CANVAS_WIDTH + 50) {
            this.isOffscreen = true;
        }
    }

    getHitbox() {
        return {
            x: this.x - this.radius * 0.85,
            y: this.y - this.radius * 0.85,
            width: this.radius * 1.7,
            height: this.radius * 1.7
        };
    }
}

// 1. Shooting Star: Fast glowing cyan star with trailing particles
export class ShootingStar extends Hazard {
    constructor(x, speed) {
        const vx = (Math.random() - 0.5) * 3;
        super(x, -20, CONFIG.HAZARDS.SHOOTING_STAR.RADIUS, vx, speed, CONFIG.HAZARDS.SHOOTING_STAR.COLOR, CONFIG.HAZARDS.SHOOTING_STAR.SCORE_VALUE);
    }

    update(particleSystem, speedMult = 1.0, dt = 1 / 60) {
        super.update(particleSystem, speedMult, dt);
        if (Math.random() < 0.6) {
            particleSystem.createTrail(this.x, this.y, '#00f0ff', 2.5);
        }
    }

    draw(ctx) {
        ctx.save();
        if (!window.__ssLowPerf) {
            ctx.shadowColor = '#00f0ff';
            ctx.shadowBlur = 15;
        }

        // Draw tail
        const tailLength = 25;
        const grad = ctx.createLinearGradient(this.x, this.y, this.x - this.vx * 3, this.y - tailLength);
        grad.addColorStop(0, 'rgba(0, 240, 255, 0.9)');
        grad.addColorStop(1, 'rgba(0, 240, 255, 0)');
        ctx.strokeStyle = grad;
        ctx.lineWidth = this.radius * 1.5;
        ctx.beginPath();
        ctx.moveTo(this.x, this.y);
        ctx.lineTo(this.x - this.vx * 3, this.y - tailLength);
        ctx.stroke();

        // Core star
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }
}

// 2. Hailstone: Ice blue sphere falling in fast bursts
export class Hailstone extends Hazard {
    constructor(x, speed) {
        super(x, -15, CONFIG.HAZARDS.HAILSTONE.RADIUS, (Math.random() - 0.5) * 1.5, speed, CONFIG.HAZARDS.HAILSTONE.COLOR, CONFIG.HAZARDS.HAILSTONE.SCORE_VALUE);
    }

    update(particleSystem, speedMult = 1.0, dt = 1 / 60) {
        super.update(particleSystem, speedMult, dt);
        if (Math.random() < 0.4) {
            particleSystem.createTrail(this.x, this.y, '#a5f3fc', 2);
        }
    }

    draw(ctx) {
        ctx.save();
        if (!window.__ssLowPerf) {
            ctx.shadowColor = '#a5f3fc';
            ctx.shadowBlur = 10;
        }
        ctx.fillStyle = '#e0f2fe';
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
        ctx.fill();

        // Inner ice glint
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(this.x - this.radius * 0.3, this.y - this.radius * 0.3, this.radius * 0.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }
}

// 3. Asteroid: Large irregular crater rock rotating while falling
export class Asteroid extends Hazard {
    constructor(x, speed) {
        super(x, -35, CONFIG.HAZARDS.ASTEROID.RADIUS, (Math.random() - 0.5) * 2, speed, CONFIG.HAZARDS.ASTEROID.COLOR, CONFIG.HAZARDS.ASTEROID.SCORE_VALUE);
        this.shapePoints = [];
        const numPoints = 8;
        for (let i = 0; i < numPoints; i++) {
            const angle = (i / numPoints) * Math.PI * 2;
            const r = this.radius * (0.8 + Math.random() * 0.4);
            this.shapePoints.push({ x: Math.cos(angle) * r, y: Math.sin(angle) * r });
        }
    }

    draw(ctx) {
        ctx.save();
        ctx.translate(this.x, this.y);
        ctx.rotate(this.rotation);

        ctx.fillStyle = '#475569';
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 2.5;

        ctx.beginPath();
        ctx.moveTo(this.shapePoints[0].x, this.shapePoints[0].y);
        for (let i = 1; i < this.shapePoints.length; i++) {
            ctx.lineTo(this.shapePoints[i].x, this.shapePoints[i].y);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Craters
        ctx.fillStyle = '#334155';
        ctx.beginPath();
        ctx.arc(-this.radius * 0.3, -this.radius * 0.2, this.radius * 0.25, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(this.radius * 0.3, this.radius * 0.3, this.radius * 0.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();
    }
}

// 4. Fireball: Fiery orange flame ball with smoke trail
export class Fireball extends Hazard {
    constructor(x, speed) {
        super(x, -25, CONFIG.HAZARDS.FIREBALL.RADIUS, (Math.random() - 0.5) * 2.5, speed, CONFIG.HAZARDS.FIREBALL.COLOR, CONFIG.HAZARDS.FIREBALL.SCORE_VALUE);
    }

    update(particleSystem, speedMult = 1.0, dt = 1 / 60) {
        super.update(particleSystem, speedMult, dt);
        particleSystem.createTrail(this.x, this.y, '#ff4500', 4);
        if (Math.random() < 0.5) {
            particleSystem.createTrail(this.x, this.y - 10, '#ffcc00', 2.5);
        }
    }

    draw(ctx) {
        ctx.save();
        if (!window.__ssLowPerf) {
            ctx.shadowColor = '#ff4500';
            ctx.shadowBlur = 20;
        }

        const grad = ctx.createRadialGradient(this.x, this.y, 2, this.x, this.y, this.radius);
        grad.addColorStop(0, '#ffffff');
        grad.addColorStop(0.4, '#ffcc00');
        grad.addColorStop(0.8, '#ff4500');
        grad.addColorStop(1, 'rgba(255, 0, 0, 0)');

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.radius * 1.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }
}

// 4b. Abyss Ocean Hazard: Electric Jellyfish (pulsing sine drift)
export class ElectricJellyfish extends Hazard {
    constructor(x, speed) {
        super(x, -26, 15, 0, speed * 0.85, '#22d3ee', 25);
        this.baseX = x;
        this.age = Math.random() * Math.PI * 2;
    }

    update(particleSystem, speedMult = 1.0, dt = 1 / 60) {
        this.age += dt * 3.2;
        this.vx = Math.cos(this.age) * 1.6;
        super.update(particleSystem, speedMult, dt);
    }

    draw(ctx) {
        ctx.save();
        ctx.translate(this.x, this.y);
        ctx.fillStyle = 'rgba(34, 211, 238, 0.85)';
        ctx.strokeStyle = '#a5f3fc';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, this.radius, Math.PI, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Glowing tentacles
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.5;
        for (let t = -1; t <= 1; t++) {
            ctx.beginPath();
            ctx.moveTo(t * 7, 0);
            ctx.lineTo(t * 8 + Math.sin(this.age + t) * 4, this.radius + 7);
            ctx.stroke();
        }
        ctx.restore();
    }
}

// 4c. Abyss Ocean Hazard: Spiked Underwater Mine
export class UnderwaterMine extends Hazard {
    constructor(x, speed) {
        super(x, -28, 17, (Math.random() - 0.5) * 0.8, speed * 0.78, '#f43f5e', 30);
        this.rot = 0;
    }

    update(particleSystem, speedMult = 1.0, dt = 1 / 60) {
        this.rot += dt * 1.5;
        super.update(particleSystem, speedMult, dt);
    }

    draw(ctx) {
        ctx.save();
        ctx.translate(this.x, this.y);
        ctx.rotate(this.rot);
        ctx.strokeStyle = '#fb7185';
        ctx.lineWidth = 2.2;
        for (let i = 0; i < 8; i++) {
            const a = (i * Math.PI) / 4;
            ctx.beginPath();
            ctx.moveTo(Math.cos(a) * (this.radius - 3), Math.sin(a) * (this.radius - 3));
            ctx.lineTo(Math.cos(a) * (this.radius + 5), Math.sin(a) * (this.radius + 5));
            ctx.stroke();
        }
        ctx.fillStyle = '#334155';
        ctx.beginPath();
        ctx.arc(0, 0, this.radius - 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#f43f5e';
        ctx.beginPath();
        ctx.arc(0, 0, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }
}

// 5. Meteor Wave Warning & Shower
export class MeteorWaveWarning {
    constructor(targetX, width = 120, duration = 1.2) {
        this.targetX = targetX;
        this.width = width;
        this.duration = duration;
        this.timer = 0;
        this.isReadyToSpawn = false;
        this.isExpired = false;
    }

    update(dt) {
        this.timer += dt;
        if (this.timer >= this.duration && !this.isReadyToSpawn) {
            this.isReadyToSpawn = true;
        }
    }

    draw(ctx) {
        ctx.save();
        const pulse = Math.abs(Math.sin(this.timer * 8));

        // Red laser indicator lines at top
        ctx.fillStyle = `rgba(255, 42, 95, ${0.15 + pulse * 0.25})`;
        ctx.fillRect(this.targetX - this.width / 2, 0, this.width, CONFIG.GROUND_Y);

        ctx.strokeStyle = `rgba(255, 42, 95, ${0.4 + pulse * 0.5})`;
        ctx.lineWidth = 2;
        ctx.setLineDash([8, 8]);
        ctx.beginPath();
        ctx.moveTo(this.targetX - this.width / 2, 0);
        ctx.lineTo(this.targetX - this.width / 2, CONFIG.GROUND_Y);
        ctx.moveTo(this.targetX + this.width / 2, 0);
        ctx.lineTo(this.targetX + this.width / 2, CONFIG.GROUND_Y);
        ctx.stroke();

        // Warning Icon at Top
        ctx.fillStyle = '#ff2a5f';
        ctx.font = '900 18px Orbitron, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText("⚠ WARNING ⚠", this.targetX, 40);
        ctx.restore();
    }
}

// 6. Adaptive Anti-Camping Locked-Trajectory Star (extends existing Hazard)
// Velocity is captured & locked at firing time — strictly NO homing.
export class TargetedStar extends Hazard {
    constructor(x, y, vx, vy, radius = 11) {
        super(x, y, radius, vx, vy, '#fde047', 65);
        this.isTargeted = true;
    }

    update(particleSystem, speedMult = 1.0, dt = 1 / 60) {
        super.update(particleSystem, speedMult, dt);
        if (Math.random() < 0.65) {
            particleSystem.createTrail(this.x, this.y, '#fde047', 2.4);
        }
    }

    draw(ctx) {
        ctx.save();
        if (!window.__ssLowPerf) {
            ctx.shadowColor = '#fde047';
            ctx.shadowBlur = 14;
        }
        // Bright angled plasma tail along locked velocity vector
        const tailGrad = ctx.createLinearGradient(
            this.x,
            this.y,
            this.x - this.vx * 3.8,
            this.y - this.vy * 3.8
        );
        tailGrad.addColorStop(0, 'rgba(253, 224, 71, 0.95)');
        tailGrad.addColorStop(0.5, 'rgba(56, 189, 248, 0.65)');
        tailGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.strokeStyle = tailGrad;
        ctx.lineWidth = this.radius * 1.3;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(this.x, this.y);
        ctx.lineTo(this.x - this.vx * 3.8, this.y - this.vy * 3.8);
        ctx.stroke();

        // Crisp golden-white star core
        ctx.fillStyle = '#fef9c3';
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.restore();
    }
}

// 7. Telegraphed Warning for Locked Anti-Camping Strike
export class TargetedStrikeWarning {
    constructor(spec) {
        this.kind = 'targeted';
        this.spawnX = spec.spawnX;
        this.spawnY = spec.spawnY;
        this.targetX = spec.targetX;
        this.targetY = spec.targetY;
        this.vx = spec.vx;
        this.vy = spec.vy;
        this.radius = spec.radius || 11;
        this.duration = spec.duration || 1.35;
        this.timer = 0;
        this.isReadyToSpawn = false;
    }

    update(dt) {
        this.timer += dt;
        if (this.timer >= this.duration && !this.isReadyToSpawn) {
            this.isReadyToSpawn = true;
        }
    }

    draw(ctx) {
        ctx.save();
        const prog = Math.min(1, this.timer / Math.max(0.01, this.duration));
        const pulse = 0.5 + 0.5 * Math.sin(this.timer * 18);

        // Soft locked trajectory guide line (clear warning, dodgeable!)
        ctx.strokeStyle = `rgba(253, 224, 71, ${0.28 + pulse * 0.42})`;
        ctx.lineWidth = 2;
        ctx.setLineDash([7, 7]);
        ctx.beginPath();
        ctx.moveTo(this.spawnX, Math.max(0, this.spawnY));
        ctx.lineTo(this.targetX, this.targetY);
        ctx.stroke();
        ctx.setLineDash([]);

        // Closing target reticle ring at captured spot
        const ringR = 28 - prog * 12;
        ctx.strokeStyle = `rgba(56, 189, 248, ${0.5 + pulse * 0.45})`;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(this.targetX, this.targetY, ringR, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = `rgba(253, 224, 71, ${0.55 + pulse * 0.4})`;
        ctx.beginPath();
        ctx.arc(this.targetX, this.targetY, 3.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }
}
