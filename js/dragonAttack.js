/* -------------------------------------------------------------
   SHOOTING SKY — CHALLENGE MODE: BITING DRAGON ATTACK SYSTEM
   Exclusive to Challenge Mode ('challenge').
   6 Progressive Stages (never resets difficulty):
     Stage 1 (0-30s):   INITIAL CHALLENGE    — 1 side attack (L or R)
     Stage 2 (30-60s):  INCREASING PRESSURE  — 1 side attack (L or R)
     Stage 3 (60-90s):  OVERHEAD THREAT      — 1 overhead attack (ABOVE)
     Stage 4 (90-120s): DUAL-SIDE ATTACK     — 1 coordinated dual-side attack
     Stage 5 (120-150s):DOUBLE ATTACK WAVES  — 2 dual-side attack waves
     Stage 6 (150s+):   EXTREME CHALLENGE    — escalating combos (L/R/ABOVE/DUAL)
   ------------------------------------------------------------- */

import { CONFIG } from './config.js';
import { FloatingText } from './coins.js';

export const CHALLENGE_STAGES = [
    { level: 1, name: 'INITIAL CHALLENGE',   minSec: 0,   hazardSpeedMult: 1.00, spawnRateMult: 1.00 },
    { level: 2, name: 'INCREASING PRESSURE', minSec: 30,  hazardSpeedMult: 1.10, spawnRateMult: 1.12 },
    { level: 3, name: 'OVERHEAD THREAT',     minSec: 60,  hazardSpeedMult: 1.18, spawnRateMult: 1.22 },
    { level: 4, name: 'DUAL-SIDE ATTACK',    minSec: 90,  hazardSpeedMult: 1.25, spawnRateMult: 1.34 },
    { level: 5, name: 'DOUBLE ATTACK WAVES', minSec: 120, hazardSpeedMult: 1.32, spawnRateMult: 1.46 },
    { level: 6, name: 'EXTREME CHALLENGE',   minSec: 150, hazardSpeedMult: 1.40, spawnRateMult: 1.58 }
];

export class DragonAttackManager {
    constructor() {
        this.reset();
    }

    reset() {
        this.attacks = [];
        this.floatingTexts = [];
        this.stageIndex = 0;
        this.elapsed = 0;
        this.stageJustChanged = false;
        this.nextExtremeAttackAt = 158;
        this.extremeWaveCount = 0;

        const pickSide = () => (Math.random() < 0.5 ? 'LEFT' : 'RIGHT');

        // Guaranteed progressive stage schedule for Stages 1-5
        this.schedule = [
            // Stage 1 (0-30s): exactly 1 side attack
            { time: 11.0,  type: pickSide(), stage: 1, triggered: false },
            // Stage 2 (30-60s): exactly 1 side attack
            { time: 43.0,  type: pickSide(), stage: 2, triggered: false },
            // Stage 3 (60-90s): exactly 1 overhead attack
            { time: 74.0,  type: 'ABOVE',    stage: 3, triggered: false },
            // Stage 4 (90-120s): 1 coordinated dual-side attack
            { time: 104.0, type: 'DUAL',     stage: 4, triggered: false },
            // Stage 5 (120-150s): 2 dual-side attack waves
            { time: 127.0, type: 'DUAL',     stage: 5, triggered: false },
            { time: 141.5, type: 'DUAL',     stage: 5, triggered: false }
        ];
    }

    get currentStage() {
        return CHALLENGE_STAGES[this.stageIndex] || CHALLENGE_STAGES[0];
    }

    getProgressiveMultipliers() {
        const base = this.currentStage;
        if (this.elapsed <= 150) {
            return {
                hazardSpeedMult: base.hazardSpeedMult,
                spawnRateMult: base.spawnRateMult
            };
        }
        // Stage 6 continues scaling gradually in controlled steps, capped for fairness
        const extraSteps = Math.floor((this.elapsed - 150) / 30);
        return {
            hazardSpeedMult: Math.min(1.55, base.hazardSpeedMult + extraSteps * 0.05),
            spawnRateMult: Math.min(1.75, base.spawnRateMult + extraSteps * 0.06)
        };
    }

    update(dt, playerHitbox, sound) {
        this.elapsed += dt;
        this.stageJustChanged = false;

        // Floating notices
        for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
            this.floatingTexts[i].update(dt);
            if (!this.floatingTexts[i].alive) this.floatingTexts.splice(i, 1);
        }

