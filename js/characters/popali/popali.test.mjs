/* -------------------------------------------------------------
   SHOOTING SKY — Popali & Adaptive Anti-Camping Tests
   Covers once-per-stage rule, first-30s scheduling, Earth vs Moon
   dialogue & expression assets, event priority, safe positioning,
   anti-camping thresholds/reset/non-homing lock, future-world
   gating, and balanced Canvas save/restore.
   ------------------------------------------------------------- */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
    POPALI_EXPRESSIONS,
    POPALI_DIALOGUES,
    POPALI_WORLD_PROFILES,
    isPopaliWorldEnabled
} from './dialogue.js';
import { PlayerBehaviourObserver, OBSERVER_TUNING } from './observer.js';
import { AdaptiveAntiCampingController, ANTI_CAMPING_CONFIG } from './antiCamping.js';
import { PopaliController, POPALI_PHASE, POPALI_TIMING, POPALI_TOTAL_DURATION_S } from './controller.js';
import { PopaliRenderer } from './renderer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../../..');

function makePlayer(x = 620, y = 544) {
    return { x, y, width: 30, height: 76, vx: 0, vy: 0, isGrounded: true };
}

function makeMockCtx() {
    let depth = 0;
    let maxDepth = 0;
    const noop = () => {};
    return {
        get depth() { return depth; },
        get maxDepth() { return maxDepth; },
        save() { depth++; if (depth > maxDepth) maxDepth = depth; },
        restore() { depth--; if (depth < 0) throw new Error('Unbalanced ctx.restore()'); },
        translate: noop,
        scale: noop,
        rotate: noop,
        beginPath: noop,
        closePath: noop,
        moveTo: noop,
        lineTo: noop,
        quadraticCurveTo: noop,
        arc: noop,
        ellipse: noop,
        roundRect: noop,
        fill: noop,
        stroke: noop,
        fillRect: noop,
        fillText: noop,
        drawImage: noop,
        setLineDash: noop,
        measureText: (txt) => ({ width: String(txt || '').length * 7.2 }),
        createRadialGradient: () => ({ addColorStop: noop }),
        createLinearGradient: () => ({ addColorStop: noop }),
        globalAlpha: 1,
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        font: '',
        textAlign: 'left',
        textBaseline: 'top',
        shadowBlur: 0,
        shadowColor: ''
    };
}

test('POP-1. All 14 extracted transparent expression PNG assets exist on disk', () => {
    const keys = Object.keys(POPALI_EXPRESSIONS);
    assert.equal(keys.length, 14, 'Expected exactly 14 Popali expressions');
    for (const key of keys) {
        const fullPath = path.join(rootDir, POPALI_EXPRESSIONS[key]);
        assert.ok(fs.existsSync(fullPath), `Missing Popali expression asset: ${POPALI_EXPRESSIONS[key]}`);
        const buf = fs.readFileSync(fullPath);
        assert.ok(buf.length > 10_000, `Asset ${key} looks unexpectedly small (${buf.length} bytes)`);
        // PNG signature check
        assert.deepEqual([...buf.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], `${key} is not a valid PNG`);
    }
});

test('POP-2. Earth Orbit & Moon Base enabled; Mars, Cyber Void & Abyss Ocean strictly disabled', () => {
    assert.equal(isPopaliWorldEnabled('earth'), true);
    assert.equal(isPopaliWorldEnabled('moon'), true);
    for (const futureWorld of ['mars', 'cyber', 'abyss']) {
        assert.equal(isPopaliWorldEnabled(futureWorld), false, `${futureWorld} must remain disabled`);
        assert.equal(POPALI_WORLD_PROFILES[futureWorld].enabled, false);
    }

    const ctrl = new PopaliController({ rng: () => 0.2 });
    ctrl.resetRun('mars', 0);
    for (let i = 0; i < 60; i++) {
        const res = ctrl.update(0.5, { stageIndex: 0, player: makePlayer(), energyPct: 15, bossActive: true });
        assert.equal(res.active, false);
        assert.equal(ctrl.isVisible, false);
    }
});

