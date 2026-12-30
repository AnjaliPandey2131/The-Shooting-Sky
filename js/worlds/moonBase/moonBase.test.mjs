/* -------------------------------------------------------------
   SHOOTING SKY — Moon Base Real Lunar Environment Tests (Stage 1C)
   Uses Node.js 22 built-ins (node:test, node:assert/strict).
   Zero browser/Firebase/network dependencies.
   ------------------------------------------------------------- */

import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../../config.js';
import { createSeededRng } from '../../seed.js';
import { FloatingPlatformManager, FloatingPlatformTile, TILE_STATE } from '../../floatingPlatforms.js';
import { PlatformManager } from '../../platform.js';
import { SpaceBackground } from '../../spaceBackground.js';
import { generateLunarRockGeometry, drawLunarRock } from './rockGeometry.js';
import { MoonBaseEnvironment, drawLunarGround } from './environment.js';

function createMockCtx() {
    const grad = { addColorStop: () => {} };
    return {
        saves: 0,
        restores: 0,
        fills: 0,
        strokes: 0,
        clips: 0,
        drawImages: 0,
        save() { this.saves += 1; },
        restore() { this.restores += 1; },
        translate() {},
        rotate() {},
        scale() {},
        beginPath() {},
        closePath() {},
        moveTo() {},
        lineTo() {},
        quadraticCurveTo() {},
        bezierCurveTo() {},
        arc() {},
        ellipse() {},
        rect() {},
        fillRect() { this.fills += 1; },
        strokeRect() { this.strokes += 1; },
        fillText() {},
        clip() { this.clips += 1; },
        fill() { this.fills += 1; },
        stroke() { this.strokes += 1; },
        drawImage() { this.drawImages += 1; },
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
        lineJoin: 'round',
        font: '',
        textAlign: '',
        textBaseline: ''
    };
}

function setupEnv(lowPerf = false, theme = 'dark') {
    globalThis.window = { __ssLowPerf: lowPerf };
    globalThis.document = {
        documentElement: { getAttribute: () => theme },
        createElement: () => ({ width: 0, height: 0, getContext: () => createMockCtx() })
    };
}

test('MOON-1. generateLunarRockGeometry is deterministic and produces varied silhouettes', () => {
    const a1 = generateLunarRockGeometry(12345, 110, 18);
    const a2 = generateLunarRockGeometry(12345, 110, 18);
    assert.deepEqual(a1, a2, 'same seed must yield identical rock geometry');

    const variants = new Set();
    const shapes = new Set();
    for (let s = 1; s <= 40; s++) {
        const g = generateLunarRockGeometry(s * 97, 90 + (s % 5) * 10, 18);
        variants.add(g.variant);
        shapes.add(Math.round(g.rockDepth * 10));
        assert.ok(g.craters.length >= 5, 'rock has crater detail');
        assert.ok(g.cracks.length >= 2, 'rock has hairline cracks');
        // Top landing vertices stay tightly aligned near y = 0..3
        const topPts = g.points.slice(0, 4);
        for (const p of topPts) {
            assert.ok(p.y >= -0.5 && p.y <= 3.2, `top point y=${p.y} misaligned with collision surface`);
        }
    }
    assert.ok(variants.size >= 3, 'produces multiple distinct rock variants');
    assert.ok(shapes.size >= 8, 'produces varied rock depths');
});

test('MOON-2. drawLunarRock renders all tile states & lowPerf cleanly with balanced save/restore', () => {
    setupEnv(false, 'dark');
    const tile = new FloatingPlatformTile(1, 200, 480, 120, 18, 'horizontal', 60, 0.5);
    const geo = generateLunarRockGeometry(77, tile.width, tile.height);

    for (const state of [TILE_STATE.INTACT, TILE_STATE.UNSTABLE, TILE_STATE.CRACKED, TILE_STATE.COLLAPSING]) {
        tile.state = state;
        const ctx = createMockCtx();
        drawLunarRock(ctx, tile, geo, false);
        assert.equal(ctx.saves, ctx.restores, `balanced save/restore for state ${state}`);
        assert.ok(ctx.fills >= 5 && ctx.strokes >= 3, 'rock draws layered body, craters & ledge');
    }

    const lowCtx = createMockCtx();
    tile.state = TILE_STATE.INTACT;
    drawLunarRock(lowCtx, tile, geo, true);
    assert.equal(lowCtx.saves, lowCtx.restores);
});

