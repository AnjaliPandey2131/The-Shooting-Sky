/* -------------------------------------------------------------
   SHOOTING SKY — COSMIC WORMHOLE SYSTEM
   Exclusive to Time Attack Space Expedition (120s & 60s).
   4 Portal Types:
     - BLUE:   Energy Recovery (+20% Energy)
     - VIOLET: Bonus Reward (+250 Score + Exploration Combo)
     - GOLDEN: Rare Reward (Rare Coins / Bonus XP / Energy Capsule / Gem)
     - RED:    Unstable Portal (Warning + Gravity Pull + Danger Zone Teleport)
   ------------------------------------------------------------- */

import { CONFIG } from './config.js';
import { FloatingText } from './coins.js';

export const WORMHOLE_TYPES = {
    BLUE: {
        id: 'BLUE',
        name: 'BLUE ENERGY WORMHOLE',
        core: '#020617',
        primary: '#38bdf8',
        secondary: '#0ea5e9',
        accent: '#e0f2fe',
        banner: 'ENERGY RESTORED +20%'
    },
    VIOLET: {
        id: 'VIOLET',
        name: 'VIOLET BONUS WORMHOLE',
        core: '#13072e',
        primary: '#c084fc',
        secondary: '#9333ea',
        accent: '#f5d0fe',
        banner: 'COSMIC BONUS +250'
    },
    GOLDEN: {
        id: 'GOLDEN',
        name: 'GOLDEN RARE WORMHOLE',
        core: '#1c1202',
        primary: '#facc15',
        secondary: '#f59e0b',
        accent: '#fef9c3',
        banner: 'RARE COSMIC REWARD DISCOVERED!'
    },
    RED: {
        id: 'RED',
        name: 'RED UNSTABLE WORMHOLE',
        core: '#050102',
        primary: '#f43f5e',
        secondary: '#dc2626',
        accent: '#fecdd3',
        banner: 'WARNING: UNSTABLE WORMHOLE DETECTED'
    }
};

export class WormholeManager {
    constructor() {
        this.reset('time_attack_120');
    }

    reset(modeId = 'time_attack_120') {
        this.modeId = modeId;
        this.isHard = modeId === 'time_attack_60';
        this.portals = [];
        this.discoveredTypes = new Set();
        this.enteredCount = 0;
        this.spawnedTypes = [];
        this.violetCombo = 0;
        this.transition = null; // { portal, stage, timer, duration, rewardApplied, tunnelStars }
        this.outcomePopup = null; // { badge, title, subtitle, color, accent, timer, duration }
        this.pullActiveDef = null;
        this.floatingTexts = [];

        if (this.isHard) {
            // 60s Hard Mode: Exactly TWO Red Unstable Wormholes (early + later)
            this.schedule = [
                { time: 8.0,  typeId: 'RED', spawned: false },
                { time: 32.0, typeId: 'RED', spawned: false }
            ];
        } else {
            // 120s Moderate Mode: Exactly ONE mandatory RED + ONE random [BLUE | VIOLET | GOLDEN]
            const rewardPool = ['BLUE', 'VIOLET', 'GOLDEN'];
            const extraType = rewardPool[Math.floor(Math.random() * rewardPool.length)];
            const redFirst = Math.random() < 0.5;
            this.schedule = [
                { time: 16.0, typeId: redFirst ? 'RED' : extraType, spawned: false },
                { time: 62.0, typeId: redFirst ? extraType : 'RED', spawned: false }
            ];
        }
    }

    isTransitioning() {
        return Boolean(this.transition);
    }

    getDiscoveryText() {
        if (this.isHard) {
            return `RED PORTALS: ${this.enteredCount}/2`;
        }
        return `PORTAL DISCOVERY: ${this.enteredCount}/2`;
    }

    getDebugDiagnostics() {
        return {
            modeId: this.modeId,
            requiredCount: this.schedule.length,
            schedule: this.schedule.map(s => ({ ...s })),
            spawnedTypes: [...this.spawnedTypes],
            activePortals: this.portals.map(p => ({ type: p.def.id, x: Math.round(p.x), y: Math.round(p.y), warning: p.warningTimer > 0 })),
            enteredCount: this.enteredCount
        };
    }

    showOutcomePopup({ badge, title, subtitle, color, accent, duration = 3.2 }) {
        this.outcomePopup = {
            badge,
            title,
            subtitle,
            color: color || '#38bdf8',
            accent: accent || '#e0f2fe',
            timer: duration,
            duration
        };
    }

