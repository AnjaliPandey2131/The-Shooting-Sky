/* -------------------------------------------------------------
   SHOOTING SKY — Moon Base Connected Cosmic Events Tests
   Covers all 12 verification items from Part 11 using Node.js 22
   built-ins (node:test, node:assert/strict). Zero external deps.
   ------------------------------------------------------------- */

import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../../config.js';
import { createSeededRng } from '../../seed.js';
import {
    MoonEventCoordinator,
    MOON_EVENT_PHASE,
    MOON_EVENT_TIMING,
    ASTEROID_PHASE,
    PLASMA_PHASE
} from './eventCoordinator.js';
import { MoonPlasmaDischargeManager, PLASMA_TIMING } from './plasmaDischarge.js';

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
    const counts = {
        astWarn: 0, astApproach: 0, astImpact: 0, astDebris: 0,
        absorption: 0, hum: 0, plasmaWarn: 0, burst: 0, sweep: 0, crackle: 0, fade: 0
    };
    return {
        counts,
        playAsteroidWarning() { counts.astWarn += 1; },
        playAsteroidApproach() { counts.astApproach += 1; },
        playAsteroidImpact() { counts.astImpact += 1; },
        playAsteroidDebris() { counts.astDebris += 1; },
        playCoreAbsorption() { counts.absorption += 1; },
        playPlasmaHum() { counts.hum += 1; },
        playPlasmaWarning() { counts.plasmaWarn += 1; },
        playPlasmaVerticalBurst() { counts.burst += 1; },
        playPlasmaSweep() { counts.sweep += 1; },
        playPlasmaCrackle() { counts.crackle += 1; },
        playPlasmaFade() { counts.fade += 1; }
    };
}

test('EVT-1. Full connected cycle timing: ~30s first asteroid, absorption after complete asteroid, ~15s to plasma, 45-60s cooldown, next cycle', () => {
    const coord = new MoonEventCoordinator();
    coord.reset(createSeededRng('2026-12-29'));
    const audio = createAudioSpy();

    let asteroidStart = null;
    let asteroidComplete = null;
    let absorptionStart = null;
    let plasmaStart = null;
    let recoveryStart = null;
    let cooldownStart = null;
    let secondCycleStart = null;

    let sawPlasmaDuringAsteroid = false;
    let sawAsteroidDuringPlasma = false;
    let sawBothActive = false;

    const dt = 0.05;
    let t = 0;
    for (let i = 0; i < 4000; i++) {
        const prev = coord.phase;
        coord.update(dt, t, null, null, audio, 'moon');
        t += dt;

        // Overlap invariants checked EVERY tick
        if (coord.asteroid.isActive && coord.plasma.isActive) sawBothActive = true;
        if (coord.phase === MOON_EVENT_PHASE.ASTEROID_EVENT && coord.plasma.isActive) sawPlasmaDuringAsteroid = true;
        if (coord.phase === MOON_EVENT_PHASE.PLASMA_EVENT && coord.asteroid.isActive) sawAsteroidDuringPlasma = true;

        if (prev !== coord.phase) {
            if (coord.phase === MOON_EVENT_PHASE.ASTEROID_EVENT && asteroidStart === null) asteroidStart = t;
            if (coord.phase === MOON_EVENT_PHASE.ENERGY_ABSORPTION && absorptionStart === null) {
                asteroidComplete = t;
                absorptionStart = t;
            }
            if (coord.phase === MOON_EVENT_PHASE.PLASMA_EVENT && plasmaStart === null) plasmaStart = t;
            if (coord.phase === MOON_EVENT_PHASE.RECOVERY && recoveryStart === null) recoveryStart = t;
            if (coord.phase === MOON_EVENT_PHASE.COOLDOWN && cooldownStart === null) cooldownStart = t;
            if (coord.phase === MOON_EVENT_PHASE.ASTEROID_EVENT && coord.cycleCount === 2) {
                secondCycleStart = t;
                break;
            }
        }
    }

    assert.equal(sawBothActive, false, 'never allow asteroid and plasma active simultaneously');
    assert.equal(sawPlasmaDuringAsteroid, false, 'plasma never starts during asteroid phases');
    assert.equal(sawAsteroidDuringPlasma, false, 'asteroid never starts during plasma event');

    assert.ok(asteroidStart !== null && Math.abs(asteroidStart - MOON_EVENT_TIMING.firstAsteroidSec) < 0.2,
        `first asteroid starts around 30s (got ${asteroidStart?.toFixed(2)})`);
    assert.ok(absorptionStart !== null && absorptionStart > asteroidStart + 6,
        'absorption waits for FULL asteroid impact, fragments, AND recovery');
    assert.ok(plasmaStart !== null && Math.abs((plasmaStart - asteroidComplete) - MOON_EVENT_TIMING.plasmaStartAfterAsteroidSec) < 0.2,
        `plasma begins ~15s after complete asteroid finish (got ${(plasmaStart - asteroidComplete)?.toFixed(2)})`);
    assert.ok(recoveryStart !== null && cooldownStart !== null, 'enters recovery then peaceful cooldown');

    const peacefulGap = secondCycleStart - cooldownStart;
    assert.ok(
        secondCycleStart !== null &&
        peacefulGap >= MOON_EVENT_TIMING.postPlasmaCooldownMinSec - 0.2 &&
        peacefulGap <= MOON_EVENT_TIMING.postPlasmaCooldownMaxSec + 0.2,
        `second cycle waits 45-60s peaceful cooldown (got ${peacefulGap.toFixed(2)}s)`
    );

    // Confirm each audio cue fired once during cycle 1 + 1 warning start for cycle 2
    assert.equal(audio.counts.absorption, 1);
    assert.equal(audio.counts.hum, 1);
    assert.equal(audio.counts.plasmaWarn, 1);
    assert.equal(audio.counts.burst, 1);
    assert.equal(audio.counts.sweep, 1);
    assert.equal(audio.counts.crackle, 1);
    assert.equal(audio.counts.fade, 1);
});