        // Check stage progression (never resets)
        const nextStageIdx = Math.min(CHALLENGE_STAGES.length - 1, Math.floor(this.elapsed / 30));
        if (nextStageIdx > this.stageIndex) {
            this.stageIndex = nextStageIdx;
            this.stageJustChanged = true;
            const st = this.currentStage;
            this.floatingTexts.push(new FloatingText(
                CONFIG.CANVAS_WIDTH / 2,
                118,
                `STAGE ${st.level}: ${st.name}`,
                '#f43f5e'
            ));
        }

        // Trigger scheduled attacks for Stages 1-5 (only when no active wave is blocking)
        const hasActiveWave = this.attacks.some(a => !a.done);
        if (!hasActiveWave) {
            const nextSlot = this.schedule.find(s => !s.triggered && this.elapsed >= s.time);
            if (nextSlot) {
                nextSlot.triggered = true;
                this._spawnWave(nextSlot.type, playerHitbox, sound);
            } else if (this.elapsed >= 150 && this.elapsed >= this.nextExtremeAttackAt) {
                // Stage 6 (150s+): escalating waves combining LEFT, RIGHT, ABOVE, DUAL
                const pool = ['LEFT', 'RIGHT', 'ABOVE', 'DUAL'];
                const pick = pool[Math.floor(Math.random() * pool.length)];
                this._spawnWave(pick, playerHitbox, sound);
                this.extremeWaveCount++;
                const interval = Math.max(7.5, 11.0 - this.extremeWaveCount * 0.5);
                this.nextExtremeAttackAt = this.elapsed + interval;
            }
        }

        // Update active dragon attacks & check jaw hitbox collision
        let hitPlayer = false;
        let hitDir = '';

        for (let i = this.attacks.length - 1; i >= 0; i--) {
            const atk = this.attacks[i];
            atk.timer += dt;

            // Phases: WARN -> LUNGE -> BITE -> RETREAT -> DONE
            if (atk.phase === 'WARN') {
                if (atk.timer >= atk.warnDuration) {
                    atk.phase = 'LUNGE';
                    atk.timer = 0;
                    if (sound && typeof sound.playImpact === 'function') sound.playImpact();
                }
            } else if (atk.phase === 'LUNGE') {
                const p = Math.min(1, atk.timer / atk.lungeDuration);
                const ease = 1 - (1 - p) * (1 - p);
                atk.progress = ease;
                atk.jawOpen = 0.95; // wide open on approach
                if (p >= 1) {
                    atk.phase = 'BITE';
                    atk.timer = 0;
                }
            } else if (atk.phase === 'BITE') {
                const p = Math.min(1, atk.timer / atk.biteDuration);
                atk.progress = 1;
                // Snap jaw shut rapidly then hold slightly
                atk.jawOpen = p < 0.35 ? (1 - p / 0.35) : 0.08;
                if (p >= 1) {
                    atk.phase = 'RETREAT';
                    atk.timer = 0;
                }
            } else if (atk.phase === 'RETREAT') {
                const p = Math.min(1, atk.timer / atk.retreatDuration);
                atk.progress = 1 - p * p;
                atk.jawOpen = 0.25 + p * 0.3;
                if (p >= 1) {
                    atk.done = true;
                }
            }

            // Compute current head position
            atk.x = atk.startX + (atk.targetX - atk.startX) * atk.progress;
            atk.y = atk.startY + (atk.targetY - atk.startY) * atk.progress;

            // Collision check: ONLY the actual jaw/mouth hitbox during LUNGE/BITE, max 1 hit per attack
            if (!atk.hasHit && !hitPlayer && (atk.phase === 'LUNGE' || atk.phase === 'BITE')) {
                const jawHB = this._getJawHitbox(atk);
                if (playerHitbox && this._overlaps(playerHitbox, jawHB)) {
                    atk.hasHit = true;
                    hitPlayer = true;
                    hitDir = atk.dir;
                }
            }

            if (atk.done) {
                this.attacks.splice(i, 1);
            }
        }

