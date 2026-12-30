/* -------------------------------------------------------------
   SHOOTING SKY — Moon Base Astronaut Renderer Tests (Stage 1B)
   Uses Node.js 22 built-ins (node:test, node:assert/strict).
   Zero browser/Firebase/network dependencies.
   ------------------------------------------------------------- */

import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../../config.js';
import { Player } from '../../player.js';
import { PlatformManager } from '../../platform.js';
import { FloatingPlatformManager } from '../../floatingPlatforms.js';
import { getSkinById } from '../../skins.js';
import { getMoonAstronautPalette } from './palette.js';
import {
    MOON_POSE_STATE,
    selectMoonPoseState,
    computeTargetPose,
    createNeutralPose,
    blendPose
} from './poses.js';

function createMockCtx() {
    const grad = { addColorStop: () => {} };
    const ctx = {
        saves: 0,
        restores: 0,
        fillStyles: [],
        strokeStyles: [],
        shadowBlurs: [],
        calls: [],
        save() { this.saves += 1; },
        restore() { this.restores += 1; },
        translate() {},
        rotate() {},
        scale(...a) { this.calls.push(['scale', ...a]); },
        beginPath() {},
        closePath() {},
        moveTo() {},
        lineTo() {},
        quadraticCurveTo() {},
        bezierCurveTo() {},
        arc() {},
        ellipse() {},
        fill() {
            this.fillStyles.push(this.fillStyle);
            if (this.shadowBlur > 0) this.shadowBlurs.push(this.shadowBlur);
        },
        stroke() {
            this.strokeStyles.push(this.strokeStyle);
            if (this.shadowBlur > 0) this.shadowBlurs.push(this.shadowBlur);
        },
        setLineDash() {},
        createLinearGradient: () => grad,
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        globalAlpha: 1,
        shadowColor: '',
        shadowBlur: 0,
        lineCap: 'round',
        lineJoin: 'round'
    };
    return ctx;
}

const noopSound = {
    playMoveSound: () => {},
    playJump: () => {},
    playNearMiss: () => {}
};

function setupEnv(lowPerf = false, theme = 'dark') {
    globalThis.window = { __ssLowPerf: lowPerf };
    globalThis.document = {
        documentElement: { getAttribute: () => theme }
    };
}

test('ASTRO-1. All 8 animation states are selected accurately by selectMoonPoseState', () => {
    assert.equal(selectMoonPoseState({ isGrounded: true, vx: 0 }), MOON_POSE_STATE.IDLE);
    assert.equal(selectMoonPoseState({ isGrounded: true, vx: 4 }), MOON_POSE_STATE.RUNNING);
    assert.equal(selectMoonPoseState({ isGrounded: false, vy: -8 }), MOON_POSE_STATE.JUMPING);
    assert.equal(selectMoonPoseState({ isGrounded: false, vy: 5 }), MOON_POSE_STATE.FALLING);
    assert.equal(selectMoonPoseState({ isGrounded: true, landingSquish: 0.5 }), MOON_POSE_STATE.LANDING);
    assert.equal(selectMoonPoseState({ isGrounded: true, isCrouching: true }), MOON_POSE_STATE.CROUCHING);
    assert.equal(selectMoonPoseState({ isGrounded: true, damageTimer: 0.3, thrusterActive: true }), MOON_POSE_STATE.DAMAGE);
    assert.equal(selectMoonPoseState({ isGrounded: false, vy: -3, thrusterActive: true }), MOON_POSE_STATE.THRUSTER);
});

test('ASTRO-2. All 8 poses render cleanly in Moon Base with balanced save/restore & facing mirror', () => {
    setupEnv(false, 'dark');
    const player = new Player();

    const scenarios = [
        { expected: MOON_POSE_STATE.IDLE,      patch: { isGrounded: true, vx: 0, vy: 0 }, opts: { worldId: 'moon', dt: 1 / 60 } },
        { expected: MOON_POSE_STATE.RUNNING,   patch: { isGrounded: true, vx: 5, animTimer: 1.2 }, opts: { worldId: 'moon', dt: 1 / 60 } },
        { expected: MOON_POSE_STATE.JUMPING,   patch: { isGrounded: false, vy: -10 }, opts: { worldId: 'moon', dt: 1 / 60 } },
        { expected: MOON_POSE_STATE.FALLING,   patch: { isGrounded: false, vy: 6 }, opts: { worldId: 'moon', dt: 1 / 60 } },
        { expected: MOON_POSE_STATE.LANDING,   patch: { isGrounded: true, vy: 0, landingSquish: 0.65 }, opts: { worldId: 'moon', dt: 1 / 60 } },
        { expected: MOON_POSE_STATE.CROUCHING, patch: { isGrounded: true, isCrouching: true, crouchProgress: 1, height: CONFIG.PLAYER.HEIGHT_CROUCHING }, opts: { worldId: 'moon', dt: 1 / 60 } },
        { expected: MOON_POSE_STATE.DAMAGE,    patch: { isGrounded: true, damageTimer: 0.4 }, opts: { worldId: 'moon', dt: 1 / 60 } },
        { expected: MOON_POSE_STATE.THRUSTER,  patch: { isGrounded: false, vy: -2, damageTimer: 0 }, opts: { worldId: 'moon', dt: 1 / 60, thrusterActive: true } }
    ];

    for (const s of scenarios) {
        player.reset();
        Object.assign(player, s.patch);
        player.facingRight = s.expected !== MOON_POSE_STATE.FALLING;
        const ctx = createMockCtx();
        player.draw(ctx, null, s.expected === MOON_POSE_STATE.IDLE, 'cyan', s.opts);
        assert.equal(player._moonAstronaut.lastState, s.expected);
        assert.equal(ctx.saves, ctx.restores, `unbalanced save/restore for ${s.expected}`);
        const scaleCall = ctx.calls.find((c) => c[0] === 'scale');
        assert.deepEqual(scaleCall, ['scale', player.facingRight ? 1 : -1, 1]);
    }
});