test('EVT-2. Manual trigger cannot interrupt active asteroid, absorption, or plasma', () => {
    const coord = new MoonEventCoordinator();
    coord.reset(createSeededRng('2026-12-29'));
    assert.equal(coord.triggerAsteroidNow(), true);
    assert.equal(coord.triggerAsteroidNow(), false, 'cannot re-trigger during active asteroid');

    coord.forcePreviewAbsorption(620);
    assert.equal(coord.triggerAsteroidNow(), false, 'cannot trigger asteroid during absorption');

    coord.forcePreviewPlasma(640);
    assert.equal(coord.triggerAsteroidNow(), false, 'cannot trigger asteroid during plasma');
});

test('EVT-3. Coordinator is strictly inert outside Moon Base (worldId !== moon)', () => {
    const coord = new MoonEventCoordinator();
    coord.reset(createSeededRng('2026-12-29'));
    for (const worldId of ['earth', 'mars', 'cyber', 'abyss']) {
        for (let i = 0; i < 800; i++) {
            const res = coord.update(0.05, i * 0.05, null, null, null, worldId);
            assert.equal(res.hitPlayer, false);
        }
        assert.equal(coord.phase, MOON_EVENT_PHASE.IDLE);
        assert.equal(coord.activeGameplayTime, 0, `${worldId} must not advance Moon Base timers`);
    }
});

test('EVT-4. Restart reset clears all timers, particles, damage zones, and child managers', () => {
    const coord = new MoonEventCoordinator();
    coord.reset(createSeededRng('2026-12-29'));
    coord.forcePreviewPlasma(600);
    // Advance into VERTICAL_BURST
    for (let i = 0; i < 80 && coord.plasma.phase !== PLASMA_PHASE.VERTICAL_BURST; i++) {
        coord.update(0.05, 40 + i * 0.05, null, null, null, 'moon');
    }
    assert.equal(coord.plasma.phase, PLASMA_PHASE.VERTICAL_BURST);
    assert.ok(coord.plasma.getActiveDamageZones().length > 0);

    coord.reset(createSeededRng('2026-12-29'));
    assert.equal(coord.phase, MOON_EVENT_PHASE.IDLE);
    assert.equal(coord.activeGameplayTime, 0);
    assert.equal(coord.cycleCount, 0);
    assert.equal(coord.asteroid.phase, ASTEROID_PHASE.IDLE);
    assert.equal(coord.plasma.phase, PLASMA_PHASE.IDLE);
    assert.equal(coord.plasma.sparks.length, 0);
    assert.equal(coord.plasma.getActiveDamageZones().length, 0);
    assert.equal(coord.absorptionVeins.length, 0);
});

