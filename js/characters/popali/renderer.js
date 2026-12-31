/* -------------------------------------------------------------
   SHOOTING SKY — Popali Character & Speech Cloud Renderer
   Renders the extracted transparent-background Popali expression
   PNGs with a magical celestial entrance, subtle angelic aura,
   floating motion, cyan/gold particles, and translucent cloud
   speech bubble.

   Strictly non-blocking (never pauses game or intercepts input).
   Respects reduced-motion & low-perf flags.
   Balanced ctx.save()/ctx.restore() guaranteed.
   ------------------------------------------------------------- */

import { CONFIG } from '../../config.js';
import { POPALI_EXPRESSIONS } from './dialogue.js';

const PORTRAIT_MAX_H = 122; // Elegant upper-sky scale without obscuring gameplay
const MAX_SPARKLES = 22;

function _wrapLines(ctx, text, maxWidth) {
    if (!text) return [];
    const words = text.split(' ');
    const lines = [];
    let current = '';
    for (const w of words) {
        const candidate = current ? `${current} ${w}` : w;
        if (ctx.measureText(candidate).width <= maxWidth) {
            current = candidate;
        } else {
            if (current) lines.push(current);
            current = w;
        }
    }
    if (current) lines.push(current);
    return lines.slice(0, 3);
}

function _drawFourPointStar(ctx, x, y, outerR, color, alpha) {
    if (alpha <= 0.01) return;
    const innerR = outerR * 0.34;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
        const r = i % 2 === 0 ? outerR : innerR;
        const a = (i * Math.PI) / 4;
        const sx = x + Math.cos(a) * r;
        const sy = y + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
}

export class PopaliRenderer {
    constructor() {
        this._images = new Map();
        this._preloaded = false;
        // Pre-allocated particle pool (zero GC churn per frame)
        this._sparkles = new Array(MAX_SPARKLES);
        for (let i = 0; i < MAX_SPARKLES; i++) {
            this._sparkles[i] = { active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1, r: 2, gold: i % 2 === 0 };
        }
        this._spawnAccum = 0;
    }

    /** Lazy-loads all 14 extracted transparent expression PNGs once in browser environments. */
    preload() {
        if (this._preloaded || typeof Image === 'undefined') return;
        this._preloaded = true;
        for (const [key, src] of Object.entries(POPALI_EXPRESSIONS)) {
            const img = new Image();
            img.decoding = 'async';
            img.src = src;
            this._images.set(key, img);
        }
    }

    reset() {
        this._spawnAccum = 0;
        for (const p of this._sparkles) p.active = false;
    }

    _spawnSparkle(cx, cy, spreadX = 68, spreadY = 56, rising = true) {
        for (const p of this._sparkles) {
            if (!p.active) {
                p.active = true;
                p.x = cx + (Math.random() - 0.5) * spreadX * 2;
                p.y = cy + (Math.random() - 0.5) * spreadY * 1.4;
                p.vx = (Math.random() - 0.5) * 26;
                p.vy = rising ? -(18 + Math.random() * 34) : (Math.random() - 0.5) * 22;
                p.life = 0;
                p.maxLife = 0.55 + Math.random() * 0.6;
                p.r = 2.0 + Math.random() * 3.0;
                p.gold = Math.random() < 0.42;
                return;
            }
        }
    }

    _updateSparkles(dt, snap, reducedMotion) {
        for (const p of this._sparkles) {
            if (!p.active) continue;
            p.life += dt;
            if (p.life >= p.maxLife) {
                p.active = false;
                continue;
            }
            p.x += p.vx * dt;
            p.y += p.vy * dt;
        }

        if (!snap.visible || !snap.slot || reducedMotion) return;
        const rate = snap.phase === 'particles' ? 18 : snap.phase === 'exit' ? 20 : snap.phase === 'materialize' ? 14 : 5;
        this._spawnAccum += dt * rate;
        while (this._spawnAccum >= 1) {
            this._spawnAccum -= 1;
            const spread = snap.phase === 'particles' ? 46 : 66;
            this._spawnSparkle(snap.slot.x, snap.slot.y + snap.yOffset, spread, 52, true);
        }
    }

