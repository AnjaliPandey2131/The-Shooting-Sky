/* -------------------------------------------------------------
   SHOOTING STARS - Dynamic Particle System
   Handles starry background, hazard trails, impacts & explosions
   ------------------------------------------------------------- */

export class ParticleSystem {
    constructor() {
        this.particles = [];
        this.maxParticles = 180;
        this.perfMode = false;
    }

    setPerfMode(enabled) {
        this.perfMode = Boolean(enabled);
        this.maxParticles = this.perfMode ? 55 : 180;
    }

    reset() {
        this.particles = [];
    }

    // Spawn burst of explosion particles (meteors hitting ground/player)
    createExplosion(x, y, color, count = 25, speedScale = 1) {
        const effectiveCount = this.perfMode ? Math.max(4, Math.floor(count * 0.4)) : count;
        for (let i = 0; i < effectiveCount; i++) {
            if (this.particles.length >= this.maxParticles) break;
            const angle = Math.random() * Math.PI * 2;
            const speed = (Math.random() * 6 + 2) * speedScale;
            this.particles.push({
                x: x,
                y: y,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed - 1, // Slight upward boost
                radius: Math.random() * 4 + 2,
                color: color,
                alpha: 1,
                decay: Math.random() * 0.03 + 0.015,
                gravity: 0.2,
                shape: 'circle'
            });
        }
    }

    // Spawn rock debris when platform crumbles (capped to maxParticles)
    createDebris(x, y, width, count = 15) {
        const effectiveCount = this.perfMode ? Math.max(3, Math.floor(count * 0.35)) : count;
        for (let i = 0; i < effectiveCount; i++) {
            if (this.particles.length >= this.maxParticles) break;
            const px = x + Math.random() * width;
            const speedX = (Math.random() - 0.5) * 4;
            const speedY = Math.random() * -4 - 1;
            this.particles.push({
                x: px,
                y: y,
                vx: speedX,
                vy: speedY,
                radius: Math.random() * 5 + 3,
                color: '#64748b',
                alpha: 1,
                decay: 0.01,
                gravity: 0.35,
                rotation: Math.random() * Math.PI,
                vRot: (Math.random() - 0.5) * 0.2,
                shape: 'rock'
            });
        }
    }

    // Spawn subtle trailing particles for hazards
    createTrail(x, y, color, radius = 3) {
        if (this.perfMode && Math.random() < 0.65) return;
        if (this.particles.length >= this.maxParticles) return;
        this.particles.push({
            x: x + (Math.random() - 0.5) * 4,
            y: y + (Math.random() - 0.5) * 4,
            vx: (Math.random() - 0.5) * 1,
            vy: (Math.random() - 0.5) * 1,
            radius: radius,
            color: color,
            alpha: 0.8,
            decay: 0.05,
            gravity: 0,
            shape: 'circle'
        });
    }

    updateAndDraw(ctx, canvasWidth, canvasHeight, dt = 1 / 60) {
        const frameScale = dt * 60;
        const arr = this.particles;
        let i = arr.length - 1;
        while (i >= 0) {
            const p = arr[i];
            p.x += p.vx * frameScale;
            p.y += p.vy * frameScale;
            p.vy += p.gravity * frameScale;
            p.alpha -= p.decay * frameScale;

            if (p.vRot) {
                p.rotation += p.vRot * frameScale;
            }

            if (p.alpha <= 0) {
                // O(1) swap-and-pop instead of O(n) splice
                const last = arr.pop();
                if (i < arr.length) arr[i] = last;
                i--;
                continue;
            }

            ctx.globalAlpha = Math.max(0, p.alpha);
            ctx.fillStyle = p.color;

            if (p.shape === 'rock') {
                ctx.save();
                ctx.translate(p.x, p.y);
                ctx.rotate(p.rotation);
                ctx.fillRect(-p.radius / 2, -p.radius / 2, p.radius, p.radius);
                ctx.restore();
            } else {
                ctx.beginPath();
                ctx.arc(p.x, p.y, Math.max(0.5, p.radius), 0, Math.PI * 2);
                ctx.fill();
            }
            i--;
        }
        ctx.globalAlpha = 1;
    }
}