test('POP-3. Earth Orbit never calls the player an astronaut; Moon Base uses distinct dialogue & matching expressions', () => {
    const allExpr = new Set(Object.keys(POPALI_EXPRESSIONS));
    for (const [ev, lines] of Object.entries(POPALI_DIALOGUES.earth)) {
        for (const item of lines) {
            assert.doesNotMatch(item.text, /\bastronaut\b/i, `Earth Orbit line "${item.text}" must not say astronaut`);
            assert.ok(allExpr.has(item.expression), `Earth Orbit ${ev} references unknown expression "${item.expression}"`);
        }
    }
    let moonMentionsAstronaut = false;
    for (const [ev, lines] of Object.entries(POPALI_DIALOGUES.moon)) {
        for (const item of lines) {
            if (/\bastronaut\b/i.test(item.text)) moonMentionsAstronaut = true;
            assert.ok(allExpr.has(item.expression), `Moon Base ${ev} references unknown expression "${item.expression}"`);
        }
    }
    assert.equal(moonMentionsAstronaut, true, 'Moon Base dialogue should reflect the astronaut context');
});

test('POP-4. Strict once-per-stage rule, first-30s scheduling, and clean next-stage / restart reset', () => {
    const ctrl = new PopaliController({ rng: () => 0.4 });
    ctrl.resetRun('earth', 0);
    assert.ok(ctrl.scheduledAt >= POPALI_TIMING.SCHEDULE_MIN_S, 'Must not appear on frame 1');
    assert.ok(ctrl.scheduledAt + POPALI_TOTAL_DURATION_S <= POPALI_TIMING.FIRST_30S_WINDOW, 'Must finish within first 30s');

    let appearancesStage0 = 0;
    const player = makePlayer(620, 544);
    for (let i = 0; i < 600; i++) {
        const res = ctrl.update(0.05, { stageIndex: 0, player, energyPct: 100 });
        if (res.justStarted) appearancesStage0++;
        // Inject urgent events AFTER she already appeared — must NOT re-trigger!
        if (appearancesStage0 === 1 && i === 250) {
            ctrl.recordRarePickup(2);
            ctrl.recordBossActive();
        }
    }
    assert.equal(appearancesStage0, 1, 'Popali must appear EXACTLY once in stage 0');

    // Stage 1 unlocks ONE new appearance
    let appearancesStage1 = 0;
    for (let i = 0; i < 600; i++) {
        const res = ctrl.update(0.05, { stageIndex: 1, player, energyPct: 100 });
        if (res.justStarted) appearancesStage1++;
    }
    assert.equal(appearancesStage1, 1, 'Popali must appear EXACTLY once in stage 1');

    // Same on Moon Base
    ctrl.resetRun('moon', 0);
    let moonAppearances = 0;
    for (let i = 0; i < 600; i++) {
        const res = ctrl.update(0.05, { stageIndex: 0, player, energyPct: 100 });
        if (res.justStarted) moonAppearances++;
    }
    assert.equal(moonAppearances, 1, 'Popali must appear EXACTLY once in Moon Base stage 0');
});

test('POP-5. Event priority picks corner camping / low health / rare pickup over intro, without fabricating events', () => {
    const obs = new PlayerBehaviourObserver();
    const player = makePlayer(80, 544);
    // Simulate 4.2s left-corner camping
    for (let i = 0; i < 42; i++) obs.update(0.1, player, { energyPct: 90 });
    assert.equal(obs.cornerCampingSide, 'left');
    assert.ok(obs.getAvailableEvents().includes('corner_camping'));
    assert.ok(!obs.getAvailableEvents().includes('rare_collection'));

    const ctrl = new PopaliController({ rng: () => 0.9 });
    ctrl.resetRun('moon', 0);
    let picked = null;
    for (let i = 0; i < 120; i++) {
        const res = ctrl.update(0.1, { stageIndex: 0, player, energyPct: 90 });
        if (res.justStarted) picked = ctrl.activeEvent;
    }
    assert.equal(picked, 'corner_camping', 'Corner camping should win event priority over intro');

    // Without camping, must NEVER pick corner_camping
    const cleanCtrl = new PopaliController({ rng: () => 0.1 });
    cleanCtrl.resetRun('earth', 0);
    const activePlayer = makePlayer(600, 544);
    let cleanPicked = null;
    for (let i = 0; i < 300; i++) {
        activePlayer.x = 300 + (i % 2 === 0 ? 0 : 320);
        const res = cleanCtrl.update(0.1, { stageIndex: 0, player: activePlayer, energyPct: 95 });
        if (res.justStarted) cleanPicked = cleanCtrl.activeEvent;
    }
    assert.notEqual(cleanPicked, 'corner_camping', 'Must never falsely claim corner camping');
});