        return { hitPlayer, hitDir };
    }

    _spawnWave(type, playerHitbox, sound) {
        if (sound && typeof sound.playNearMiss === 'function') sound.playNearMiss();
        const py = playerHitbox ? (playerHitbox.y + playerHitbox.height / 2) : (CONFIG.GROUND_Y - 40);
        const clampedY = Math.max(260, Math.min(CONFIG.GROUND_Y - 42, py));

        if (type === 'LEFT') {
            this.attacks.push(this._makeAttack('LEFT', clampedY, 340, 1.35));
        } else if (type === 'RIGHT') {
            this.attacks.push(this._makeAttack('RIGHT', clampedY, CONFIG.CANVAS_WIDTH - 340, 1.35));
        } else if (type === 'ABOVE') {
            const px = playerHitbox ? (playerHitbox.x + playerHitbox.width / 2) : (CONFIG.CANVAS_WIDTH / 2);
            const clampedX = Math.max(160, Math.min(CONFIG.CANVAS_WIDTH - 160, px));
            this.attacks.push(this._makeOverheadAttack(clampedX, 1.40));
        } else if (type === 'DUAL') {
            // Coordinated dual-side: leave >= 260px safe central escape corridor (W=1280 -> L<=490, R>=790)
            const targetY = Math.max(300, Math.min(CONFIG.GROUND_Y - 46, clampedY));
            const leftAtk = this._makeAttack('LEFT', targetY, 410, 1.45);
            const rightAtk = this._makeAttack('RIGHT', targetY, CONFIG.CANVAS_WIDTH - 410, 1.62); // slight stagger
            this.attacks.push(leftAtk, rightAtk);
        }
    }

    _makeAttack(dir, y, targetX, warnDuration) {
        const startX = dir === 'LEFT' ? -150 : CONFIG.CANVAS_WIDTH + 150;
        return {
            dir,
            phase: 'WARN',
            timer: 0,
            warnDuration,
            lungeDuration: 0.42,
            biteDuration: 0.36,
            retreatDuration: 0.50,
            startX,
            startY: y,
            targetX,
            targetY: y,
            x: startX,
            y,
            progress: 0,
            jawOpen: 0.9,
            hasHit: false,
            done: false,
            headW: 96,
            headH: 74
        };
    }

    _makeOverheadAttack(x, warnDuration) {
        return {
            dir: 'ABOVE',
            phase: 'WARN',
            timer: 0,
            warnDuration,
            lungeDuration: 0.46,
            biteDuration: 0.36,
            retreatDuration: 0.52,
            startX: x,
            startY: -150,
            targetX: x,
            targetY: CONFIG.GROUND_Y - 120,
            x,
            y: -150,
            progress: 0,
            jawOpen: 0.9,
            hasHit: false,
            done: false,
            headW: 92,
            headH: 96
        };
    }

    _getJawHitbox(atk) {
        // Tight hitbox strictly around the biting mouth/fangs region
        if (atk.dir === 'LEFT') {
            return { x: atk.x - 10, y: atk.y - 26, width: 58, height: 52 };
        }
        if (atk.dir === 'RIGHT') {
            return { x: atk.x - 48, y: atk.y - 26, width: 58, height: 52 };
        }
        // ABOVE
        return { x: atk.x - 28, y: atk.y - 8, width: 56, height: 58 };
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
        for (const ft of this.floatingTexts) {
            ft.draw(ctx);
        }

        for (const atk of this.attacks) {
            if (atk.phase === 'WARN') {
                this._drawWarning(ctx, atk);
            } else {
                this._drawDragonHead(ctx, atk, perfMode);
            }
        }
    }

    _drawWarning(ctx, atk) {
        const pulse = 0.5 + 0.5 * Math.sin(atk.timer * 18);
        ctx.save();
        ctx.globalAlpha = 0.30 + pulse * 0.45;
        ctx.fillStyle = 'rgba(225, 29, 72, 0.28)';
        ctx.strokeStyle = '#fb7185';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([10, 7]);

        if (atk.dir === 'LEFT') {
            const w = atk.targetX + 35;
            ctx.fillRect(0, atk.y - 40, w, 80);
            ctx.strokeRect(0, atk.y - 40, w, 80);
            ctx.setLineDash([]);
            ctx.globalAlpha = 0.95;
            ctx.fillStyle = '#fecdd3';
            ctx.font = 'bold 14px Orbitron, sans-serif';
            ctx.textAlign = 'left';
            ctx.fillText('⚠ DRAGON ATTACK ▶', 24, atk.y + 5);
        } else if (atk.dir === 'RIGHT') {
            const x = atk.targetX - 35;
            ctx.fillRect(x, atk.y - 40, CONFIG.CANVAS_WIDTH - x, 80);
            ctx.strokeRect(x, atk.y - 40, CONFIG.CANVAS_WIDTH - x, 80);
            ctx.setLineDash([]);
            ctx.globalAlpha = 0.95;
            ctx.fillStyle = '#fecdd3';
            ctx.font = 'bold 14px Orbitron, sans-serif';
            ctx.textAlign = 'right';
            ctx.fillText('◀ DRAGON ATTACK ⚠', CONFIG.CANVAS_WIDTH - 24, atk.y + 5);
        } else {
            const h = atk.targetY + 35;
            ctx.fillRect(atk.x - 44, 0, 88, h);
            ctx.strokeRect(atk.x - 44, 0, 88, h);
            ctx.setLineDash([]);
            ctx.globalAlpha = 0.95;
            ctx.fillStyle = '#fecdd3';
            ctx.font = 'bold 13px Orbitron, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('▼ DRAGON ▼', atk.x, 42);
        }
        ctx.restore();
    }

    _drawDragonHead(ctx, atk, perfMode) {
        ctx.save();
        ctx.translate(atk.x, atk.y);
        if (atk.dir === 'RIGHT') ctx.scale(-1, 1);
        else if (atk.dir === 'ABOVE') ctx.rotate(Math.PI / 2);

        const jawAngle = 0.08 + atk.jawOpen * 0.52;

        // Trailing cosmic neck behind the head
        ctx.fillStyle = '#1e0a2b';
        ctx.strokeStyle = '#be123c';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-260, -28);
        ctx.lineTo(-22, -34);
        ctx.lineTo(-22, 32);
        ctx.lineTo(-260, 26);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Spine fins on neck
        ctx.fillStyle = '#9f1239';
        for (let i = 0; i < 4; i++) {
            const fx = -50 - i * 48;
            ctx.beginPath();
            ctx.moveTo(fx - 12, -31);
            ctx.lineTo(fx, -49);
            ctx.lineTo(fx + 10, -31);
            ctx.closePath();
            ctx.fill();
        }

        // Subtle aura (skip shadowBlur on low-perf/mobile)
        if (!perfMode && !window.__ssLowPerf) {
            ctx.shadowColor = '#f43f5e';
            ctx.shadowBlur = 18;
        }

        // Lower jaw (animated)
        ctx.save();
        ctx.translate(-8, 6);
        ctx.rotate(jawAngle);
        ctx.fillStyle = '#2d0b24';
        ctx.strokeStyle = '#fb7185';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(58, 4);
        ctx.lineTo(50, 20);
        ctx.lineTo(-6, 18);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Lower sharp teeth
        ctx.fillStyle = '#fef2f2';
        for (let t = 0; t < 4; t++) {
            const tx = 10 + t * 12;
            ctx.beginPath();
            ctx.moveTo(tx - 4, 2);
            ctx.lineTo(tx, -11);
            ctx.lineTo(tx + 4, 2);
            ctx.closePath();
            ctx.fill();
        }
        ctx.restore();

        // Upper skull & snout (animated slightly upward)
        ctx.save();
        ctx.translate(-8, -2);
        ctx.rotate(-jawAngle * 0.48);
        ctx.fillStyle = '#3b0724';
        ctx.strokeStyle = '#f43f5e';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(-26, -30);
        ctx.lineTo(24, -28);
        ctx.lineTo(62, -6);
        ctx.lineTo(54, 8);
        ctx.lineTo(-10, 6);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Swept cosmic horns
        ctx.fillStyle = '#09020e';
        ctx.strokeStyle = '#e11d48';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(-16, -28);
        ctx.lineTo(-46, -54);
        ctx.lineTo(-6, -32);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Upper sharp fangs
        ctx.fillStyle = '#fef2f2';
        for (let t = 0; t < 4; t++) {
            const tx = 12 + t * 12;
            ctx.beginPath();
            ctx.moveTo(tx - 4, 5);
            ctx.lineTo(tx, 19);
            ctx.lineTo(tx + 4, 5);
            ctx.closePath();
            ctx.fill();
        }

        // Glowing eye
        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.ellipse(12, -14, 7, 4.5, -0.15, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#09020e';
        ctx.beginPath();
        ctx.ellipse(13, -14, 2, 4, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();
        ctx.restore();
    }
}
