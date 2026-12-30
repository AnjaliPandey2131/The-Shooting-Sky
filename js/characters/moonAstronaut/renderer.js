/* -------------------------------------------------------------
   SHOOTING SKY — Moon Base Astronaut Renderer (Stage 1B)
   World-exclusive Canvas 2D renderer for Moon Base ('moon').
   Anchors directly to Player feet/center without altering physics
   or collision dimensions (CONFIG.PLAYER 30×76 / 30×42).
   ------------------------------------------------------------- */

import { getSkinById } from '../../skins.js';
import { getMoonAstronautPalette } from './palette.js';
import {
    MOON_POSE_STATE,
    selectMoonPoseState,
    computeTargetPose,
    createNeutralPose,
    blendPose
} from './poses.js';
import {
    drawGroundShadow,
    drawDustPuffs,
    drawThrusterPuffs,
    drawBackpack,
    drawTorso,
    drawCollarRing,
    drawHelmet,
    drawGlove,
    drawBoot,
    drawLimbChain,
    drawDamageRing,
    drawShieldBubble
} from './parts.js';

export class MoonAstronautRenderer {
    constructor() {
        this.reset();
    }

    reset() {
        this._pose = createNeutralPose();
        this._time = 0;
        this.lastState = MOON_POSE_STATE.IDLE;
    }