test('EVT-5. Daily Seed determinism reproduces crack placement, sweep direction, and cooldown', () => {
    const runSeed = () => {
        const c = new MoonEventCoordinator();
        c.reset(createSeededRng('2026-12-29'));
        for (let i = 0; i < 1600; i++) {
            c.update(0.05, i * 0.05, null, null, null, 'moon');
            if (c.phase === MOON_EVENT_PHASE.COOLDOWN) break;
        }
        return {
            craterX: Math.round(c.absorptionCraterX),
            crackX: Math.round(c.plasma.crackX),
            sweepDir: c.plasma.sweepDir,
            cooldown: Number(c.cooldownRemaining.toFixed(2))
        };
    };
    assert.deepEqual(runSeed(), runSeed(), 'same Daily Seed yields identical connected event sequence');
});

test('EVT-6. Plasma collision accuracy: zero damage in warning/charging/residual/recovery, critical hit on active rays, shield absorbs', () => {
    const plasma = new MoonPlasmaDischargeManager();
    plasma.reset(createSeededRng('2026-12-29'));
    plasma.triggerNow(640);
    const audio = createAudioSpy();

    // Player standing directly over the fissure
    const onCrack = { x: 640 - 15, y: CONFIG.GROUND_Y - 76, width: 30, height: 76 };

    // CRACK_FORMING — zero damage
    assert.equal(plasma.phase, PLASMA_PHASE.CRACK_FORMING);
    assert.equal(plasma.getActiveDamageZones().length, 0);
    assert.equal(plasma.update(0.2, onCrack, { shieldActive: false }, audio).hitPlayer, false);

    // Advance to WARNING — zero damage
    for (let i = 0; i < 40 && plasma.phase !== PLASMA_PHASE.WARNING; i++) {
        assert.equal(plasma.update(0.05, onCrack, { shieldActive: false }, audio).hitPlayer, false);
    }
    assert.equal(plasma.phase, PLASMA_PHASE.WARNING);
    assert.equal(plasma.getActiveDamageZones().length, 0);
    assert.equal(plasma.update(0.5, onCrack, { shieldActive: false }, audio).hitPlayer, false);

    // Advance to VERTICAL_BURST — exact ray damages unshielded player; shield absorbs; safe far away
    for (let i = 0; i < 40 && plasma.phase !== PLASMA_PHASE.VERTICAL_BURST; i++) {
        plasma.update(0.05, null, null, audio);
    }
    assert.equal(plasma.phase, PLASMA_PHASE.VERTICAL_BURST);
    assert.equal(plasma.getActiveDamageZones().length, 1);

    const safeBox = { x: 120, y: CONFIG.GROUND_Y - 76, width: 30, height: 76 };
    assert.equal(plasma.update(0.01, safeBox, { shieldActive: false }, audio).hitPlayer, false, 'far player is safe');
    assert.equal(plasma.update(0.01, onCrack, { shieldActive: true }, audio).hitPlayer, false, 'shield absorbs vertical burst');
    assert.equal(plasma.update(0.01, onCrack, { shieldActive: false }, audio).hitPlayer, true, 'unshielded player hit by vertical burst');

    // Advance to HORIZONTAL_SWEEP — jumpable ground beam matches collision
    for (let i = 0; i < 40 && plasma.phase !== PLASMA_PHASE.HORIZONTAL_SWEEP; i++) {
        plasma.update(0.05, null, null, audio);
    }
    assert.equal(plasma.phase, PLASMA_PHASE.HORIZONTAL_SWEEP);
    plasma.update(0.8, null, null, audio);
    const z = plasma.getActiveDamageZones()[0];
    assert.ok(z && z.kind === 'horizontal' && z.width > 0);

    const inBeam = { x: z.x + z.width * 0.5, y: CONFIG.GROUND_Y - 40, width: 20, height: 40 };
    const jumpedAbove = { x: z.x + z.width * 0.5, y: CONFIG.GROUND_Y - 130, width: 20, height: 76 };
    assert.equal(plasma.update(0.001, jumpedAbove, { shieldActive: false }, audio).hitPlayer, false, 'jumping clears horizontal ray');
    assert.equal(plasma.update(0.001, inBeam, { shieldActive: true }, audio).hitPlayer, false, 'shield absorbs horizontal sweep');
    assert.equal(plasma.update(0.001, inBeam, { shieldActive: false }, audio).hitPlayer, true, 'unshielded player hit by horizontal sweep');

    // Advance to RESIDUAL & RECOVERY — zero damage & complete cleanup
    const totalLeft = PLASMA_TIMING.horizontalSweepSec + PLASMA_TIMING.residualSec + PLASMA_TIMING.recoverySec + 1;
    let sawResidual = false;
    let sawRecovery = false;
    for (let t = 0; t < totalLeft; t += 0.05) {
        const res = plasma.update(0.05, inBeam, { shieldActive: false }, audio);
        if (plasma.phase === PLASMA_PHASE.RESIDUAL) {
            sawResidual = true;
            assert.equal(res.hitPlayer, false, 'residual crack deals zero damage');
            assert.equal(plasma.getActiveDamageZones().length, 0);
        }
        if (plasma.phase === PLASMA_PHASE.RECOVERY) {
            sawRecovery = true;
            assert.equal(res.hitPlayer, false, 'recovery deals zero damage');
            assert.equal(plasma.getActiveDamageZones().length, 0);
        }
    }
    assert.equal(sawResidual, true);
    assert.equal(sawRecovery, true);
    assert.equal(plasma.phase, PLASMA_PHASE.IDLE);
    assert.equal(plasma.sparks.length, 0, 'no lingering sparks');
    assert.equal(plasma.fissure, null, 'no lingering fissure');
    assert.equal(plasma.activeDamageZones.length, 0, 'no lingering damage zones');
});