test('POP-6. Dynamic safe upper-screen placement avoids boss HUD, Moon alert, player & hazards, and stays locked', () => {
    const ctrl = new PopaliController({ rng: () => 0.5 });
    ctrl.resetRun('moon', 0);

    // Force player & hazards into top-left + Moon alert active in top-centre -> must pick top-right
    ctrl.forcePreviewAppearance('world_intro', null, {
        player: makePlayer(90, 220),
        hazards: [{ x: 110, y: 170 }],
        warnings: [],
        moonAlertActive: true,
        bossActive: false
    });
    assert.equal(ctrl.activeSlot.id, 'top-right');

    // Position stays locked throughout appearance even if player teleports underneath
    const initialSlot = { ...ctrl.activeSlot };
    ctrl.update(0.5, { stageIndex: 0, player: makePlayer(1160, 180), energyPct: 100 });
    assert.equal(ctrl.activeSlot.id, initialSlot.id);
    assert.equal(ctrl.activeSlot.x, initialSlot.x);

    // With top-left & top-right hazards, clear center -> must pick top-centre
    const ctrl2 = new PopaliController({ rng: () => 0.5 });
    ctrl2.resetRun('earth', 0);
    ctrl2.forcePreviewAppearance('world_intro', null, {
        player: makePlayer(640, 544),
        hazards: [{ x: 118, y: 180 }, { x: 1162, y: 180 }],
        warnings: [],
        moonAlertActive: false,
        bossActive: false
    });
    assert.equal(ctrl2.activeSlot.id, 'top-centre');
});

test('POP-7. Adaptive anti-camping detects both corners, resets on move, obeys cooldown & locks non-homing trajectory', () => {
    const ac = new AdaptiveAntiCampingController();
    const leftPlayer = makePlayer(60, 544);

    // No immediate attack upon entering corner
    let early = ac.update(0.5, leftPlayer, {});
    assert.equal(early.triggerAttack, false);

    // Moving away resets/decays timer before threshold
    for (let i = 0; i < 20; i++) ac.update(0.1, leftPlayer, {});
    const midPlayer = makePlayer(640, 544);
    for (let i = 0; i < 20; i++) ac.update(0.1, midPlayer, {});
    assert.equal(ac.leftCornerTimer, 0);

    // Sustained left-corner camping triggers ONE locked warning after threshold
    let trig = null;
    for (let i = 0; i < 50; i++) {
        const res = ac.update(0.1, leftPlayer, {});
        if (res.triggerAttack) {
            trig = res;
            break;
        }
    }
    assert.ok(trig && trig.warning, 'Left corner camping must schedule a warning');
    assert.equal(trig.side, 'left');
    assert.ok(trig.warning.vx !== 0 || trig.warning.vy > 0);
    assert.equal(trig.warning.duration, ANTI_CAMPING_CONFIG.WARNING_DURATION_S);

    // Locked warning does not change if player moves away afterwards
    const savedVx = trig.warning.vx;
    const savedTargetX = trig.warning.targetX;
    leftPlayer.x = 700;
    ac.update(0.5, leftPlayer, {});
    assert.equal(trig.warning.vx, savedVx);
    assert.equal(trig.warning.targetX, savedTargetX);

    // Cooldown prevents immediate second attack
    const rightPlayer = makePlayer(1200, 544);
    for (let i = 0; i < 45; i++) {
        const res = ac.update(0.1, rightPlayer, {});
        assert.equal(res.triggerAttack, false, 'Cooldown must prevent immediate follow-up');
    }

    // After cooldown expires, right corner triggers cleanly
    let rightTrig = null;
    for (let i = 0; i < 45; i++) {
        const res = ac.update(0.1, rightPlayer, {});
        if (res.triggerAttack) {
            rightTrig = res;
            break;
        }
    }
    assert.ok(rightTrig && rightTrig.side === 'right', 'Right corner camping must trigger cleanly after cooldown');
});

test('POP-8. PopaliRenderer keeps ctx.save()/ctx.restore() balanced across all phases', () => {
    const ctrl = new PopaliController({ rng: () => 0.3 });
    ctrl.resetRun('earth', 0);
    ctrl.forcePreviewAppearance('world_intro', 'top-left', { player: makePlayer(620, 544) });
    const renderer = new PopaliRenderer();
    const ctx = makeMockCtx();

    for (let step = 0; step < 110; step++) {
        ctrl.update(0.05, { stageIndex: 0, player: makePlayer(620, 544), energyPct: 100 });
        renderer.draw(ctx, ctrl.getRenderSnapshot(), { dt: 0.05, lowPerf: false, reducedMotion: false });
        assert.equal(ctx.depth, 0, `Unbalanced context stack at step ${step}`);
    }
    assert.equal(ctrl.phase, POPALI_PHASE.DONE, 'Popali should cleanly finish exit sequence');
});