    /**
     * Renders the cute stylized Moon Base astronaut on the existing Canvas.
     * Coordinates are anchored strictly to Player's bottom-center feet position.
     */
    draw(ctx, player, energyManager = null, shieldActive = false, skinId = 'cyan', options = {}) {
        const dt = Number.isFinite(options.dt) && options.dt > 0 ? Math.min(options.dt, 0.1) : 1 / 60;
        this._time += dt;

        const lowPerf = Boolean(typeof window !== 'undefined' && window.__ssLowPerf);
        const isLightTheme =
            typeof document !== 'undefined' &&
            document.documentElement?.getAttribute?.('data-theme') === 'light';
        const skin = getSkinById(skinId);

        const stateName = selectMoonPoseState({
            vx: player.vx,
            vy: player.vy,
            isGrounded: player.isGrounded,
            isCrouching: player.isCrouching,
            crouchProgress: player.crouchProgress,
            landingSquish: player.landingSquish,
            damageTimer: player.damageTimer || 0,
            thrusterActive: Boolean(options.thrusterActive || player.thrusterActive)
        });
        this.lastState = stateName;

        const targetPose = computeTargetPose(stateName, {
            time: this._time,
            animTimer: player.animTimer || 0,
            crouchProgress: player.crouchProgress || 0,
            landingSquish: player.landingSquish || 0,
            energyLean: energyManager ? energyManager.lean : 0
        });
        this._pose = blendPose(this._pose, targetPose, dt);
        const p = this._pose;

        const palette = getMoonAstronautPalette({
            isLightTheme,
            skin,
            damaged: stateName === MOON_POSE_STATE.DAMAGE
        });

        // Skin motion trail behind the astronaut (matches existing Armory skins)
        if (Array.isArray(player.trail) && player.trail.length > 0) {
            for (let i = 0; i < player.trail.length; i++) {
                const pt = player.trail[i];
                const r = 3.5 + (i / player.trail.length) * 5;
                ctx.save();
                ctx.globalAlpha = Math.max(0, pt.alpha * 0.52);
                ctx.fillStyle = palette.trail;
                ctx.beginPath();
                ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
            }
        }

        // Exact feet anchor from Player's physics coordinates
        const centerX = player.x + player.width / 2;
        const feetY = player.y + player.height;
        const facing = player.facingRight ? 1 : -1;

        ctx.save();
        ctx.translate(centerX, feetY);
        ctx.scale(facing, 1);

        // 1. Ground shadow & lunar dust puffs
        drawGroundShadow(ctx, 0, player.crouchProgress || 0, Boolean(player.isGrounded), palette);
        if (p.showDust && p.dustIntensity > 0.05) {
            drawDustPuffs(ctx, p.dustIntensity, this._time, palette, stateName === MOON_POSE_STATE.RUNNING, lowPerf);
        }

        // Hip pivot (matches ~76px standing height with rounded helmet)
        const hipY = -28 + p.hipOffsetY;

        // 2. Back arm (behind torso)
        ctx.save();
        ctx.translate(2, hipY - 19);
        ctx.rotate(p.torsoAngle * 0.6);
        drawLimbChain(ctx, {
            upperLen: 10,
            lowerLen: 9,
            upperAngle: p.backArmUpper,
            lowerAngle: p.backArmLower,
            thickness: 6.2,
            fillColor: palette.suitBack,
            outlineColor: palette.outline,
            cuffColor: palette.joint,
            drawEnd: (gCtx) => drawGlove(gCtx, palette, true)
        });
        ctx.restore();

        // 3. Back leg (behind torso)
        ctx.save();
        ctx.translate(-3, hipY);
        drawLimbChain(ctx, {
            upperLen: 12.5,
            lowerLen: 12,
            upperAngle: p.backLegUpper,
            lowerAngle: p.backLegLower,
            thickness: 7.4,
            fillColor: palette.suitBack,
            outlineColor: palette.outline,
            cuffColor: palette.lunarDust,
            drawEnd: (bCtx) => drawBoot(bCtx, palette, true)
        });
        ctx.restore();

        // 4. Connected upper body group (Thruster puffs -> Backpack -> Torso -> Collar -> Helmet)
        ctx.save();
        ctx.translate(0, hipY);
        ctx.rotate(p.torsoAngle);
        if (p.showThruster) {
            drawThrusterPuffs(ctx, this._time, palette, lowPerf);
        }
        drawBackpack(ctx, palette);
        drawTorso(ctx, palette);
        drawCollarRing(ctx, palette);
        ctx.save();
        ctx.translate(0, -25);
        ctx.rotate(p.headCounterAngle);
        ctx.translate(0, 25);
        drawHelmet(ctx, palette, lowPerf);
        ctx.restore();
        ctx.restore();

        // 5. Front leg (in front of torso)
        ctx.save();
        ctx.translate(3.5, hipY);
        drawLimbChain(ctx, {
            upperLen: 12.5,
            lowerLen: 12,
            upperAngle: p.frontLegUpper,
            lowerAngle: p.frontLegLower,
            thickness: 7.6,
            fillColor: palette.suitFront,
            outlineColor: palette.outline,
            cuffColor: palette.lunarDust,
            drawEnd: (bCtx) => drawBoot(bCtx, palette, false)
        });
        ctx.restore();

        // 6. Front arm (in front of torso)
        ctx.save();
        ctx.translate(-2.5, hipY - 19);
        ctx.rotate(p.torsoAngle * 0.6);
        drawLimbChain(ctx, {
            upperLen: 10,
            lowerLen: 9,
            upperAngle: p.frontArmUpper,
            lowerAngle: p.frontArmLower,
            thickness: 6.4,
            fillColor: palette.suitFront,
            outlineColor: palette.outline,
            cuffColor: palette.joint,
            drawEnd: (gCtx) => drawGlove(gCtx, palette, false)
        });
        ctx.restore();

        ctx.restore(); // end mirrored character transform

        // 7. Damage flash ring (world-space so dash pattern never flips)
        if (p.showDamageRing) {
            const flash = 0.45 + 0.35 * Math.abs(Math.sin(this._time * 22));
            drawDamageRing(ctx, centerX, feetY + hipY - 14, flash);
        }

        // 8. Energy shield bubble (preserves existing shield gameplay cue)
        if (shieldActive) {
            const pulse = 0.5 + 0.5 * Math.sin((typeof performance !== 'undefined' ? performance.now() : Date.now()) * 0.006);
            drawShieldBubble(ctx, centerX, player.y + player.height * 0.5, player.width * 1.45, player.height * 0.96, pulse, lowPerf);
        }
    }
}