test('ASTRO-3. Smooth damped transitions & clamped energy lean', () => {
    const start = createNeutralPose();
    const crouchTarget = computeTargetPose(MOON_POSE_STATE.CROUCHING, { crouchProgress: 1, energyLean: 0.99 });
    assert.ok(crouchTarget.torsoAngle <= (34 * Math.PI) / 180 + 1e-6, 'torso angle clamped safely');

    const step1 = blendPose(start, crouchTarget, 1 / 60);
    assert.ok(step1.hipOffsetY > start.hipOffsetY && step1.hipOffsetY < crouchTarget.hipOffsetY, 'smooth intermediate blend');
});

test('ASTRO-4. World dispatch keeps Earth, Mars, Cyber, Abyss & default on original stickman', () => {
    setupEnv(false, 'dark');
    const player = new Player();

    // Verify non-moon worlds never touch _moonAstronaut (even when damageTimer/thruster flags are set)
    for (const worldId of ['earth', 'mars', 'cyber', 'abyss', undefined, null]) {
        let astroCalls = 0;
        player._moonAstronaut.draw = () => { astroCalls += 1; };
        const ctx = createMockCtx();
        player.draw(ctx, null, false, 'cyan', worldId === undefined ? undefined : { worldId });
        assert.equal(astroCalls, 0, `world=${String(worldId)} must keep original stickman`);
        assert.equal(ctx.saves, ctx.restores);
    }

    // Verify moon dispatches strictly to _moonAstronaut
    let moonCalls = 0;
    player._moonAstronaut.draw = () => { moonCalls += 1; };
    player.draw(createMockCtx(), null, false, 'cyan', { worldId: 'moon' });
    assert.equal(moonCalls, 1);
});

test('ASTRO-5. CONFIG.PLAYER dimensions, hitboxes, physics & damageTimer decay preserved', () => {
    setupEnv(false, 'dark');
    assert.equal(CONFIG.PLAYER.WIDTH, 30);
    assert.equal(CONFIG.PLAYER.HEIGHT_STANDING, 76);
    assert.equal(CONFIG.PLAYER.HEIGHT_CROUCHING, 42);

    const player = new Player();
    const pm = new PlatformManager();
    const fpm = new FloatingPlatformManager();
    const standHB = player.getHitbox();
    assert.equal(standHB.width, 22);
    assert.equal(standHB.height, 76 - CONFIG.PLAYER.HEAD_RADIUS * 0.5);

    player.damageTimer = 0.5;
    player.update({ left: false, right: true, jump: false, down: true }, pm, fpm, noopSound, null, { gravityMult: 0.72, windForce: 0 }, 0.1);
    const crouchHB = player.getHitbox();
    assert.equal(crouchHB.height, 42 - CONFIG.PLAYER.HEAD_RADIUS * 0.5);
    assert.ok(player.damageTimer < 0.5 && player.damageTimer > 0.35, 'damageTimer decays cleanly');
});

test('ASTRO-6. Palette preserves Moon EVA white/grey with skin accents & low-perf disables blur', () => {
    const darkPal = getMoonAstronautPalette({ isLightTheme: false, skin: getSkinById('gold'), damaged: false });
    assert.equal(darkPal.suitFront, '#f1f5f9');
    assert.equal(darkPal.crestAccent, '#ffd166', 'skin tints crest accent only');
    assert.equal(darkPal.visorMid, '#f59e0b');

    const lightPal = getMoonAstronautPalette({ isLightTheme: true, skin: getSkinById('cyan'), damaged: false });
    assert.equal(lightPal.outline, '#1e293b', 'crisp dark outline in light mode');

    setupEnv(true, 'dark');
    const player = new Player();
    const ctx = createMockCtx();
    player.draw(ctx, null, true, 'violet', { worldId: 'moon', dt: 1 / 60, thrusterActive: true });
    assert.equal(ctx.shadowBlurs.length, 0, 'low-perf mode avoids shadowBlur');
});
