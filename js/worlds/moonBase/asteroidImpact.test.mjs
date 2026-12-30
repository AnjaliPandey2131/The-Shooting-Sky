/* -------------------------------------------------------------
   SHOOTING SKY — Moon Base Asteroid Impact Event Tests
   Uses Node.js 22 built-ins (node:test, node:assert/strict).
   Zero browser/Firebase/network dependencies.
   ------------------------------------------------------------- */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CONFIG } from '../../config.js';
import { createSeededRng } from '../../seed.js';
import { MoonAsteroidImpactManager, ASTEROID_PHASE } from './asteroidImpact.js';

function createMockCtx() {
    const grad = { addColorStop: () => {} };
    return {
        saves: 0,
        restores: 0,
        save() { this.saves += 1; },
        restore() { this.restores += 1; },
        translate() {},
        rotate() {},
        scale() {},
        beginPath() {},
        closePath() {},
        moveTo() {},
        lineTo() {},
        arc() {},
        ellipse() {},
        rect() {},
        roundRect() {},
        fillRect() {},
        strokeRect() {},
        fillText() {},
        clip() {},
        fill() {},
        stroke() {},
        setLineDash() {},
        createLinearGradient: () => grad,
        createRadialGradient: () => grad,
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        globalAlpha: 1,
        shadowColor: '',
        shadowBlur: 0,
        lineCap: 'round',
        font: '',
        textAlign: ''
    };
}

function createAudioSpy() {
    const counts = { warn: 0, approach: 0, impact: 0, debris: 0, hit: 0 };
    return {
        counts,
        playAsteroidWarning() { counts.warn += 1; },
        playAsteroidApproach() { counts.approach += 1; },
        playAsteroidImpact() { counts.impact += 1; },
        playAsteroidDebris() { counts.debris += 1; },
        playImpact() { counts.hit += 1; }
    };
}

test('AST-1. Full lifecycle WARNING -> APPROACH -> IMPACT -> FRAGMENTS -> RECOVERY -> IDLE with cooldown', () => {
    const mgr = new MoonAsteroidImpactManager();
    mgr.reset(createSeededRng('2026-12-29'));
    const audio = createAudioSpy();

    // Does not trigger early
    mgr.update(0.05, 5, null, null, audio);
    assert.equal(mgr.phase, ASTEROID_PHASE.IDLE);

    // Triggers at first event time (18s)
    mgr.update(0.05, 18.1, null, null, audio);
    assert.equal(mgr.phase, ASTEROID_PHASE.WARNING);

    let sawApproach = false;
    let sawImpact = false;
    let sawFragments = false;
    let sawRecovery = false;
    let shakeCount = 0;

    let t = 18.1;
    for (let step = 0; step < 900; step++) {
        const res = mgr.update(0.05, t, null, null, audio);
        t += 0.05;
        if (res.shake) shakeCount += 1;
        if (mgr.phase === ASTEROID_PHASE.APPROACH) sawApproach = true;
        if (mgr.phase === ASTEROID_PHASE.IMPACT) sawImpact = true;
        if (mgr.phase === ASTEROID_PHASE.FRAGMENTS) sawFragments = true;
        if (mgr.phase === ASTEROID_PHASE.RECOVERY) sawRecovery = true;
        if (sawRecovery && mgr.phase === ASTEROID_PHASE.IDLE) break;
    }

    assert.equal(sawApproach, true, 'entered APPROACH');
    assert.equal(sawImpact, true, 'entered IMPACT');
    assert.equal(sawFragments, true, 'entered FRAGMENTS');
    assert.equal(sawRecovery, true, 'entered RECOVERY');
    assert.equal(mgr.phase, ASTEROID_PHASE.IDLE, 'returned to IDLE');
    assert.ok(mgr.nextEventAt > t + 20, 'sensible cooldown before next event');
    assert.equal(shakeCount, 1, 'camera shake triggered exactly once');
    assert.deepEqual(audio.counts, { warn: 1, approach: 1, impact: 1, debris: 1, hit: 0 }, 'each sound plays exactly once');
    assert.equal(mgr.crater, null, 'temporary crater cleaned up');
    assert.equal(mgr.fragments.length, 0, 'no lingering fragments');
});