test('MOON-3. MoonBaseEnvironment & drawLunarGround render cleanly with balanced context stack', () => {
    setupEnv(false, 'dark');
    const env = new MoonBaseEnvironment(1280, 720);
    assert.ok(env._earthCanvas, 'pre-baked Earth canvas created');
    assert.ok(env._horizonCanvas, 'pre-baked curved lunar horizon canvas created');

    const ctx = createMockCtx();
    env.update(0.016);
    env.draw(ctx, 12);
    assert.equal(ctx.saves, ctx.restores);
    assert.ok(ctx.drawImages >= 2, 'draws pre-baked Earth and curved horizon');

    const pm = new PlatformManager();
    pm.setWorld('moon');
    const gCtx = createMockCtx();
    pm.draw(gCtx);
    assert.equal(gCtx.saves, gCtx.restores);
    assert.equal(pm.getGroundYAt(300), CONFIG.GROUND_Y, 'ground collision height unchanged');
});

test('MOON-4. FloatingPlatformManager preserves Daily Seed determinism & rock collision', () => {
    setupEnv(false, 'dark');
    const runWithSeed = () => {
        const fpm = new FloatingPlatformManager();
        fpm.reset(createSeededRng('2026-12-29'));
        fpm.setWorld('moon');
        const cfg = fpm._getPlatformConfig(10);
        for (let i = 0; i < 6; i++) fpm._spawnTile(10, cfg, null, null);
        return fpm.tiles.map((t) => ({ id: t.id, x: Math.round(t.x), y: Math.round(t.y), w: Math.round(t.width), variant: t.rockGeometry?.variant }));
    };

    const runA = runWithSeed();
    const runB = runWithSeed();
    assert.deepEqual(runA, runB, 'daily-seed rock positions & variants are strictly deterministic');
    assert.ok(runA.length >= 1, 'spawned at least one rock platform');

    // Verify player lands squarely on top collision surface of spawned rock
    const fpm = new FloatingPlatformManager();
    fpm.reset(createSeededRng('2026-12-29'));
    fpm.setWorld('moon');
    const cfg = fpm._getPlatformConfig(10);
    fpm._spawnTile(10, cfg, null, null);
    const rock = fpm.tiles[0];
    assert.equal(rock.checkPlayerLand(rock.x + rock.width / 2, rock.y + 2, 5), true);
    assert.equal(rock.checkPlayerLand(rock.x - 20, rock.y + 2, 5), false);
});

test('MOON-5. Non-moon worlds keep original background, ground tiles & floating platforms', () => {
    setupEnv(false, 'dark');
    const bg = new SpaceBackground(1280, 720);
    for (const worldId of ['earth', 'mars', 'cyber', 'abyss']) {
        let moonDraws = 0;
        bg._moonEnv.draw = () => { moonDraws += 1; };
        bg.setWorld(worldId);
        const ctx = createMockCtx();
        bg.draw(ctx, 0);
        assert.equal(moonDraws, 0, `${worldId} must not draw MoonBaseEnvironment`);

        const fpm = new FloatingPlatformManager();
        fpm.setWorld(worldId);
        fpm.tiles.push(new FloatingPlatformTile(0, 100, 500, 100, 18, 'static', 0, 0));
        fpm.draw(createMockCtx());
        assert.equal(fpm.tiles[0].rockGeometry, null, `${worldId} must not generate lunar rock geometry`);
    }
});
