/* -------------------------------------------------------------
   SHOOTING SKY — Moon Base Real Lunar Environment (Stage 1C)
   Inspired directly by assets/images/:
     - moon's surface image 1.jpg (curved cratered dome horizon)
     - moon-surface image 2.jpg (sweeping lunar ridges, sharp shadows)
     - moon_surface_with_background_earth.jpg (Blue Marble Earth)

   Pre-bakes Earth & distant cratered layers once onto offscreen
   canvases for crisp 60fps mobile & desktop Canvas 2D rendering.
   Strictly scoped to Moon Base ('moon').
   ------------------------------------------------------------- */

import { CONFIG } from '../../config.js';

// Mirrors SEGMENT_STATE in platform.js to keep module graph strictly acyclic.
const SEG_CRACKED_1 = 1;
const SEG_WARNING = 3;
const SEG_CRUMBLED = 4;

function createSeededRng(seed) {
    let s = seed >>> 0;
    return () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function makeOffscreen(w, h) {
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
        return null;
    }
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
}

/**
 * Generates a realistic procedural Blue Marble Earth sprite once offscreen.
 */
function bakeEarthCanvas(size = 180) {
    const canvas = makeOffscreen(size, size);
    if (!canvas) return null;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const cx = size / 2;
    const cy = size / 2;
    const r = size * 0.36; // leaves generous room for atmospheric halo

    // 1. Soft blue atmospheric halo (vivid Blue Marble glow from reference image)
    const halo = ctx.createRadialGradient(cx, cy, r * 0.86, cx, cy, r * 1.38);
    halo.addColorStop(0, 'rgba(147, 197, 253, 0.62)');
    halo.addColorStop(0.42, 'rgba(59, 130, 246, 0.30)');
    halo.addColorStop(0.75, 'rgba(29, 78, 216, 0.10)');
    halo.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.38, 0, Math.PI * 2);
    ctx.fill();

    // Clip planetary disc
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();

    // 2. Vibrant cobalt/royal-blue ocean gradient
    const ocean = ctx.createRadialGradient(
        cx - r * 0.28, cy - r * 0.30, r * 0.06,
        cx + r * 0.15, cy + r * 0.18, r * 1.25
    );
    ocean.addColorStop(0, '#60a5fa');
    ocean.addColorStop(0.32, '#2563eb');
    ocean.addColorStop(0.70, '#1e40af');
    ocean.addColorStop(1, '#091533');
    ctx.fillStyle = ocean;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

    // 3. Soft organic landmasses (muted tan/ochre Sahara + deep olive-green southern continent)
    const drawSoftContinent = (pts, color, alpha = 0.82) => {
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = color;
        ctx.beginPath();
        const midX = (a, b) => cx + ((a[0] + b[0]) * 0.5) * r;
        const midY = (a, b) => cy + ((a[1] + b[1]) * 0.5) * r;
        ctx.moveTo(midX(pts[pts.length - 1], pts[0]), midY(pts[pts.length - 1], pts[0]));
        for (let i = 0; i < pts.length; i++) {
            const p = pts[i];
            const next = pts[(i + 1) % pts.length];
            ctx.quadraticCurveTo(cx + p[0] * r, cy + p[1] * r, midX(p, next), midY(p, next));
        }
        ctx.closePath();
        ctx.fill();
        ctx.restore();
    };

    // Africa / Sahara-inspired silhouette
    drawSoftContinent([
        [-0.56, -0.50], [-0.20, -0.58], [0.16, -0.52], [0.22, -0.28],
        [0.02, -0.14], [-0.26, -0.12], [-0.52, -0.26]
    ], '#d4ab8a', 0.80);
    drawSoftContinent([
        [-0.22, -0.16], [0.16, -0.18], [0.34, 0.04], [0.18, 0.44],
        [0.00, 0.56], [-0.14, 0.34], [-0.20, 0.04]
    ], '#62835a', 0.78);
    // Arabian peninsula / eastern landmass
    drawSoftContinent([
        [0.24, -0.54], [0.64, -0.44], [0.74, -0.22], [0.46, -0.16], [0.28, -0.32]
    ], '#c8a382', 0.74);
    // Southern icecap tint
    drawSoftContinent([
        [-0.48, 0.82], [-0.10, 0.76], [0.28, 0.78], [0.56, 0.90], [0.0, 1.04], [-0.56, 0.96]
    ], '#f1f5f9', 0.72);

    // 4. Realistic soft puffy white cloud systems (radial clusters — zero thin loop lines!)
    const rng = createSeededRng(4207);
    const drawCloudPuff = (px, py, rx, ry, rot, alpha) => {
        ctx.save();
        ctx.translate(cx + px * r, cy + py * r);
        ctx.rotate(rot);
        ctx.scale(1, ry / rx);
        const cg = ctx.createRadialGradient(0, 0, rx * 0.08, 0, 0, rx);
        cg.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
        cg.addColorStop(0.55, `rgba(241, 245, 249, ${alpha * 0.58})`);
        cg.addColorStop(1, 'rgba(241, 245, 249, 0)');
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.arc(0, 0, rx, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    };

    // Sweeping equatorial & mid-latitude cloud bands
    const bandSpecs = [
        [-0.42, 0.36, 0.30, 0.14, -0.20, 0.78],
        [-0.12, 0.44, 0.36, 0.16, 0.12, 0.86],
        [0.24, 0.38, 0.30, 0.14, -0.15, 0.82],
        [-0.50, 0.06, 0.28, 0.12, 0.18, 0.68],
        [0.06, 0.02, 0.34, 0.12, -0.08, 0.62],
        [0.44, -0.04, 0.28, 0.11, 0.22, 0.70],
        [-0.36, -0.34, 0.26, 0.10, -0.24, 0.58],
        [0.18, -0.44, 0.30, 0.11, 0.16, 0.66],
        [0.00, 0.66, 0.42, 0.14, 0.05, 0.80]
    ];
    for (const [px, py, rx, ry, rot, a] of bandSpecs) {
        drawCloudPuff(px, py, rx * r, ry * r, rot, a);
    }
    for (let i = 0; i < 24; i++) {
        const px = (rng() - 0.5) * 1.65;
        const py = (rng() - 0.5) * 1.55;
        const rx = r * (0.10 + rng() * 0.18);
        const ry = rx * (0.28 + rng() * 0.24);
        drawCloudPuff(px, py, rx, ry, (rng() - 0.5) * 0.6, 0.34 + rng() * 0.42);
    }

    // 5. Crisp spherical lighting (bright sunlit upper-left, soft space shadow lower-right)
    const shade = ctx.createRadialGradient(
        cx - r * 0.30, cy - r * 0.32, r * 0.36,
        cx + r * 0.18, cy + r * 0.20, r * 1.06
    );
    shade.addColorStop(0, 'rgba(255, 255, 255, 0.14)');
    shade.addColorStop(0.62, 'rgba(0, 0, 0, 0)');
    shade.addColorStop(1, 'rgba(2, 6, 23, 0.58)');
    ctx.fillStyle = shade;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

    ctx.restore();

    // Subtle crisp blue atmospheric limb glow
    ctx.strokeStyle = 'rgba(191, 219, 254, 0.56)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    return canvas;
}