    draw(ctx, snap, options = {}) {
        const dt = Number.isFinite(options.dt) ? options.dt : 1 / 60;
        const lowPerf = Boolean(options.lowPerf);
        const reducedMotion = Boolean(options.reducedMotion);

        this._updateSparkles(dt, snap, reducedMotion);

        const anySparkle = this._sparkles.some((p) => p.active);
        if (!snap || (!snap.visible && !anySparkle)) return;

        ctx.save();
        try {
            // 1. Always render trailing sparkles smoothly even right after fade-out
            for (const p of this._sparkles) {
                if (!p.active) continue;
                const progress = p.life / p.maxLife;
                const a = Math.sin(progress * Math.PI) * 0.9;
                const color = p.gold ? '#fde68a' : '#7dd3fc';
                _drawFourPointStar(ctx, p.x, p.y, p.r * (1.2 - progress * 0.4), color, a);
            }

            if (!snap.visible || !snap.slot) return;

            const bob = reducedMotion ? 0 : Math.sin(snap.time * 2.5) * 4.5;
            const cx = snap.slot.x;
            const cy = snap.slot.y + snap.yOffset + bob;
            const glowCol = snap.profile?.glowColor || '#fde047';
            const accentCol = snap.profile?.accentColor || '#38bdf8';

            // 2. Soft celestial circular glow & delicate halo aura
            if (snap.glowAlpha > 0.01) {
                const rad = 76 * (0.85 + 0.15 * snap.scale);
                const g = ctx.createRadialGradient(cx, cy, 8, cx, cy, rad);
                g.addColorStop(0, `rgba(125, 211, 252, ${0.32 * snap.glowAlpha})`);
                g.addColorStop(0.55, `rgba(253, 224, 71, ${0.12 * snap.glowAlpha})`);
                g.addColorStop(1, 'rgba(14, 30, 64, 0)');
                ctx.fillStyle = g;
                ctx.beginPath();
                ctx.arc(cx, cy, rad, 0, Math.PI * 2);
                ctx.fill();
            }

            // 3. Subtle ethereal wing-like light energy glow (complements Popali without doubling her painted halo)
            if (snap.haloAlpha > 0.02) {
                ctx.save();
                ctx.translate(cx, cy + 4);
                for (const dir of [-1, 1]) {
                    const wg = ctx.createRadialGradient(dir * 38, -2, 4, dir * 56, 2, 54);
                    wg.addColorStop(0, `rgba(186, 230, 253, ${0.26 * snap.haloAlpha})`);
                    wg.addColorStop(0.55, `rgba(125, 211, 252, ${0.10 * snap.haloAlpha})`);
                    wg.addColorStop(1, 'rgba(56, 189, 248, 0)');
                    ctx.fillStyle = wg;
                    ctx.beginPath();
                    ctx.moveTo(dir * 16, 4);
                    ctx.quadraticCurveTo(dir * 66, -28, dir * 88, -2);
                    ctx.quadraticCurveTo(dir * 62, 16, dir * 20, 24);
                    ctx.closePath();
                    ctx.fill();
                }

                // Soft outer celestial ring aura (subtle golden shimmer framing her silhouette)
                ctx.globalAlpha = snap.haloAlpha * 0.34;
                ctx.strokeStyle = glowCol;
                ctx.lineWidth = 1.4;
                ctx.beginPath();
                ctx.arc(0, -2, 66 * snap.scale, Math.PI * 1.18, Math.PI * 1.82);
                ctx.stroke();
                ctx.restore();
            }

            // 4. Popali extracted transparent portrait sprite
            if (snap.alpha > 0.01) {
                const img = this._images.get(snap.expression);
                ctx.save();
                ctx.translate(cx, cy);
                ctx.scale(snap.scale, snap.scale);
                ctx.globalAlpha = snap.alpha;

                if (img && img.complete && img.naturalWidth > 0) {
                    const aspect = img.naturalWidth / img.naturalHeight;
                    const drawH = PORTRAIT_MAX_H;
                    const drawW = drawH * aspect;
                    if (!lowPerf) {
                        ctx.shadowColor = accentCol;
                        ctx.shadowBlur = 16;
                    }
                    ctx.drawImage(img, -drawW * 0.5, -drawH * 0.54, drawW, drawH);
                } else {
                    // Brief soft celestial orb placeholder strictly while image finishes decoding
                    const orb = ctx.createRadialGradient(0, -6, 6, 0, -6, 36);
                    orb.addColorStop(0, 'rgba(224, 242, 254, 0.92)');
                    orb.addColorStop(0.6, 'rgba(56, 189, 248, 0.45)');
                    orb.addColorStop(1, 'rgba(56, 189, 248, 0)');
                    ctx.fillStyle = orb;
                    ctx.beginPath();
                    ctx.arc(0, -6, 36, 0, Math.PI * 2);
                    ctx.fill();
                }

                ctx.restore();
            }

            // 5. Floating translucent midnight-blue speech cloud
            if (snap.cloudAlpha > 0.01 && snap.message) {
                this._drawSpeechCloud(ctx, cx, cy, snap, lowPerf);
            }
        } finally {
            ctx.restore();
        }
    }