    update(dt, rocket, sound, onPortalOutcome, activeTime = 0) {
        if (this.outcomePopup) {
            this.outcomePopup.timer -= dt;
            if (this.outcomePopup.timer <= 0) {
                this.outcomePopup = null;
            }
        }
        this.pullActiveDef = null;
        for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
            this.floatingTexts[i].update(dt);
            if (!this.floatingTexts[i].alive) this.floatingTexts.splice(i, 1);
        }

        // ── 1. Handle Active 3-Stage Cinematic Portal Transition ───────────────
        if (this.transition) {
            const tr = this.transition;
            tr.timer += dt;

            // Stage 1: Approach (0.0 - 0.35s)
            // Stage 2: Entry / Absorption (0.35 - 0.75s)
            // Stage 3: Cosmic Tunnel (0.75 - 1.85s)
            if (tr.timer < 0.35) tr.stage = 1;
            else if (tr.timer < 0.75) tr.stage = 2;
            else tr.stage = 3;

            // Pull rocket smoothly into portal center during stages 1 & 2
            if (tr.stage <= 2) {
                rocket.x += (tr.portal.x - rocket.x) * Math.min(1, dt * 8);
                rocket.y += (tr.portal.y - rocket.y) * Math.min(1, dt * 8);
            }

            // Update tunnel warp stars during stage 3
            if (tr.stage === 3) {
                for (const s of tr.tunnelStars) {
                    s.dist += s.speed * dt;
                    if (s.dist > 520) {
                        s.dist = 12 + Math.random() * 25;
                        s.angle = Math.random() * Math.PI * 2;
                    }
                }
            }

            if (tr.timer >= tr.duration) {
                if (!tr.rewardApplied) {
                    tr.rewardApplied = true;
                    const def = tr.portal.def;
                    this.discoveredTypes.add(def.id);
                    this.enteredCount++;
                    if (onPortalOutcome) {
                        onPortalOutcome(def, this);
                    }
                }
                this.transition = null;
            }
            return { pullVx: 0, pullVy: 0 };
        }

        // ── 2. Guaranteed Run-Specific Spawn Schedule ─────────────────────────
        if (this.portals.length === 0) {
            const nextSlot = this.schedule.find(s => !s.spawned && activeTime >= s.time);
            if (nextSlot) {
                const ok = this._spawnPortal(nextSlot.typeId, rocket, sound);
                if (ok) {
                    nextSlot.spawned = true;
                    this.spawnedTypes.push(nextSlot.typeId);
                }
            }
        }

        // ── 3. Update Active Portals, Attraction & Collapse ───────────────────
        let pullVx = 0;
        let pullVy = 0;

        for (let i = this.portals.length - 1; i >= 0; i--) {
            const p = this.portals[i];
            p.age += dt;

            // Warning phase before portal stabilizes
            if (p.warningTimer > 0) {
                p.warningTimer = Math.max(0, p.warningTimer - dt);
                continue;
            }

            // Collapse phase at end of lifetime (never kills player)
            const remainingLife = p.lifetime - p.age;
            if (remainingLife <= 0) {
                this.portals.splice(i, 1);
                continue;
            }

            const isCollapsing = remainingLife < 1.8;
            p.scale = isCollapsing ? Math.max(0.08, remainingLife / 1.8) : Math.min(1, (p.age - p.warningDuration) * 2.5);

            // Drift gently
            p.y += p.vy * dt;
            if (p.y > CONFIG.CANVAS_HEIGHT - 120) {
                p.vy = -Math.abs(p.vy);
            } else if (p.y < 105) {
                p.vy = Math.abs(p.vy);
            }

            // Distance to rocket
            const dx = p.x - rocket.x;
            const dy = p.y - rocket.y;
            const dist = Math.hypot(dx, dy);

            // Portal influence & gravitational attraction
            const inInfluence = dist < p.influenceRadius && !isCollapsing;
            const rotBoost = inInfluence ? 2.4 : 1.0;
            p.rot += dt * p.baseRotSpeed * rotBoost;

            // Update inward particles
            for (const pt of p.particles) {
                pt.r -= (inInfluence ? 68 : 34) * dt;
                pt.ang += (inInfluence ? 3.2 : 1.8) * dt;
                if (pt.r <= 4) {
                    pt.r = p.radius * (1.2 + Math.random() * 0.9);
                    pt.ang = Math.random() * Math.PI * 2;
                }
            }

            if (inInfluence && dist > 1) {
                this.pullActiveDef = p.def;
                if (p.def.id === 'RED' && !p.warnedApproach) {
                    p.warnedApproach = true;
                    this.floatingTexts.push(new FloatingText(p.x, Math.max(60, p.y - p.radius - 16), '⚠ GRAVITY PULL! STEER AWAY!', '#fda4af'));
                }
                const strength = (1 - dist / p.influenceRadius);
                const force = p.pullForce * (0.55 + strength * 0.95);
                pullVx += (dx / dist) * force;
                pullVy += (dy / dist) * force;
            }

            // Entry check (cannot enter once collapsing or already consumed)
            if (!isCollapsing && !p.consumed && dist < p.entryRadius) {
                p.consumed = true;
                this.portals.splice(i, 1);
                this._startTransition(p, sound);
                break;
            }
        }