/**
 * Generates pre-baked curved lunar dome horizon & perspective craters once offscreen.
 */
function bakeLunarHorizonCanvas(width, height) {
    const canvas = makeOffscreen(width, height);
    if (!canvas) return null;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const rng = createSeededRng(19690720);

    // 1. Far sweeping mountain ridges flanking left & right (echoing moon-surface image 2.jpg)
    const drawRidge = (pts, fill, rimColor, rimWidth) => {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(0, height);
        for (const [rx, ry] of pts) ctx.lineTo(rx * width, ry * height);
        ctx.lineTo(width, height);
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();

        ctx.strokeStyle = rimColor;
        ctx.lineWidth = rimWidth;
        ctx.beginPath();
        ctx.moveTo(pts[0][0] * width, pts[0][1] * height);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0] * width, pts[i][1] * height);
        ctx.stroke();
        ctx.restore();
    };

    const ridgeGrad = ctx.createLinearGradient(0, height * 0.50, 0, height * 0.86);
    ridgeGrad.addColorStop(0, '#6a7280');
    ridgeGrad.addColorStop(0.42, '#323946');
    ridgeGrad.addColorStop(1, '#0e1118');
    drawRidge(
        [
            [0.0, 0.585], [0.035, 0.60], [0.075, 0.618], [0.115, 0.645],
            [0.16, 0.665], [0.205, 0.69], [0.25, 0.715], [0.30, 0.72],
            [0.36, 0.712], [0.42, 0.722], [0.50, 0.728], [0.58, 0.72],
            [0.65, 0.712], [0.72, 0.706], [0.78, 0.682], [0.83, 0.655],
            [0.88, 0.625], [0.925, 0.598], [0.965, 0.578], [1.0, 0.558]
        ],
        ridgeGrad,
        'rgba(226, 232, 240, 0.36)',
        1.5
    );

    // 2. Curved lunar dome horizon spanning edge-to-edge (echoing moon's surface image 1.jpg)
    const domeCx = width * 0.5;
    const domeR = width * 1.18;
    const domeTopY = height * 0.722;
    const domeCy = domeTopY + domeR;

    ctx.save();
    ctx.beginPath();
    ctx.arc(domeCx, domeCy, domeR, Math.PI * 1.14, Math.PI * 1.86);
    ctx.lineTo(width, height);
    ctx.lineTo(0, height);
    ctx.closePath();

    const surfaceGrad = ctx.createRadialGradient(
        width * 0.5, domeTopY + 12, 30,
        width * 0.5, domeTopY + 165, width * 0.78
    );
    surfaceGrad.addColorStop(0, '#cfd6df');
    surfaceGrad.addColorStop(0.28, '#7e8694');
    surfaceGrad.addColorStop(0.62, '#343b46');
    surfaceGrad.addColorStop(1, '#0d1016');
    ctx.fillStyle = surfaceGrad;
    ctx.fill();

    // Clip craters onto curved lunar horizon
    ctx.clip();

    // Crisp sunlit horizon rim
    ctx.strokeStyle = 'rgba(241, 245, 249, 0.58)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(domeCx, domeCy, domeR - 1, Math.PI * 1.14, Math.PI * 1.86);
    ctx.stroke();

    // Subtle regolith texture speckles across the curved dome
    for (let i = 0; i < 140; i++) {
        const sx = rng() * width;
        const sy = domeTopY + 4 + rng() * (height * 0.22);
        ctx.fillStyle = i % 2 === 0 ? 'rgba(241, 245, 249, 0.16)' : 'rgba(9, 13, 20, 0.30)';
        ctx.beginPath();
        ctx.arc(sx, sy, 0.8 + rng() * 1.5, 0, Math.PI * 2);
        ctx.fill();
    }

    // Perspective elliptical lunar craters across the curved dome
    const craters = [
        // Prominent hero craters inspired by moon_surface_with_background_earth.jpg
        { x: 0.23, y: 0.805, rx: 48, ry: 12 },
        { x: 0.76, y: 0.80,  rx: 56, ry: 13 },
        { x: 0.42, y: 0.775, rx: 28, ry: 7.5 },
        { x: 0.62, y: 0.825, rx: 34, ry: 8.5 },
        { x: 0.11, y: 0.835, rx: 32, ry: 8 },
        { x: 0.89, y: 0.84,  rx: 38, ry: 9.5 }
    ];
    for (let i = 0; i < 24; i++) {
        craters.push({
            x: 0.04 + rng() * 0.92,
            y: 0.735 + rng() * 0.15,
            rx: 6 + rng() * 18,
            ry: 2.2 + rng() * 4.6
        });
    }

    for (const c of craters) {
        const cx = c.x * width;
        const cy = c.y * height;
        // Raised sunlit rim
        ctx.fillStyle = 'rgba(226, 232, 240, 0.36)';
        ctx.beginPath();
        ctx.ellipse(cx + 1.5, cy + 1.4, c.rx + 2.2, c.ry + 1.4, 0, 0, Math.PI * 2);
        ctx.fill();
        // Crater floor
        ctx.fillStyle = 'rgba(42, 48, 58, 0.82)';
        ctx.beginPath();
        ctx.ellipse(cx, cy, c.rx, c.ry, 0, 0, Math.PI * 2);
        ctx.fill();
        // Stark lunar directional shadow crescent inside bowl
        ctx.fillStyle = 'rgba(4, 6, 10, 0.86)';
        ctx.beginPath();
        ctx.ellipse(cx - c.rx * 0.16, cy - c.ry * 0.18, c.rx * 0.78, c.ry * 0.66, 0, 0, Math.PI * 2);
        ctx.fill();
    }

    // Scattered tiny sunlit lunar rocks resting on the distant plain
    for (let i = 0; i < 38; i++) {
        const bx = rng() * width;
        const by = domeTopY + 14 + rng() * (height * 0.14);
        const bw = 2 + rng() * 5.5;
        const bh = 1.4 + rng() * 2.8;
        ctx.fillStyle = 'rgba(4, 6, 10, 0.65)';
        ctx.beginPath();
        ctx.ellipse(bx - bw * 0.8, by + 1, bw * 1.1, bh * 0.6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#aeb6c2';
        ctx.beginPath();
        ctx.ellipse(bx, by, bw * 0.65, bh * 0.7, 0, 0, Math.PI * 2);
        ctx.fill();
    }

    ctx.restore();
    return canvas;
}

