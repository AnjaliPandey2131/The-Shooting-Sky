/* -------------------------------------------------------------
   SHOOTING STARS - Hidden World Artifacts & World Completion
   One unique cosmic artifact per world that spawns mid-run.
   ------------------------------------------------------------- */

import { CONFIG } from './config.js';
import { FloatingText } from './coins.js';

export const WORLD_ARTIFACTS = {
    earth: { id: 'orbital_core',   worldId: 'earth', name: 'Orbital Core',   color: '#38bdf8' },
    moon:  { id: 'lunar_relic',    worldId: 'moon',  name: 'Lunar Relic',    color: '#e2e8f0' },
    mars:  { id: 'martian_shard',  worldId: 'mars',  name: 'Martian Shard',  color: '#fb923c' },
    cyber: { id: 'neon_cipher',    worldId: 'cyber', name: 'Neon Cipher',    color: '#e879f9' },
    abyss: { id: 'abyssal_pearl',  worldId: 'abyss', name: 'Abyssal Pearl',  color: '#22d3ee' }
};

export function getArtifactForWorld(worldId) {
    return WORLD_ARTIFACTS[worldId] || WORLD_ARTIFACTS.earth;
}

export class ArtifactManager {
    constructor() {
        this.reset();
    }

    reset() {
        this.activeItem = null;
        this.floatingTexts = [];
        this.spawnedThisRun = false;
        this.collectedThisRun = null;
        this.spawnAtTime = 24 + Math.random() * 12;
    }

    update(dt, survivalTime, worldId, alreadyOwned = false) {
        for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
            this.floatingTexts[i].update(dt);
            if (!this.floatingTexts[i].alive) this.floatingTexts.splice(i, 1);
        }

        if (!this.spawnedThisRun && !alreadyOwned && survivalTime >= this.spawnAtTime) {
            this.spawnedThisRun = true;
            const def = getArtifactForWorld(worldId);
            this.activeItem = {
                def,
                x: 110 + Math.random() * (CONFIG.CANVAS_WIDTH - 220),
                y: -24,
                vy: 1.55,
                radius: 15,
                age: 0,
                alive: true
            };
        }

        if (this.activeItem && this.activeItem.alive) {
            const it = this.activeItem;
            it.age += dt;
            it.y += it.vy * dt * 60;
            if (it.y > CONFIG.GROUND_Y + 30) {
                it.alive = false;
                this.activeItem = null;
            }
        }
    }

    checkPlayerCollection(playerHitbox, sound, particles) {
        const it = this.activeItem;
        if (!it || !it.alive) return null;

        const r = it.radius;
        if (
            playerHitbox.x < it.x + r &&
            playerHitbox.x + playerHitbox.width > it.x - r &&
            playerHitbox.y < it.y + r &&
            playerHitbox.y + playerHitbox.height > it.y - r
        ) {
            it.alive = false;
            this.activeItem = null;
            this.collectedThisRun = it.def.id;
            sound.playGem();
            particles.createExplosion(it.x, it.y, it.def.color, 26, 1.4);
            this.floatingTexts.push(new FloatingText(it.x, it.y - 14, `ARTIFACT: ${it.def.name}!`, it.def.color));
            return it.def;
        }
        return null;
    }

    draw(ctx, perfMode = false) {
        for (const ft of this.floatingTexts) {
            ft.draw(ctx);
        }
        const it = this.activeItem;
        if (!it || !it.alive) return;

        ctx.save();
        ctx.translate(it.x, it.y);
        ctx.rotate(it.age * 2.2);
        if (!perfMode) {
            ctx.shadowColor = it.def.color;
            ctx.shadowBlur = 16;
        }
        ctx.strokeStyle = '#ffffff';
        ctx.fillStyle = it.def.color;
        ctx.lineWidth = 2;

        // 4-point cosmic star relic
        const outer = it.radius;
        const inner = it.radius * 0.45;
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
            const rad = i % 2 === 0 ? outer : inner;
            const ang = (i * Math.PI) / 4;
            if (i === 0) ctx.moveTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
            else ctx.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
    }
}
