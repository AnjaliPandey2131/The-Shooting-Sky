/* -------------------------------------------------------------
   SHOOTING STARS - Reusable Boss Encounter Framework
   Phase 1 Vertical Slice:
     - Telegraphed attack lanes (no unfair instant hits)
     - Player damages boss by surviving attack waves & collecting coins
     - Top HUD HP bar + victory bonus (+1500 pts, +1 Gem, +5 Coins)
   ------------------------------------------------------------- */

import { CONFIG } from './config.js';
import { FloatingText } from './coins.js';
import { getWorldById } from './worlds.js';

export class BossManager {
    constructor() {
        this.reset();
    }

    reset() {
        this.active = false;
        this.defeatedCount = 0;
        this.nextSpawnTime = 50; // First boss at ~50s survival
        this.boss = null;
        this.projectiles = [];
        this.telegraphs = [];
        this.counterBolts = [];
        this.floatingTexts = [];
    }

    update(dt, survivalTime, worldId, playerHitbox, energyManager, sound, particles, onBossDamaged, onBossDefeated) {
        // Update floating texts
        for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
            this.floatingTexts[i].update(dt);
            if (!this.floatingTexts[i].alive) this.floatingTexts.splice(i, 1);
        }

        // Trigger boss spawn if not active and time reached
        if (!this.active && survivalTime >= this.nextSpawnTime) {
            this._spawnBoss(worldId, sound);
        }

        if (!this.active || !this.boss) return { hitPlayer: false };

        const b = this.boss;
        b._lastSurvivalTime = survivalTime;
        b.age += dt;
        b.hitFlash = Math.max(0, b.hitFlash - dt);

        // Patrol horizontally
        b.x += b.vx * dt;
        if (b.x < 90) {
            b.x = 90;
            b.vx = Math.abs(b.vx);
        } else if (b.x > CONFIG.CANVAS_WIDTH - 90) {
            b.x = CONFIG.CANVAS_WIDTH - 90;
            b.vx = -Math.abs(b.vx);
        }
        b.y = b.baseY + Math.sin(b.age * 2.4) * 10;

        // Attack state machine
        b.attackTimer -= dt;
        if (b.attackTimer <= 0) {
            this._triggerTelegraphedAttack(b);
            b.attackTimer = 3.2;
        }

        // Update telegraphs (warning lanes before projectiles drop)
        for (let i = this.telegraphs.length - 1; i >= 0; i--) {
            const t = this.telegraphs[i];
            if (!t) continue;
            t.timer -= dt;
            if (t.timer <= 0) {
                this.projectiles.push({
                    x: t.x,
                    y: b.y + 30,
                    vx: t.vx || 0,
                    vy: t.vy || 340,
                    radius: t.radius || 11,
                    color: b.accent,
                    alive: true
                });
                this.telegraphs.splice(i, 1);
                // Passive phase damage for surviving wave
                this._damageBoss(8, particles, sound, onBossDamaged, onBossDefeated);
                // _damageBoss clears this.telegraphs & sets this.boss = null on defeat; stop immediately
                if (!this.active || !this.boss) {
                    return { hitPlayer: false, bossName: b.name };
                }
            }
        }

        // Update homing counter-bolts fired from player coin pickups
        for (let i = this.counterBolts.length - 1; i >= 0; i--) {
            const bolt = this.counterBolts[i];
            if (!bolt) continue;
            const dx = b.x - bolt.x;
            const dy = b.y - bolt.y;
            const dist = Math.hypot(dx, dy);
            if (dist < 28) {
                this.counterBolts.splice(i, 1);
                this._damageBoss(bolt.dmg, particles, sound, onBossDamaged, onBossDefeated);
                // _damageBoss clears this.counterBolts & sets this.boss = null on defeat; stop immediately
                if (!this.active || !this.boss) {
                    return { hitPlayer: false, bossName: b.name };
                }
            } else {
                const spd = 560;
                bolt.x += (dx / dist) * spd * dt;
                bolt.y += (dy / dist) * spd * dt;
            }
        }

        // Update boss projectiles & check collision with player
        let hitPlayer = false;
        for (let i = this.projectiles.length - 1; i >= 0; i--) {
            const p = this.projectiles[i];
            p.x += p.vx * dt;
            p.y += p.vy * dt;

            if (p.y > CONFIG.GROUND_Y + 30 || p.x < -40 || p.x > CONFIG.CANVAS_WIDTH + 40) {
                this.projectiles.splice(i, 1);
                continue;
            }

            if (
                playerHitbox.x < p.x + p.radius &&
                playerHitbox.x + playerHitbox.width > p.x - p.radius &&
                playerHitbox.y < p.y + p.radius &&
                playerHitbox.y + playerHitbox.height > p.y - p.radius
            ) {
                if (!energyManager.shieldActive) {
                    hitPlayer = true;
                } else {
                    particles.createExplosion(p.x, p.y, '#38bdf8', 10, 0.8);
                    this.projectiles.splice(i, 1);
                }
            }
        }