export class MoonBaseEnvironment {
    constructor(width, height) {
        this.width = width;
        this.height = height;
        this.time = 0;

        const rng = createSeededRng(7711);
        this.stars = Array.from({ length: 165 }, () => ({
            x: rng() * width,
            y: rng() * (height * 0.76),
            r: 0.45 + rng() * 1.25,
            alpha: 0.28 + rng() * 0.68,
            phase: rng() * Math.PI * 2,
            speed: 0.5 + rng() * 1.2
        }));

        this.dustMotes = Array.from({ length: 18 }, () => ({
            x: rng() * width,
            y: height * 0.45 + rng() * height * 0.45,
            r: 0.9 + rng() * 1.4,
            vy: 4 + rng() * 8,
            alpha: 0.18 + rng() * 0.26
        }));

        this._earthCanvas = bakeEarthCanvas(184);
        this._horizonCanvas = bakeLunarHorizonCanvas(width, height);
    }

    update(dt) {
        this.time += dt;
        for (const m of this.dustMotes) {
            m.y -= m.vy * dt;
            m.x += Math.sin(this.time * 0.7 + m.y * 0.02) * 3 * dt;
            if (m.y < this.height * 0.42) m.y = this.height * 0.88;
            if (m.x < -10) m.x = this.width + 10;
            if (m.x > this.width + 10) m.x = -10;
        }
    }