    _drawSpeechCloud(ctx, cx, cy, snap, lowPerf) {
        const side = snap.slot.cloudSide || 'right';
        const maxTextW = 228;
        const padX = 16;
        const padY = 11;
        const lineH = 19;

        ctx.save();
        ctx.font = '600 13.5px "Outfit", "Instrument Sans", sans-serif';
        const fullLines = _wrapLines(ctx, snap.message, maxTextW);
        const visibleLines = _wrapLines(ctx, snap.revealedText, maxTextW);

        let textW = 0;
        for (const line of fullLines) {
            textW = Math.max(textW, ctx.measureText(line).width);
        }
        const bubbleW = Math.max(118, Math.min(272, textW + padX * 2));
        const bubbleH = Math.max(40, fullLines.length * lineH + padY * 2);

        let bx;
        let by;
        if (side === 'right') {
            bx = cx + 70;
            by = cy - bubbleH * 0.5 + 2;
        } else if (side === 'left') {
            bx = cx - 70 - bubbleW;
            by = cy - bubbleH * 0.5 + 2;
        } else {
            bx = cx - bubbleW * 0.5;
            by = cy + 62;
        }

        // Clamp strictly within safe canvas bounds
        bx = Math.max(14, Math.min(CONFIG.CANVAS_WIDTH - bubbleW - 14, bx));
        by = Math.max(92, Math.min(CONFIG.GROUND_Y - bubbleH - 120, by));

        ctx.globalAlpha = snap.cloudAlpha;

        if (!lowPerf) {
            ctx.shadowColor = 'rgba(56, 189, 248, 0.45)';
            ctx.shadowBlur = 14;
        }

        // Cloud-like rounded container
        const r = 18;
        const bgGrad = ctx.createLinearGradient(bx, by, bx, by + bubbleH);
        bgGrad.addColorStop(0, 'rgba(10, 22, 52, 0.90)');
        bgGrad.addColorStop(1, 'rgba(6, 14, 34, 0.88)');
        ctx.fillStyle = bgGrad;
        ctx.beginPath();
        ctx.roundRect(bx, by, bubbleW, bubbleH, r);
        ctx.fill();

        // Soft cyan outline
        ctx.shadowBlur = 0;
        ctx.strokeStyle = 'rgba(125, 211, 252, 0.82)';
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Tiny floating cloud dots pointing gently toward Popali
        ctx.fillStyle = 'rgba(125, 211, 252, 0.72)';
        if (side === 'right') {
            ctx.beginPath(); ctx.arc(bx - 8, by + bubbleH * 0.52, 4, 0, Math.PI * 2); ctx.fill();
            ctx.beginPath(); ctx.arc(bx - 16, by + bubbleH * 0.48, 2.5, 0, Math.PI * 2); ctx.fill();
        } else if (side === 'left') {
            ctx.beginPath(); ctx.arc(bx + bubbleW + 8, by + bubbleH * 0.52, 4, 0, Math.PI * 2); ctx.fill();
            ctx.beginPath(); ctx.arc(bx + bubbleW + 16, by + bubbleH * 0.48, 2.5, 0, Math.PI * 2); ctx.fill();
        } else {
            ctx.beginPath(); ctx.arc(cx, by - 7, 4, 0, Math.PI * 2); ctx.fill();
        }

        // Delicate golden sparkle highlight on upper cloud corner
        _drawFourPointStar(ctx, bx + bubbleW - 10, by + 3, 5.5, '#fde047', snap.cloudAlpha * 0.92);

        // Nameplate tag (tiny, non-intrusive)
        ctx.font = '700 9.5px "Orbitron", sans-serif';
        ctx.fillStyle = '#fde68a';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillText('POPALI', bx + 12, by - 3);

        // Dialogue text
        ctx.font = '600 13.5px "Outfit", "Instrument Sans", sans-serif';
        ctx.fillStyle = '#f0f9ff';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        for (let i = 0; i < visibleLines.length; i++) {
            ctx.fillText(visibleLines[i], bx + padX, by + padY + i * lineH);
        }

        ctx.restore();
    }
}
