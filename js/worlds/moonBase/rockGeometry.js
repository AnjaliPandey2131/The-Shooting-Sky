/* -------------------------------------------------------------
   SHOOTING SKY — Moon Base Procedural Lunar Rocks (Stage 1C)
   Generates deterministic, natural, cratered lunar rock geometry
   inspired by assets/images/reference ideas for space rocks.jpg
   and assets/images/space rocks image 1.jpg.

   Collision alignment guarantee:
   The rock's flat/gently-beveled landing ridge runs strictly along
   y = 0 across x = 0..width so it matches FloatingPlatformTile's
   exact existing collision surface (tile.x..tile.x+tile.width, tile.y).
   Geometry is computed ONCE per tile (never per frame).
   ------------------------------------------------------------- */

// Mirrors TILE_STATE in floatingPlatforms.js to keep module graph strictly acyclic.
const TILE_UNSTABLE = 1;
const TILE_CRACKED = 2;
const TILE_COLLAPSING = 3;
const TILE_GONE = 4;

function createDeterministicRng(seed) {
    let s = (Math.imul(Math.floor(seed) | 0, 0x9e3779b1) ^ 0x85ebca6b) >>> 0;
    return () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const ROCK_VARIANTS = ['flat_slab', 'broad_boulder', 'angular_chunk', 'elongated'];

/**
 * Generates a single deterministic lunar rock silhouette & surface detail set.
 * @param {number} seed
 * @param {number} width  - exact platform collision width (e.g. 80..140)
 * @param {number} height - nominal platform height (e.g. 18)
 */
export function generateLunarRockGeometry(seed, width, height = 18) {
    const rng = createDeterministicRng(seed);
    const variant = ROCK_VARIANTS[Math.floor(rng() * ROCK_VARIANTS.length)];

    // Natural chunky underside depth scaled subtly by rock width & variant
    let depthBase;
    switch (variant) {
        case 'broad_boulder': depthBase = Math.min(54, Math.max(34, width * 0.40)); break;
        case 'angular_chunk': depthBase = Math.min(50, Math.max(32, width * 0.37)); break;
        case 'elongated':     depthBase = Math.min(34, Math.max(24, width * 0.24)); break;
        case 'flat_slab':
        default:              depthBase = Math.min(38, Math.max(26, width * 0.28)); break;
    }
    const rockDepth = depthBase * (0.9 + rng() * 0.22);

    // 1. Top landing ridge strictly along y = 0..2.2 so astronaut feet never float or sink
    const points = [];
    const topSteps = Math.max(4, Math.round(width / 22));
    points.push({ x: -3 + rng() * 2, y: 1.5 + rng() * 1.5 });
    for (let i = 1; i < topSteps; i++) {
        const t = i / topSteps;
        const x = width * t + (rng() - 0.5) * 4;
        const y = rng() * 1.6; // stays within 0..1.6 px of collision line
        points.push({ x, y });
    }
    points.push({ x: width + 1 + rng() * 3, y: 1.2 + rng() * 1.8 });

    // 2. Right jagged rock shoulder descending to underside
    const rightBulge = 4 + rng() * 9;
    points.push({ x: width + rightBulge, y: height * 0.55 + rng() * 8 });
    points.push({ x: width + rightBulge * 0.45 - rng() * 4, y: rockDepth * (0.68 + rng() * 0.22) });

    // 3. Irregular underside silhouette (natural lunar boulder contour)
    const bottomSteps = Math.max(4, Math.round(width / 20));
    for (let i = bottomSteps - 1; i >= 1; i--) {
        const t = i / bottomSteps;
        const arch = Math.sin(t * Math.PI); // deeper near center
        const x = width * t + (rng() - 0.5) * 9;
        let y;
        if (variant === 'angular_chunk') {
            y = rockDepth * (0.58 + arch * 0.48) + (rng() - 0.5) * 11;
        } else if (variant === 'flat_slab') {
            y = rockDepth * (0.72 + arch * 0.24) + (rng() - 0.5) * 7;
        } else {
            y = rockDepth * (0.52 + arch * 0.54) + (rng() - 0.5) * 9;
        }
        points.push({ x, y: Math.max(height + 6, y) });
    }

    // 4. Left jagged rock shoulder ascending back to top ridge
    const leftBulge = 4 + rng() * 9;
    points.push({ x: -leftBulge * 0.45 + rng() * 4, y: rockDepth * (0.66 + rng() * 0.22) });
    points.push({ x: -leftBulge, y: height * 0.52 + rng() * 8 });

    // 5. Internal shaded angular facet planes (sunlit upper vs charcoal lower)
    const facets = [
        {
            pts: [
                { x: 0, y: 0 },
                { x: width * (0.35 + rng() * 0.15), y: rockDepth * (0.28 + rng() * 0.12) },
                { x: -leftBulge * 0.7, y: rockDepth * 0.56 },
                { x: -2, y: 2 }
            ],
            shade: 'mid'
        },
        {
            pts: [
                { x: width * (0.58 + rng() * 0.15), y: 1 },
                { x: width + 2, y: 2 },
                { x: width + rightBulge * 0.85, y: rockDepth * 0.54 },
                { x: width * (0.48 + rng() * 0.16), y: rockDepth * (0.44 + rng() * 0.12) }
            ],
            shade: 'dark'
        }
    ];

    // 6. Clustered circular/oval crater pockmarks (inspired by space rocks image 1.jpg)
    const craterCount = 5 + Math.floor(rng() * 5);
    const craters = [];
    for (let i = 0; i < craterCount; i++) {
        const rx = 2.6 + rng() * (i < 2 ? 7.2 : 4.2);
        const ry = rx * (0.58 + rng() * 0.34);
        const cx = 10 + rng() * Math.max(12, width - 20);
        const cy = 6 + rng() * Math.max(8, rockDepth * 0.62);
        craters.push({ cx, cy, rx, ry, rot: (rng() - 0.5) * 0.45 });
    }

    // 7. Subtle rocky hairline cracks
    const crackCount = 2 + Math.floor(rng() * 3);
    const cracks = [];
    for (let i = 0; i < crackCount; i++) {
        const sx = 12 + rng() * Math.max(10, width - 24);
        const sy = 2 + rng() * (rockDepth * 0.25);
        cracks.push({
            x1: sx,
            y1: sy,
            x2: sx + (rng() - 0.5) * 18,
            y2: sy + 6 + rng() * 8,
            x3: sx + (rng() - 0.5) * 28,
            y3: sy + 12 + rng() * 10
        });
    }

    // 8. Fine regolith surface speckles
    const speckleCount = 14 + Math.floor(rng() * 10);
    const speckles = [];
    for (let i = 0; i < speckleCount; i++) {
        speckles.push({
            x: rng() * width,
            y: 3 + rng() * (rockDepth * 0.8),
            r: 0.7 + rng() * 1.1,
            light: rng() > 0.45
        });
    }

    return {
        variant,
        rockDepth,
        points,
        facets,
        craters,
        cracks,
        speckles
    };
}

function tracePolygon(ctx, points) {
    if (!points || points.length === 0) return;
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) {
        ctx.lineTo(points[i].x, points[i].y);
    }
    ctx.closePath();
}