    draw(ctx, cameraOffset = 0) {
        const isLight = typeof document !== 'undefined' && document.documentElement?.getAttribute?.('data-theme') === 'light';
        const lowPerf = Boolean(typeof window !== 'undefined' && window.__ssLowPerf);

        ctx.save();

        // 1. Deep black/navy space sky (natural lunar atmosphere — zero purple nebula)
        const sky = ctx.createLinearGradient(0, 0, 0, this.height);
        if (isLight) {
            sky.addColorStop(0, '#0f172a');
            sky.addColorStop(0.55, '#1e293b');
            sky.addColorStop(1, '#334155');
        } else {
            sky.addColorStop(0, '#02040a');
            sky.addColorStop(0.48, '#050812');
            sky.addColorStop(0.78, '#0c111b');
            sky.addColorStop(1, '#151b26');
        }
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, this.width, this.height);

        // Subtle distant upper-right solar rim scatter (echoing moon-surface image 2.jpg)
        if (!lowPerf) {
            const sunRim = ctx.createRadialGradient(
                this.width * 0.96, this.height * 0.42, 10,
                this.width * 0.96, this.height * 0.42, this.width * 0.55
            );
            sunRim.addColorStop(0, 'rgba(226, 232, 240, 0.14)');
            sunRim.addColorStop(0.45, 'rgba(148, 163, 184, 0.05)');
            sunRim.addColorStop(1, 'rgba(0, 0, 0, 0)');
            ctx.fillStyle = sunRim;
            ctx.fillRect(0, 0, this.width, this.height);
        }