        return { pullVx, pullVy };
    }

    _spawnPortal(typeId, rocket, sound) {
        const def = WORMHOLE_TYPES[typeId] || WORMHOLE_TYPES.RED;
        const warningDuration = typeId === 'RED' ? (this.isHard ? 1.0 : 1.4) : 0.8;

        // Pick a dramatic, clearly visible position spanning 1/3 - 1/2 of the screen
        let x = CONFIG.CANVAS_WIDTH / 2;
        let y = 215;
        for (let attempt = 0; attempt < 8; attempt++) {
            const cx = 200 + Math.random() * (CONFIG.CANVAS_WIDTH - 400);
            const cy = 175 + Math.random() * (CONFIG.CANVAS_HEIGHT - 365);
            if (!rocket || Math.hypot(cx - rocket.x, cy - rocket.y) >= 135) {
                x = cx;
                y = cy;
                break;
            }
        }

        const portal = {
            def,
            x,
            y,
            vy: (Math.random() < 0.5 ? 1 : -1) * 14,
            radius: typeId === 'GOLDEN' ? 90 : 96,
            entryRadius: 52,
            influenceRadius: typeId === 'RED' ? (this.isHard ? 440 : 390) : 360,
            pullForce: typeId === 'RED' ? (this.isHard ? 215 : 175) : 125,
            baseRotSpeed: typeId === 'RED' ? 2.8 : 1.85,
            rot: 0,
            age: 0,
            warningDuration,
            warningTimer: warningDuration,
            lifetime: this.isHard ? 14.0 : 19.0,
            scale: 1,
            consumed: false,
            warnedApproach: false,
            particles: Array.from({ length: 36 }, () => ({
                r: 22 + Math.random() * 145,
                ang: Math.random() * Math.PI * 2,
                size: 1.8 + Math.random() * 2.8
            }))
        };

        this.portals.push(portal);
        if (typeId === 'RED') {
            sound.playNearMiss();
            this.floatingTexts.push(new FloatingText(CONFIG.CANVAS_WIDTH / 2, 108, def.banner, def.primary));
        } else {
            sound.playCoin(2);
            this.floatingTexts.push(new FloatingText(CONFIG.CANVAS_WIDTH / 2, 108, `${def.name} DETECTED!`, def.primary));
        }
        return true;
    }

    _startTransition(portal, sound) {
        sound.playLevelUp();
        this.transition = {
            portal,
            stage: 1,
            timer: 0,
            duration: 1.85,
            rewardApplied: false,
            tunnelStars: Array.from({ length: 44 }, () => ({
                angle: Math.random() * Math.PI * 2,
                dist: 12 + Math.random() * 260,
                speed: 360 + Math.random() * 320
            }))
        };
    }

    draw(ctx, perfMode = false) {
        // Draw floating portal announcements
        for (const ft of this.floatingTexts) {
            ft.draw(ctx);
        }

        // Draw active portals
        for (const p of this.portals) {
            this._drawPortal(ctx, p, perfMode);
        }

        // Draw 3-stage cinematic transition overlay
        if (this.transition) {
            this._drawTransition(ctx, this.transition, perfMode);
        }

        // Draw gravity pull active indicator pill at bottom-above-energy
        if (this.pullActiveDef && !this.transition && !this.outcomePopup) {
            const d = this.pullActiveDef;
            ctx.save();
            const pw = 290;
            const ph = 26;
            const px = (CONFIG.CANVAS_WIDTH - pw) / 2;
            const py = CONFIG.CANVAS_HEIGHT - 96;
            ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
            ctx.strokeStyle = d.primary;
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.roundRect(px, py, pw, ph, 999);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = d.accent;
            ctx.font = 'bold 10px Orbitron, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(
                d.id === 'RED' ? '⚠ RED VORTEX PULL — STEER AWAY!' : `✦ ${d.id} PORTAL PULL ACTIVE`,
                CONFIG.CANVAS_WIDTH / 2,
                py + ph / 2
            );
            ctx.restore();
        }

        // Draw prominent Outcome Pop-Up Card so player clearly knows what happened
        if (this.outcomePopup) {
            this._drawOutcomePopup(ctx, this.outcomePopup);
        }
    }

    _drawOutcomePopup(ctx, pop) {
        const W = CONFIG.CANVAS_WIDTH;
        const H = CONFIG.CANVAS_HEIGHT;
        const fade = pop.timer < 0.45 ? Math.max(0, pop.timer / 0.45) : 1;
        const cardW = Math.min(460, W - 40);
        const cardH = 104;
        const x = (W - cardW) / 2;
        const y = H * 0.34 - cardH / 2;

        ctx.save();
        ctx.globalAlpha = fade;
        ctx.fillStyle = 'rgba(8, 12, 28, 0.90)';
        ctx.strokeStyle = pop.color;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.roundRect(x, y, cardW, cardH, 14);
        ctx.fill();
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.fillStyle = pop.color;
        ctx.font = 'bold 10px Orbitron, sans-serif';
        ctx.fillText(pop.badge, W / 2, y + 24);

        ctx.fillStyle = '#f8fafc';
        ctx.font = '900 18px Orbitron, sans-serif';
        ctx.fillText(pop.title, W / 2, y + 54);

        ctx.fillStyle = pop.accent;
        ctx.font = '600 12px Outfit, sans-serif';
        ctx.fillText(pop.subtitle, W / 2, y + 80);
        ctx.restore();
    }

    _drawPortal(ctx, p, perfMode) {
        const def = p.def;
        ctx.save();
        ctx.translate(p.x, p.y);

        // Warning telegraph before portal opens
        if (p.warningTimer > 0) {
            const pulse = 0.5 + 0.5 * Math.sin(p.age * 16);
            ctx.strokeStyle = def.primary;
            ctx.globalAlpha = 0.45 + pulse * 0.4;
            ctx.lineWidth = 2;
            ctx.setLineDash([6, 6]);
            ctx.beginPath();
            ctx.arc(0, 0, p.radius * 1.15, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.font = 'bold 10px Orbitron, sans-serif';
            ctx.fillStyle = def.accent;
            ctx.textAlign = 'center';
            ctx.fillText(def.id === 'RED' ? '⚠ UNSTABLE' : 'WORMHOLE', 0, -p.radius - 10);
            ctx.restore();
            return;
        }

        ctx.scale(p.scale, p.scale);

        // Subtle gravitational distortion influence rings
        ctx.globalAlpha = 0.22;
        ctx.strokeStyle = def.primary;
        ctx.lineWidth = 1.6;
        ctx.setLineDash([10, 8]);
        ctx.beginPath();
        ctx.arc(0, 0, p.influenceRadius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 0.10;
        ctx.beginPath();
        ctx.arc(0, 0, p.influenceRadius * 0.68, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;

        // Outer nebula glow (huge 1/3 - 1/2 screen visual presence)
        const outerGrad = ctx.createRadialGradient(0, 0, p.radius * 0.2, 0, 0, p.radius * 1.9);
        outerGrad.addColorStop(0, def.core);
        outerGrad.addColorStop(0.45, `${def.secondary}77`);
        outerGrad.addColorStop(0.75, `${def.primary}28`);
        outerGrad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = outerGrad;
        ctx.beginPath();
        ctx.arc(0, 0, p.radius * 1.9, 0, Math.PI * 2);
        ctx.fill();

        // Swirling speed-streak particles moving toward center
        for (const pt of p.particles) {
            const x1 = Math.cos(pt.ang) * pt.r;
            const y1 = Math.sin(pt.ang) * pt.r;
            const x2 = Math.cos(pt.ang + 0.16) * (pt.r + 12);
            const y2 = Math.sin(pt.ang + 0.16) * (pt.r + 12);
            ctx.strokeStyle = def.accent;
            ctx.lineWidth = pt.size * 0.85;
            ctx.globalAlpha = 0.72;
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();
        }
        ctx.globalAlpha = 1;

        // Rotating concentric vortex rings (inspired by reference images)
        if (!perfMode) {
            ctx.shadowColor = def.primary;
            ctx.shadowBlur = 24;
        }

        for (let ring = 0; ring < 6; ring++) {
            ctx.save();
            ctx.rotate(p.rot * (ring % 2 === 0 ? 1 : -1.25) + ring * 0.9);
            ctx.strokeStyle = ring % 3 === 0 ? def.accent : (ring % 3 === 1 ? def.primary : def.secondary);
            ctx.lineWidth = Math.max(1.4, 4.2 - ring * 0.45);
            const rx = p.radius * (1.22 - ring * 0.13);
            const ry = def.id === 'RED' ? rx * 0.78 : rx * (0.86 + ring * 0.02);
            ctx.beginPath();
            ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 1.74);
            ctx.stroke();
            ctx.restore();
        }

        // Red Unstable electrical lightning discharges around outer rim
        if (def.id === 'RED') {
            ctx.strokeStyle = '#fda4af';
            ctx.lineWidth = 2.1;
            for (let b = 0; b < 8; b++) {
                const a = p.rot * 2.2 + (b * Math.PI) / 4;
                ctx.beginPath();
                ctx.moveTo(Math.cos(a) * p.radius * 0.65, Math.sin(a) * p.radius * 0.65);
                ctx.lineTo(Math.cos(a + 0.18) * p.radius * 1.08, Math.sin(a + 0.18) * p.radius * 1.08);
                ctx.lineTo(Math.cos(a - 0.12) * p.radius * 1.48, Math.sin(a - 0.12) * p.radius * 1.48);
                ctx.stroke();
            }
        }

        // Dark event-horizon core
        ctx.shadowBlur = 0;
        ctx.fillStyle = def.core;
        ctx.beginPath();
        ctx.arc(0, 0, p.radius * 0.44, 0, Math.PI * 2);
        ctx.fill();

        // Violet/Blue pinwheel flare inside core
        if (def.id === 'VIOLET' || def.id === 'GOLDEN') {
            ctx.save();
            ctx.rotate(-p.rot * 1.8);
            ctx.fillStyle = `${def.primary}66`;
            ctx.beginPath();
            ctx.ellipse(0, 0, p.radius * 0.36, p.radius * 0.12, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }

        ctx.restore();
    }

    _drawTransition(ctx, tr, perfMode) {
        const W = CONFIG.CANVAS_WIDTH;
        const H = CONFIG.CANVAS_HEIGHT;
        const def = tr.portal.def;

        if (tr.stage <= 2) {
            // Stage 1 & 2: Portal expands & absorbs rocket
            const pScale = tr.stage === 1 ? 1.25 : 1.7;
            ctx.save();
            ctx.translate(tr.portal.x, tr.portal.y);
            ctx.scale(pScale, pScale);
            this._drawPortal(ctx, { ...tr.portal, x: 0, y: 0, scale: 1, warningTimer: 0 }, perfMode);
            ctx.restore();
            return;
        }

        // Stage 3: Full-screen Cosmic Tunnel Animation
        const cx = W / 2;
        const cy = H / 2;
        ctx.save();
        ctx.fillStyle = def.core;
        ctx.fillRect(0, 0, W, H);

        // Concentric glowing tunnel rings zooming past
        const t = tr.timer - 0.75;
        for (let i = 0; i < 6; i++) {
            const phase = ((t * 2.2 + i / 6) % 1);
            const r = 24 + phase * Math.max(W, H) * 0.65;
            ctx.globalAlpha = (1 - phase) * 0.75;
            ctx.strokeStyle = i % 2 === 0 ? def.primary : def.accent;
            ctx.lineWidth = 2 + phase * 6;
            ctx.beginPath();
            ctx.arc(cx, cy, r, 0, Math.PI * 2);
            ctx.stroke();
        }

        // Stretching warp stars
        ctx.globalAlpha = 0.9;
        ctx.strokeStyle = def.accent;
        ctx.lineWidth = 2;
        for (const s of tr.tunnelStars) {
            const x1 = cx + Math.cos(s.angle) * s.dist;
            const y1 = cy + Math.sin(s.angle) * s.dist;
            const x2 = cx + Math.cos(s.angle) * (s.dist + 28);
            const y2 = cy + Math.sin(s.angle) * (s.dist + 28);
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();
        }

        ctx.font = 'bold 14px Orbitron, sans-serif';
        ctx.fillStyle = def.accent;
        ctx.textAlign = 'center';
        ctx.fillText(`ENTERING ${def.name}...`, cx, cy);
        ctx.restore();
    }
}