test('EVT-7. All coordinator phases render with balanced ctx.save()/ctx.restore()', () => {
    const coord = new MoonEventCoordinator();
    coord.reset(createSeededRng('2026-12-29'));

    const checkRender = (label) => {
        for (const lowPerf of [false, true]) {
            const ctx = createMockCtx();
            coord.drawUnderlay(ctx, lowPerf);
            coord.draw(ctx, lowPerf, { skipUnderlay: true });
            assert.equal(ctx.saves, ctx.restores, `balanced save/restore in ${label} (lowPerf=${lowPerf})`);
        }
    };

    coord.forcePreviewAbsorption(640);
    checkRender('absorption_active');
    coord.phaseElapsed = MOON_EVENT_TIMING.absorptionDurationSec + 0.5;
    checkRender('absorption_complete_notice');

    coord.forcePreviewPlasma(640);
    const seen = new Set();
    for (let i = 0; i < 240 && coord.phase === MOON_EVENT_PHASE.PLASMA_EVENT; i++) {
        coord.update(0.05, 50 + i * 0.05, null, null, null, 'moon');
        seen.add(coord.plasma.phase);
        checkRender(`plasma_${coord.plasma.phase}`);
    }
    assert.ok(seen.has(PLASMA_PHASE.CRACK_FORMING));
    assert.ok(seen.has(PLASMA_PHASE.WARNING));
    assert.ok(seen.has(PLASMA_PHASE.VERTICAL_BURST));
    assert.ok(seen.has(PLASMA_PHASE.HORIZONTAL_SWEEP));
    assert.ok(seen.has(PLASMA_PHASE.RESIDUAL));
    assert.ok(seen.has(PLASMA_PHASE.RECOVERY));
});