        // 2. Crisp pinpoint starfield
        const starParallax = Math.sin(this.time * 0.04) * 5 - cameraOffset * 0.05;
        ctx.save();
        ctx.translate(starParallax, 0);
        for (let i = 0; i < this.stars.length; i++) {
            const s = this.stars[i];
            if (lowPerf && i % 2 === 1) continue;
            const tw = 0.78 + Math.sin(this.time * s.speed + s.phase) * 0.22;
            ctx.globalAlpha = s.alpha * tw;
            ctx.fillStyle = i % 9 === 0 ? '#dbeafe' : '#f8fafc';
            ctx.beginPath();
            ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.globalAlpha = 1;
        ctx.restore();

        // 3. Realistic Blue Marble Earth in the distant sky (centered slightly left/high for clean gameplay readability)
        const earthDriftX = Math.sin(this.time * 0.03) * 4 - cameraOffset * 0.10;
        const earthDriftY = Math.cos(this.time * 0.025) * 2;
        const ex = this.width * 0.50 + earthDriftX;
        const ey = this.height * 0.30 + earthDriftY;
        if (this._earthCanvas) {
            const es = this._earthCanvas.width;
            ctx.drawImage(this._earthCanvas, ex - es / 2, ey - es / 2);
        } else {
            ctx.fillStyle = '#2563eb';
            ctx.beginPath();
            ctx.arc(ex, ey, 64, 0, Math.PI * 2);
            ctx.fill();
        }

        // 4. Curved cratered lunar dome horizon & flanking ridges
        const horizonShift = Math.sin(this.time * 0.035) * 6 - cameraOffset * 0.22;
        if (this._horizonCanvas) {
            ctx.drawImage(this._horizonCanvas, horizonShift - 8, 0, this.width + 16, this.height);
        }

        // 5. Subtle floating lunar regolith dust motes
        if (!lowPerf) {
            ctx.fillStyle = '#cbd5e1';
            for (const m of this.dustMotes) {
                ctx.globalAlpha = m.alpha;
                ctx.beginPath();
                ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.globalAlpha = 1;
        }

        ctx.restore();
    }
}

/* Precomputed static ground crater layout (zero per-frame allocations) */
const GROUND_CRATERS = [
    { x: 96,   y: 652, rx: 38, ry: 9 },
    { x: 248,  y: 642, rx: 20, ry: 5.5 },
    { x: 392,  y: 660, rx: 46, ry: 10 },
    { x: 540,  y: 645, rx: 26, ry: 6.5 },
    { x: 695,  y: 656, rx: 42, ry: 9.5 },
    { x: 855,  y: 643, rx: 22, ry: 5.8 },
    { x: 1015, y: 658, rx: 50, ry: 11 },
    { x: 1178, y: 646, rx: 30, ry: 7 }
];

const GROUND_PEBBLES = [
    { x: 54, y: 625, r: 3.5 }, { x: 185, y: 628, r: 4.5 }, { x: 325, y: 626, r: 3 },
    { x: 472, y: 629, r: 5 },  { x: 620, y: 626, r: 3.8 }, { x: 780, y: 628, r: 4.2 },
    { x: 936, y: 625, r: 3.2 }, { x: 1102, y: 629, r: 4.8 }, { x: 1236, y: 626, r: 3.6 }
];

/**
 * Draws a continuous natural lunar regolith surface aligned strictly at
 * y = CONFIG.GROUND_Y (620) for Moon Base, replacing rectangular block tiles.
 * Preserves segment crack & warning visuals without altering collisions.
 */
export function drawLunarGround(ctx, segments) {
    const groundY = CONFIG.GROUND_Y;
    const w = CONFIG.CANVAS_WIDTH;
    const h = CONFIG.CANVAS_HEIGHT;

    ctx.save();

    // 1. Sculpted lunar surface silhouette hugging exact ground line (y = 620)
    ctx.beginPath();
    ctx.moveTo(0, groundY);
    for (let x = 0; x <= w; x += 64) {
        const micro = Math.sin(x * 0.017) * 1.4;
        ctx.lineTo(x, groundY + micro);
    }
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();

    const gGrad = ctx.createLinearGradient(0, groundY, 0, h);
    gGrad.addColorStop(0, '#9aa2ae');
    gGrad.addColorStop(0.14, '#5a6270');
    gGrad.addColorStop(0.45, '#262c36');
    gGrad.addColorStop(1, '#080a0f');
    ctx.fillStyle = gGrad;
    ctx.fill();

    // 2. Crisp sunlit silver regolith landing ledge strictly at GROUND_Y
    ctx.strokeStyle = 'rgba(241, 245, 249, 0.78)';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(0, groundY + 0.5);
    ctx.lineTo(w, groundY + 0.5);
    ctx.stroke();

    // 3. Natural foreground craters & deep lunar shadows
    for (const c of GROUND_CRATERS) {
        ctx.fillStyle = 'rgba(226, 232, 240, 0.28)';
        ctx.beginPath();
        ctx.ellipse(c.x + 1.5, c.y + 1.5, c.rx + 2.5, c.ry + 1.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(18, 22, 30, 0.85)';
        ctx.beginPath();
        ctx.ellipse(c.x, c.y, c.rx, c.ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(3, 5, 9, 0.72)';
        ctx.beginPath();
        ctx.ellipse(c.x - c.rx * 0.16, c.y - c.ry * 0.15, c.rx * 0.72, c.ry * 0.6, 0, 0, Math.PI * 2);
        ctx.fill();
    }

    // 4. Scattered small lunar rocks with crisp low-angle shadow
    for (const p of GROUND_PEBBLES) {
        ctx.fillStyle = 'rgba(3, 5, 9, 0.68)';
        ctx.beginPath();
        ctx.ellipse(p.x - p.r * 1.4, p.y + 2.2, p.r * 1.6, p.r * 0.45, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#c0c7d1';
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, p.r * 1.05, p.r * 0.72, 0, 0, Math.PI * 2);
        ctx.fill();
    }

    // 5. Overlay existing crack & warning states cleanly onto the continuous surface
    if (Array.isArray(segments)) {
        for (const seg of segments) {
            if (seg.state === SEG_CRUMBLED) continue;
            const drawX = seg.x + (seg.shakeOffset || 0);
            if (seg.state === SEG_WARNING) {
                const pulse = Math.abs(Math.sin(seg.warningTimer * 12));
                ctx.fillStyle = `rgba(255, 42, 95, ${0.22 + pulse * 0.28})`;
                ctx.fillRect(drawX, seg.y, seg.width, seg.height);
                ctx.strokeStyle = '#ff2a5f';
                ctx.lineWidth = 2.8;
                ctx.beginPath();
                ctx.moveTo(drawX, seg.y + 0.5);
                ctx.lineTo(drawX + seg.width, seg.y + 0.5);
                ctx.stroke();
            }
            if (seg.state >= SEG_CRACKED_1) {
                ctx.strokeStyle = 'rgba(12, 16, 23, 0.78)';
                ctx.lineWidth = 1.8;
                const count = seg.state === SEG_CRACKED_1 ? 2 : seg.crackLines.length;
                for (let i = 0; i < count; i++) {
                    const c = seg.crackLines[i];
                    ctx.beginPath();
                    ctx.moveTo(c.x1 + (seg.shakeOffset || 0), c.y1);
                    ctx.lineTo(c.x2 + (seg.shakeOffset || 0), c.y2);
                    ctx.lineTo(c.x3 + (seg.shakeOffset || 0), c.y3);
                    ctx.stroke();
                }
            }
        }
    }

    ctx.restore();
}
