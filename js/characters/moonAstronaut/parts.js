/* -------------------------------------------------------------
   SHOOTING SKY — Moon Base Astronaut Body Part Renderers
   Independent, reusable Canvas 2D primitives matching Stage 1A.
   Designed for crisp mobile readability without per-limb shadowBlur.
   ------------------------------------------------------------- */

function roundedRectPath(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
}

export function drawGroundShadow(ctx, groundY, crouchProgress, isGrounded, palette) {
    if (!isGrounded) return;
    ctx.save();
    ctx.fillStyle = palette.shadowFill;
    ctx.beginPath();
    ctx.ellipse(0, groundY + 1, 17 + crouchProgress * 4, 3.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
}

export function drawDustPuffs(ctx, intensity, time, palette, isRunning, lowPerf) {
    if (intensity <= 0.05) return;
    ctx.save();
    const alphaBase = Math.min(0.48, intensity * 0.48);

    if (isRunning) {
        const drift = (time * 18) % 8;
        ctx.fillStyle = palette.lunarDust;
        ctx.globalAlpha = alphaBase * (1 - drift / 10);
        ctx.beginPath();
        ctx.arc(-14 - drift, -3 - drift * 0.25, 3.6, 0, Math.PI * 2);
        ctx.fill();
        if (!lowPerf) {
            ctx.fillStyle = palette.suitBack;
            ctx.globalAlpha = alphaBase * 0.65 * (1 - drift / 10);
            ctx.beginPath();
            ctx.arc(-19 - drift * 1.1, -6 - drift * 0.35, 2.5, 0, Math.PI * 2);
            ctx.fill();
        }
    } else {
        // Landing dust flanking boots
        const spread = (1 - intensity) * 4;
        const positions = lowPerf
            ? [[-14 - spread, -3, 4.2], [14 + spread, -3, 4.2]]
            : [
                [-14 - spread, -3, 4.5],
                [-20 - spread, -6, 2.8],
                [14 + spread, -3, 4.5],
                [20 + spread, -6, 2.8]
            ];
        for (let i = 0; i < positions.length; i++) {
            const [px, py, pr] = positions[i];
            ctx.fillStyle = i % 2 === 0 ? palette.lunarDust : palette.suitBack;
            ctx.globalAlpha = alphaBase * (i % 2 === 0 ? 0.95 : 0.65);
            ctx.beginPath();
            ctx.arc(px, py, pr, 0, Math.PI * 2);
            ctx.fill();
        }
    }
    ctx.restore();
}

export function drawThrusterPuffs(ctx, time, palette, lowPerf) {
    // Emits from twin backpack nozzle outlets in torso-local coords
    const nozzles = [-17.5, -12.5];
    const pulse = 0.8 + 0.3 * Math.sin(time * 36);
    ctx.save();
    for (let i = 0; i < nozzles.length; i++) {
        const nx = nozzles[i];
        const len = (i === 0 ? 15 : 12) * pulse;
        const grad = ctx.createLinearGradient(nx, 2, nx, 2 + len);
        grad.addColorStop(0, palette.thrusterCore);
        grad.addColorStop(0.55, palette.thrusterEdge);
        grad.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(nx - 2.6, 2);
        ctx.lineTo(nx + 2.6, 2);
        ctx.lineTo(nx + 0.6, 2 + len);
        ctx.lineTo(nx - 0.6, 2 + len);
        ctx.closePath();
        ctx.fill();

        if (!lowPerf) {
            ctx.fillStyle = palette.thrusterCore;
            ctx.globalAlpha = 0.45;
            ctx.beginPath();
            ctx.arc(nx, 2 + len + 2.5, 2.1, 0, Math.PI * 2);
            ctx.fill();
            ctx.globalAlpha = 1;
        }
    }
    ctx.restore();
}

export function drawBackpack(ctx, palette) {
    ctx.save();
    // Main compact life-support unit (rear side, attached flush to torso)
    roundedRectPath(ctx, -20.5, -22, 11.5, 22, 3.5);
    ctx.fillStyle = palette.packBody;
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = palette.outline;
    ctx.stroke();

    // Subtle upper panel & status LED dot
    roundedRectPath(ctx, -18.5, -18.5, 7, 8, 1.8);
    ctx.fillStyle = palette.suitFront;
    ctx.fill();
    ctx.fillStyle = palette.crestAccent;
    ctx.beginPath();
    ctx.arc(-15, -14.5, 1.4, 0, Math.PI * 2);
    ctx.fill();

    // Twin dark-slate thruster nozzle outlets
    ctx.fillStyle = palette.nozzle;
    roundedRectPath(ctx, -19.5, -1, 4, 4, 1);
    ctx.fill();
    roundedRectPath(ctx, -14.5, -1, 4, 4, 1);
    ctx.fill();
    ctx.restore();
}

export function drawTorso(ctx, palette) {
    ctx.save();
    // Rounded EVA spacesuit body (centered on hip at y=0, neck at y=-24)
    roundedRectPath(ctx, -10.5, -24, 21, 26, 7.5);
    ctx.fillStyle = palette.suitFront;
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = palette.outline;
    ctx.stroke();

    // Belt band & latch
    roundedRectPath(ctx, -10, -7, 20, 4.5, 1.6);
    ctx.fillStyle = palette.lunarDust;
    ctx.fill();
    roundedRectPath(ctx, -2.5, -7.8, 7, 6, 1.6);
    ctx.fillStyle = palette.bootSole;
    ctx.fill();

    // Chest panel with small Shooting Sky star crest
    roundedRectPath(ctx, 1, -20, 8, 8.5, 2);
    ctx.fillStyle = palette.suitBack;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = palette.packTrim;
    ctx.stroke();

    ctx.fillStyle = palette.crestAccent;
    ctx.beginPath();
    ctx.arc(5, -15.8, 2.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = palette.crestCore;
    ctx.beginPath();
    ctx.arc(5, -15.8, 1.0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
}

export function drawCollarRing(ctx, palette) {
    ctx.save();
    roundedRectPath(ctx, -9.5, -26.5, 19, 4.6, 2.2);
    ctx.fillStyle = palette.lunarDust;
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = palette.outline;
    ctx.stroke();
    ctx.restore();
}

export function drawHelmet(ctx, palette, lowPerf) {
    ctx.save();
    // Slightly oversized rounded helmet centered around (0, -39)
    roundedRectPath(ctx, -15, -52.5, 30, 27, 13);
    if (!lowPerf) {
        const hGrad = ctx.createLinearGradient(-12, -52, 12, -25);
        hGrad.addColorStop(0, palette.suitFrontBright);
        hGrad.addColorStop(0.7, palette.suitFront);
        hGrad.addColorStop(1, palette.suitBack);
        ctx.fillStyle = hGrad;
    } else {
        ctx.fillStyle = palette.suitFront;
    }
    ctx.fill();
    ctx.lineWidth = 1.9;
    ctx.strokeStyle = palette.outline;
    ctx.stroke();

    // Recessed visor bezel (side/3-4 facing right)
    ctx.beginPath();
    ctx.moveTo(0, -47.5);
    ctx.bezierCurveTo(13, -47.5, 16.5, -43, 16.5, -38.5);
    ctx.bezierCurveTo(16.5, -34, 13, -29.5, 0, -29.5);
    ctx.closePath();
    ctx.fillStyle = palette.packDark;
    ctx.fill();

    // Reflective golden-amber visor glass
    ctx.beginPath();
    ctx.moveTo(1.5, -45.8);
    ctx.bezierCurveTo(11.8, -45.8, 14.6, -42, 14.6, -38.5);
    ctx.bezierCurveTo(14.6, -35, 11.8, -31.2, 1.5, -31.2);
    ctx.closePath();
    if (!lowPerf) {
        const vGrad = ctx.createLinearGradient(2, -46, 14, -31);
        vGrad.addColorStop(0, palette.visorTop);
        vGrad.addColorStop(0.38, palette.visorMid);
        vGrad.addColorStop(0.82, palette.visorLow);
        vGrad.addColorStop(1, palette.visorDeep);
        ctx.fillStyle = vGrad;
    } else {
        ctx.fillStyle = palette.visorMid;
    }
    ctx.fill();

    // Crisp glossy highlight arc & tiny glint
    ctx.strokeStyle = palette.visorShine;
    ctx.lineWidth = 1.8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(4.2, -43.2);
    ctx.quadraticCurveTo(9.2, -42.5, 11.2, -39.4);
    ctx.stroke();
    ctx.fillStyle = palette.visorShine;
    ctx.beginPath();
    ctx.arc(3.8, -37.2, 1.15, 0, Math.PI * 2);
    ctx.fill();

    // Side ear pod
    ctx.fillStyle = palette.lunarDust;
    ctx.strokeStyle = palette.outline;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(-4, -38.5, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
}

export function drawGlove(ctx, palette, isBack) {
    ctx.save();
    ctx.fillStyle = isBack ? palette.packTrim : palette.lunarDust;
    ctx.strokeStyle = palette.outline;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(0, 0, 3.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
}

export function drawBoot(ctx, palette, isBack) {
    ctx.save();
    // Boot upper facing right
    ctx.beginPath();
    ctx.moveTo(-4.8, -3.5);
    ctx.lineTo(3.5, -3.5);
    ctx.quadraticCurveTo(8.5, -3.5, 8.5, 1);
    ctx.lineTo(8.5, 3.8);
    ctx.lineTo(-4.8, 3.8);
    ctx.closePath();
    ctx.fillStyle = isBack ? palette.suitBack : palette.suitFront;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = palette.outline;
    ctx.stroke();

    // Soft grey lunar dust scuff on lower boot
    ctx.fillStyle = palette.lunarDust;
    ctx.globalAlpha = 0.5;
    ctx.beginPath();
    ctx.ellipse(2, 1.2, 4.4, 1.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    // Dark slate sole
    roundedRectPath(ctx, -5.2, 2.2, 14.4, 3.4, 1.4);
    ctx.fillStyle = palette.bootSole;
    ctx.fill();
    ctx.restore();
}

/**
 * Draws a connected two-segment limb chain (shoulder->elbow->hand or hip->knee->boot)
 * anchored at local origin (0, 0) using fixed segment lengths so proportions stay constant.
 */
export function drawLimbChain(ctx, {
    upperLen,
    lowerLen,
    upperAngle,
    lowerAngle,
    thickness,
    fillColor,
    outlineColor,
    cuffColor,
    drawEnd
}) {
    const elbowX = Math.sin(upperAngle) * upperLen;
    const elbowY = Math.cos(upperAngle) * upperLen;
    const totalLower = upperAngle + lowerAngle;
    const endX = elbowX + Math.sin(totalLower) * lowerLen;
    const endY = elbowY + Math.cos(totalLower) * lowerLen;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Crisp outer contour
    ctx.strokeStyle = outlineColor;
    ctx.lineWidth = thickness + 2.8;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(elbowX, elbowY);
    ctx.lineTo(endX, endY);
    ctx.stroke();

    // Inner EVA suit fill
    ctx.strokeStyle = fillColor;
    ctx.lineWidth = thickness;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(elbowX, elbowY);
    ctx.lineTo(endX, endY);
    ctx.stroke();

    // Subtle joint band at elbow/knee
    ctx.fillStyle = cuffColor;
    ctx.beginPath();
    ctx.arc(elbowX, elbowY, thickness * 0.34, 0, Math.PI * 2);
    ctx.fill();

    // Connected glove or boot
    ctx.translate(endX, endY);
    if (drawEnd) {
        drawEnd(ctx, totalLower);
    }
    ctx.restore();
}

export function drawDamageRing(ctx, centerX, centerY, alpha) {
    ctx.save();
    ctx.strokeStyle = '#fb7185';
    ctx.globalAlpha = Math.max(0.2, Math.min(0.85, alpha));
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.arc(centerX, centerY, 34, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#fb7185';
    ctx.globalAlpha *= 0.14;
    ctx.beginPath();
    ctx.arc(centerX, centerY, 27, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
}

export function drawShieldBubble(ctx, centerX, centerY, width, height, pulse, lowPerf) {
    ctx.save();
    ctx.globalAlpha = 0.22 + pulse * 0.14;
    ctx.fillStyle = '#00f0ff';
    if (!lowPerf) {
        ctx.shadowColor = '#00f0ff';
        ctx.shadowBlur = 22;
    }
    ctx.beginPath();
    ctx.ellipse(centerX, centerY, width * 1.15, height * 0.62, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = 0.5 + pulse * 0.3;
    ctx.strokeStyle = '#00f0ff';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.ellipse(centerX, centerY, width * 1.15, height * 0.62, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
}