        return { hitPlayer, bossName: b.name };
    }

    fireCounterBolt(fromX, fromY) {
        if (!this.active || !this.boss) return;
        this.counterBolts.push({
            x: fromX,
            y: fromY,
            dmg: 18
        });
    }

    _spawnBoss(worldId, sound) {
        const bossCfg = getWorldById(worldId)?.boss || {
            name: 'COSMIC SENTINEL',
            style: 'sentinel',
            accent: '#f43f5e',
            core: '#fb923c',
            projectileSpeed: 350
        };
        const isAbyss = bossCfg.style === 'leviathan';
        this.active = true;
        this.projectiles = [];
        this.telegraphs = [];
        this.counterBolts = [];
        this.boss = {
            name: bossCfg.name,
            isAbyss,
            projectileSpeed: bossCfg.projectileSpeed || 350,
            x: CONFIG.CANVAS_WIDTH / 2,
            y: 84,
            baseY: 84,
            vx: 115,
            hp: 100,
            maxHp: 100,
            age: 0,
            attackTimer: 1.6,
            hitFlash: 0,
            accent: bossCfg.accent,
            core: bossCfg.core
        };
        sound.playLevelUp();
        this.floatingTexts.push(new FloatingText(CONFIG.CANVAS_WIDTH / 2, 145, `⚠ ${this.boss.name}!`, this.boss.accent));
    }

    _triggerTelegraphedAttack(b) {
        // 3 telegraphed lanes with guaranteed dodgeable spacing
        const lanes = 3;
        const margin = 120;
        const usable = CONFIG.CANVAS_WIDTH - margin * 2;
        for (let i = 0; i < lanes; i++) {
            const x = margin + (usable / (lanes - 1)) * i + (Math.random() - 0.5) * 60;
            this.telegraphs.push({
                x: Math.max(70, Math.min(CONFIG.CANVAS_WIDTH - 70, x)),
                timer: 0.95,
                vy: b.projectileSpeed || (b.isAbyss ? 310 : 350),
                vx: (Math.random() - 0.5) * 35,
                radius: 12
            });
        }
    }

    _damageBoss(dmg, particles, sound, onBossDamaged, onBossDefeated) {
        if (!this.active || !this.boss) return;
        const b = this.boss;
        b.hp = Math.max(0, b.hp - dmg);
        b.hitFlash = 0.14;
        particles.createExplosion(b.x, b.y, b.accent, 6, 0.7);
        if (onBossDamaged) onBossDamaged(b);

        if (b.hp <= 0) {
            this.defeatedCount++;
            this.active = false;
            this.projectiles = [];
            this.telegraphs = [];
            this.counterBolts = [];
            this.nextSpawnTime = Math.max(this.nextSpawnTime + 75, (b._lastSurvivalTime || 0) + 75);
            particles.createExplosion(b.x, b.y, b.accent, 42, 1.8);
            sound.playShieldEarned();
            this.floatingTexts.push(new FloatingText(b.x, b.y + 10, 'BOSS DEFEATED! +1500 & 1 💎', '#facc15'));
            this.boss = null;
            if (onBossDefeated) onBossDefeated();
        }
    }

    draw(ctx, perfMode = false) {
        // Floating texts
        for (const ft of this.floatingTexts) {
            ft.draw(ctx);
        }

        if (!this.active || !this.boss) return;
        const b = this.boss;

        // 1. Draw Telegraph Warning Lanes
        for (const t of this.telegraphs) {
            ctx.save();
            ctx.strokeStyle = b.accent;
            ctx.globalAlpha = 0.25 + Math.sin(t.timer * 18) * 0.15;
            ctx.lineWidth = 2;
            ctx.setLineDash([8, 6]);
            ctx.beginPath();
            ctx.moveTo(t.x, b.y + 24);
            ctx.lineTo(t.x, CONFIG.GROUND_Y);
            ctx.stroke();
            ctx.restore();
        }

        // 2. Draw Counter-bolts
        for (const bolt of this.counterBolts) {
            ctx.save();
            ctx.fillStyle = '#facc15';
            ctx.beginPath();
            ctx.arc(bolt.x, bolt.y, 5, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }

        // 3. Draw Boss Projectiles
        for (const p of this.projectiles) {
            ctx.save();
            if (!perfMode && !window.__ssLowPerf) {
                ctx.shadowColor = p.color;
                ctx.shadowBlur = 12;
            }
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.radius * 0.42, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }

        // 4. Draw Boss Entity
        ctx.save();
        ctx.translate(b.x, b.y);
        if (!perfMode && !window.__ssLowPerf) {
            ctx.shadowColor = b.accent;
            ctx.shadowBlur = 18;
        }
        ctx.fillStyle = b.hitFlash > 0 ? '#ffffff' : b.core;
        ctx.strokeStyle = b.accent;
        ctx.lineWidth = 3;

        if (b.isAbyss) {
            // Abyssal Leviathan silhouette (glowing sea creature dome + tentacles)
            ctx.beginPath();
            ctx.ellipse(0, 0, 42, 24, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();

            // Glowing eyes
            ctx.fillStyle = '#fef08a';
            ctx.beginPath();
            ctx.arc(-14, -3, 4, 0, Math.PI * 2);
            ctx.arc(14, -3, 4, 0, Math.PI * 2);
            ctx.fill();

            // Tentacles
            for (let t = -2; t <= 2; t++) {
                ctx.beginPath();
                ctx.moveTo(t * 14, 18);
                ctx.quadraticCurveTo(
                    t * 16 + Math.sin(b.age * 5 + t) * 8,
                    32,
                    t * 12 + Math.cos(b.age * 4 + t) * 10,
                    44
                );
                ctx.stroke();
            }
        } else {
            // Cosmic Sentinel octagon
            ctx.beginPath();
            ctx.moveTo(-44, 0);
            ctx.lineTo(-22, -24);
            ctx.lineTo(22, -24);
            ctx.lineTo(44, 0);
            ctx.lineTo(22, 24);
            ctx.lineTo(-22, 24);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = '#fef08a';
            ctx.beginPath();
            ctx.arc(0, 0, 8, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
    }
}