test('AST-2. Fragment collision damages unshielded player & shield absorbs fragment safely', () => {
    const mgr = new MoonAsteroidImpactManager();
    mgr.reset(createSeededRng('2026-12-29'));
    mgr.triggerNow(20);
    const audio = createAudioSpy();

    // Advance straight into FRAGMENTS
    for (let i = 0; i < 90 && mgr.phase !== ASTEROID_PHASE.FRAGMENTS; i++) {
        mgr.update(0.05, 20 + i * 0.05, null, null, audio);
    }
    assert.ok(mgr.fragments.length >= 9 && mgr.fragments.length <= 12, 'spawned 9-12 fragments');

    // Place hitbox directly on first fragment after grace timer
    const frag = mgr.fragments[0];
    frag.graceTimer = 0;
    const hitBox = { x: frag.x - 10, y: frag.y - 10, width: 20, height: 20 };

    // Shielded hit absorbs & destroys fragment without hurting player
    const shieldedRes = mgr.update(0.001, 25, hitBox, { shieldActive: true }, audio);
    assert.equal(shieldedRes.hitPlayer, false, 'shield absorbs fragment');

    // Unshielded hit triggers damage response
    const nextFrag = mgr.fragments[0];
    nextFrag.graceTimer = 0;
    const hitBox2 = { x: nextFrag.x - 10, y: nextFrag.y - 10, width: 20, height: 20 };
    const hitRes = mgr.update(0.001, 25.01, hitBox2, { shieldActive: false }, audio);
    assert.equal(hitRes.hitPlayer, true, 'unshielded fragment damages player');
    assert.match(hitRes.hitCause, /Asteroid Fragment/i);
});

test('AST-3. Daily Seed determinism produces identical target, side & fragments', () => {
    const run = () => {
        const m = new MoonAsteroidImpactManager();
        m.reset(createSeededRng('2026-12-29'));
        m.triggerNow(18);
        for (let i = 0; i < 85 && m.phase !== ASTEROID_PHASE.IMPACT; i++) {
            m.update(0.05, 18 + i * 0.05, null, null, null);
        }
        return {
            targetX: Math.round(m.targetX),
            side: m.approachSide,
            frags: m.fragments.map((f) => ({ vx: Math.round(f.vx), vy: Math.round(f.vy), r: Math.round(f.radius * 10), bounce: f.canBounce }))
        };
    };
    assert.deepEqual(run(), run(), 'same Daily Seed yields identical asteroid event');
});

test('AST-4. All phases render with balanced save/restore & reset clears all state', () => {
    const mgr = new MoonAsteroidImpactManager();
    mgr.reset(createSeededRng('2026-12-29'));
    mgr.triggerNow(18);

    const seen = new Set();
    for (let i = 0; i < 200; i++) {
        mgr.update(0.05, 18 + i * 0.05, null, null, null);
        seen.add(mgr.phase);
        const ctx = createMockCtx();
        mgr.draw(ctx, i % 2 === 0);
        assert.equal(ctx.saves, ctx.restores, `balanced save/restore in phase ${mgr.phase}`);
    }
    assert.ok(seen.has(ASTEROID_PHASE.WARNING));
    assert.ok(seen.has(ASTEROID_PHASE.APPROACH));
    assert.ok(seen.has(ASTEROID_PHASE.IMPACT));
    assert.ok(seen.has(ASTEROID_PHASE.FRAGMENTS));

    mgr.reset();
    assert.equal(mgr.phase, ASTEROID_PHASE.IDLE);
    assert.equal(mgr.asteroid, null);
    assert.equal(mgr.crater, null);
    assert.equal(mgr.shockwave, null);
    assert.equal(mgr.fragments.length, 0);
    assert.equal(mgr.sparks.length, 0);
    assert.equal(mgr.dust.length, 0);
});

test('AST-5. game.js gates coordinated Moon Base events (wrapping MoonAsteroidImpactManager) strictly to worldId === moon', () => {
    const gameSrc = fs.readFileSync('D:/PROJECTS/The shooting sky/js/game.js', 'utf8');
    const coordSrc = fs.readFileSync('D:/PROJECTS/The shooting sky/js/worlds/moonBase/eventCoordinator.js', 'utf8');
    assert.match(coordSrc, /new MoonAsteroidImpactManager\(\{\s*autoSchedule:\s*false\s*\}\)/, 'coordinator wraps asteroid manager cleanly');
    const updateIdx = gameSrc.indexOf('this.moonEvents.update(');
    const drawIdx = gameSrc.indexOf('this.moonEvents.draw(');
    assert.ok(updateIdx > 0 && drawIdx > 0, 'moonEvents hooks exist in game.js');
    assert.match(gameSrc.slice(updateIdx - 160, updateIdx), /this\.activeWorld\.id === 'moon'/);
    assert.match(gameSrc.slice(drawIdx - 160, drawIdx), /this\.activeWorld\.id === 'moon'/);
});
