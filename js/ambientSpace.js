/* -------------------------------------------------------------
   SHOOTING STARS - Mesmerising Deep-Space Canvas Backdrop
   Lightweight procedural nebula clouds, 2-layer parallax twinkling
   starfield, and occasional diagonal shooting stars.
   Automatically pauses when its host element is .hidden.
   ------------------------------------------------------------- */

export function attachAmbientSpace(hostEl) {
    if (!hostEl) return null;

    const canvas = document.createElement('canvas');
    canvas.className = 'ambient-space-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    hostEl.prepend(canvas);

    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let lastTime = 0;
    let time = 0;
    let streakTimer = 2.5 + Math.random() * 3;

    const stars = Array.from({ length: 110 }, (_, i) => ({
        x: Math.random(),
        y: Math.random(),
        r: i < 75 ? (0.6 + Math.random() * 0.9) : (1.2 + Math.random() * 1.1),
        layer: i < 75 ? 0.35 : 0.85,
        alpha: 0.25 + Math.random() * 0.65,
        phase: Math.random() * Math.PI * 2,
        speed: 0.004 + Math.random() * 0.009
    }));

    const clouds = [
        { x: 0.20, y: 0.28, r: 0.42, dark: '55, 48, 163',  light: '56, 189, 248', alpha: 0.16, dx: 0.025, dy: 0.015 },
        { x: 0.78, y: 0.65, r: 0.48, dark: '14, 116, 144', light: '251, 146, 60', alpha: 0.13, dx: -0.02, dy: 0.02 },
        { x: 0.52, y: 0.16, r: 0.36, dark: '109, 40, 217', light: '192, 132, 252', alpha: 0.12, dx: 0.015, dy: -0.015 }
    ];

    const streaks = [];

    const resize = () => {
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        width = hostEl.clientWidth || window.innerWidth;
        height = hostEl.clientHeight || window.innerHeight;
        canvas.width = Math.max(1, Math.floor(width * dpr));
        canvas.height = Math.max(1, Math.floor(height * dpr));
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    const frame = (ts) => {
        requestAnimationFrame(frame);

        // Skip rendering completely when host screen is hidden
        if (hostEl.classList.contains('hidden')) {
            lastTime = ts;
            return;
        }

        if (!lastTime) lastTime = ts;
        const dt = Math.min((ts - lastTime) / 1000, 0.1);
        lastTime = ts;
        time += dt;

        const isLight = document.documentElement.getAttribute('data-theme') === 'light';

        ctx.clearRect(0, 0, width, height);

        // 1. Drifting cosmic nebula clouds
        for (const c of clouds) {
            const cx = (c.x + Math.sin(time * c.dx * 2 + 1) * 0.05) * width;
            const cy = (c.y + Math.cos(time * c.dy * 2) * 0.04) * height;
            const rad = c.r * Math.max(width, height);
            const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
            const rgb = isLight ? c.light : c.dark;
            const a = isLight ? c.alpha * 0.85 : c.alpha;
            grad.addColorStop(0, `rgba(${rgb}, ${a})`);
            grad.addColorStop(1, `rgba(${rgb}, 0)`);
            ctx.fillStyle = grad;
            ctx.fillRect(0, 0, width, height);
        }

        // 2. Multi-layer parallax twinkling starfield
        ctx.fillStyle = isLight ? '#ffffff' : '#e0f2fe';
        for (const s of stars) {
            s.y -= s.speed * s.layer * dt;
            if (s.y < -0.02) s.y = 1.02;

            const sx = s.x * width;
            const sy = s.y * height;
            const tw = 0.55 + 0.45 * Math.sin(time * (1.2 + s.layer) + s.phase);
            ctx.globalAlpha = (isLight ? s.alpha * 0.65 : s.alpha) * tw;
            ctx.beginPath();
            ctx.arc(sx, sy, s.r, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.globalAlpha = 1;

        // 3. Occasional diagonal shooting stars
        streakTimer -= dt;
        if (streakTimer <= 0) {
            streakTimer = 3.2 + Math.random() * 4.5;
            streaks.push({
                x: Math.random() * width * 0.75,
                y: Math.random() * height * 0.45,
                vx: 420 + Math.random() * 220,
                vy: 160 + Math.random() * 110,
                len: 75 + Math.random() * 65,
                life: 0,
                maxLife: 0.75 + Math.random() * 0.35
            });
        }

        for (let i = streaks.length - 1; i >= 0; i--) {
            const st = streaks[i];
            st.life += dt;
            st.x += st.vx * dt;
            st.y += st.vy * dt;
            if (st.life >= st.maxLife) {
                streaks.splice(i, 1);
                continue;
            }
            const fade = Math.sin((st.life / st.maxLife) * Math.PI);
            const norm = Math.hypot(st.vx, st.vy) || 1;
            const tx = st.x - (st.vx / norm) * st.len;
            const ty = st.y - (st.vy / norm) * st.len;

            const grad = ctx.createLinearGradient(tx, ty, st.x, st.y);
            grad.addColorStop(0, 'rgba(0, 240, 255, 0)');
            grad.addColorStop(1, isLight
                ? `rgba(2, 132, 199, ${0.7 * fade})`
                : `rgba(186, 230, 253, ${0.9 * fade})`);

            ctx.strokeStyle = grad;
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(tx, ty);
            ctx.lineTo(st.x, st.y);
            ctx.stroke();
        }
    };

    requestAnimationFrame(frame);
    return canvas;
}