/**
 * Renders a floating lunar rock platform in Moon Base.
 * Landing surface remains strictly aligned at drawY (y=0 local).
 */
export function drawLunarRock(ctx, tile, geometry, lowPerf = false) {
    if (!tile || tile.state === TILE_GONE || !geometry) return;

    const drawX = tile.x + (tile.shakeOffset?.x || 0);
    const drawY = tile.y + (tile.shakeOffset?.y || 0);
    const w = tile.width;
    const d = geometry.rockDepth;

    ctx.save();
    ctx.translate(drawX, drawY);

    // 1. Subtle deep-space shadow cast beneath floating boulder
    if (!lowPerf) {
        ctx.save();
        ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
        ctx.beginPath();
        ctx.ellipse(w * 0.5, d + 7, w * 0.42, 4.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }

    // 2. Rock base fill clipped cleanly to irregular silhouette
    tracePolygon(ctx, geometry.points);
    const bodyGrad = ctx.createLinearGradient(w * 0.25, 0, w * 0.7, d);
    if (tile.state === TILE_COLLAPSING) {
        bodyGrad.addColorStop(0, '#991b1b');
        bodyGrad.addColorStop(0.5, '#450a0a');
        bodyGrad.addColorStop(1, '#111827');
    } else if (tile.state === TILE_CRACKED) {
        bodyGrad.addColorStop(0, '#b5aba1');
        bodyGrad.addColorStop(0.45, '#5b5652');
        bodyGrad.addColorStop(1, '#17191d');
    } else {
        // Natural lunar regolith palette (sunlit silver-grey -> mid grey -> charcoal underside)
        bodyGrad.addColorStop(0, '#d4d8de');
        bodyGrad.addColorStop(0.24, '#8d959f');
        bodyGrad.addColorStop(0.60, '#3a414b');
        bodyGrad.addColorStop(1, '#11151b');
    }
    ctx.fillStyle = bodyGrad;
    ctx.fill();

    // Clip surface details inside boulder silhouette
    ctx.save();
    tracePolygon(ctx, geometry.points);
    ctx.clip();

    // 3. Faceted plane shading for rocky volume
    for (const facet of geometry.facets) {
        tracePolygon(ctx, facet.pts);
        ctx.fillStyle = facet.shade === 'dark' ? 'rgba(8, 11, 16, 0.34)' : 'rgba(203, 213, 225, 0.14)';
        ctx.fill();
    }

    // 4. Crater pockmarks with sharp sunlit inner rim & charcoal bowl
    for (const c of geometry.craters) {
        ctx.save();
        ctx.translate(c.cx, c.cy);
        ctx.rotate(c.rot);
        // Sunlit lower-right rim highlight
        ctx.fillStyle = 'rgba(226, 232, 240, 0.34)';
        ctx.beginPath();
        ctx.ellipse(0.9, 1.0, c.rx + 0.8, c.ry + 0.7, 0, 0, Math.PI * 2);
        ctx.fill();
        // Dark crater depression
        ctx.fillStyle = 'rgba(10, 13, 18, 0.72)';
        ctx.beginPath();
        ctx.ellipse(0, 0, c.rx, c.ry, 0, 0, Math.PI * 2);
        ctx.fill();
        // Deepest shadow pocket
        ctx.fillStyle = 'rgba(2, 4, 8, 0.65)';
        ctx.beginPath();
        ctx.ellipse(-c.rx * 0.2, -c.ry * 0.18, c.rx * 0.62, c.ry * 0.56, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }

    // 5. Fine regolith speckle texture (skipped in lowPerf)
    if (!lowPerf) {
        for (const s of geometry.speckles) {
            ctx.fillStyle = s.light ? 'rgba(241, 245, 249, 0.26)' : 'rgba(15, 23, 42, 0.42)';
            ctx.beginPath();
            ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
            ctx.fill();
        }
    }

    // 6. Hairline surface cracks (brighter warning hue when unstable/cracked/collapsing)
    const crackColor =
        tile.state === TILE_COLLAPSING ? '#ff2a5f'
        : tile.state === TILE_CRACKED ? '#f97316'
        : tile.state === TILE_UNSTABLE ? '#facc15'
        : 'rgba(15, 23, 42, 0.55)';
    ctx.strokeStyle = crackColor;
    ctx.lineWidth = tile.state >= TILE_CRACKED ? 1.6 : 1.05;
    for (const cr of geometry.cracks) {
        ctx.beginPath();
        ctx.moveTo(cr.x1, cr.y1);
        ctx.lineTo(cr.x2, cr.y2);
        ctx.lineTo(cr.x3, cr.y3);
        ctx.stroke();
    }

    ctx.restore(); // end clip

    // 7. Crisp outer silhouette edge (subtle dark rim + sunlit top landing highlight)
    tracePolygon(ctx, geometry.points);
    ctx.strokeStyle =
        tile.state === TILE_COLLAPSING ? '#ff2a5f'
        : tile.state === TILE_CRACKED ? '#f97316'
        : tile.state === TILE_UNSTABLE ? '#facc15'
        : 'rgba(15, 23, 42, 0.72)';
    ctx.lineWidth = tile.state >= TILE_UNSTABLE ? 1.9 : 1.4;
    ctx.stroke();

    // Sunlit silver landing ledge along y = 0..1 (clearly marks exact collision surface!)
    ctx.strokeStyle =
        tile.state === TILE_COLLAPSING ? '#fda4af'
        : tile.state === TILE_CRACKED ? '#fdba74'
        : tile.state === TILE_UNSTABLE ? '#fde047'
        : 'rgba(241, 245, 249, 0.85)';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(3, 0.8);
    ctx.lineTo(w - 3, 0.8);
    ctx.stroke();

    // Collapsing pulse wash
    if (tile.state === TILE_COLLAPSING) {
        tracePolygon(ctx, geometry.points);
        const flashAlpha = Math.abs(Math.sin(tile.collapseTimer * 10)) * 0.28;
        ctx.fillStyle = `rgba(255, 42, 95, ${flashAlpha})`;
        ctx.fill();
    }

    // Subtle movement direction cue (matches existing moving-platform clarity)
    if (tile.movementType === 'horizontal' || tile.movementType === 'vertical') {
        ctx.fillStyle = 'rgba(226, 232, 240, 0.55)';
        ctx.font = '9px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(tile.movementType === 'horizontal' ? '◄ ►' : '▲▼', w / 2, Math.min(d - 8, 16));
    }

    ctx.restore();
}
