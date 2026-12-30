/* -------------------------------------------------------------
   SHOOTING SKY — Phase 2C Step 5C: Runs Security Integration Tests
   Tests Auth + Firestore + Cloud Functions Emulators end-to-end
   strictly against project `demo-shooting-sky` on 127.0.0.1.
   Uses ONLY Node.js 22 built-ins (zero external test packages).
   ------------------------------------------------------------- */

import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
    MAX_OPEN_SESSION_AGE_MS,
    MAX_TIMED_SESSION_AGE_MS,
    resolveGameId,
    getTodayKey
} from '../config/gameRules.js';
import { calculateTrustedRunXp } from '../lib/rewards.js';
import { COMMUNITY_EVENT_ID } from '../lib/communityGuard.js';

const PROJECT_ID = 'demo-shooting-sky';
const AUTH_BASE = 'http://127.0.0.1:9099';
const FS_BASE = `http://127.0.0.1:8080/v1/projects/${PROJECT_ID}/databases/(default)/documents`;
const FN_BASE = `http://127.0.0.1:5001/${PROJECT_ID}/us-central1`;
const CALL_TIMEOUT_MS = 20000;

/* ── Minimal Emulator Helpers ───────────────────────────────── */

function toFirestoreValue(v) {
    if (v === null || v === undefined) return { nullValue: null };
    if (typeof v === 'boolean') return { booleanValue: v };
    if (typeof v === 'number') {
        return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
    }
    if (typeof v === 'string') return { stringValue: v };
    if (Array.isArray(v)) return { arrayValue: { values: v.map(toFirestoreValue) } };
    if (typeof v === 'object') {
        const fields = {};
        for (const [k, val] of Object.entries(v)) {
            if (val !== undefined) fields[k] = toFirestoreValue(val);
        }
        return { mapValue: { fields } };
    }
    return { stringValue: String(v) };
}

function fromFirestoreValue(v) {
    if (!v || typeof v !== 'object') return null;
    if ('nullValue' in v) return null;
    if ('booleanValue' in v) return v.booleanValue;
    if ('integerValue' in v) return Number(v.integerValue);
    if ('doubleValue' in v) return Number(v.doubleValue);
    if ('stringValue' in v) return v.stringValue;
    if ('timestampValue' in v) return v.timestampValue;
    if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromFirestoreValue);
    if ('mapValue' in v) {
        const out = {};
        for (const [k, val] of Object.entries(v.mapValue.fields || {})) {
            out[k] = fromFirestoreValue(val);
        }
        return out;
    }
    return null;
}

function fromFirestoreDoc(doc) {
    if (!doc?.fields) return null;
    const out = {};
    for (const [k, val] of Object.entries(doc.fields)) {
        out[k] = fromFirestoreValue(val);
    }
    return out;
}

async function createTestPlayer(tag = 'player') {
    const email = `${tag}-${randomUUID().slice(0, 8)}@emulator.local`;
    const res = await fetch(`${AUTH_BASE}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-api-key`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'TestPassword123!', returnSecureToken: true }),
        signal: AbortSignal.timeout(10000)
    });
    const body = await res.json();
    assert.equal(res.status, 200, `Auth signup failed: ${JSON.stringify(body)}`);
    const uid = body.localId;
    const idToken = body.idToken;
    await seedDoc(`users/${uid}`, {
        uid,
        displayName: `Pilot_${tag}`,
        photoURL: '',
        friendId: `SS-${uid.slice(0, 6).toUpperCase()}`,
        bestScore: 0,
        previousScore: 0,
        totalGames: 0,
        totalCompletions: 0,
        totalCoins: 0,
        totalGems: 0,
        xp: 0,
        level: 1,
        highestStage: 1,
        totalSurvivalTime: 0,
        totalNearMisses: 0,
        bestCombo: 0,
        bossesDefeated: 0,
        currentStreak: 0,
        bestStreak: 0,
        lastPlayedDate: '',
        unlockedAchievements: []
    });
    return { uid, idToken, email };
}

async function seedDoc(docPath, data) {
    const fields = {};
    for (const [k, val] of Object.entries(data)) {
        if (val !== undefined) fields[k] = toFirestoreValue(val);
    }
    const res = await fetch(`${FS_BASE}/${docPath}`, {
        method: 'PATCH',
        headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer owner'
        },
        body: JSON.stringify({ fields }),
        signal: AbortSignal.timeout(10000)
    });
    const bodyText = await res.text();
    assert.equal(res.status, 200, `seedDoc(${docPath}) failed (${res.status}): ${bodyText}`);
}

async function getDoc(docPath) {
    const res = await fetch(`${FS_BASE}/${docPath}`, {
        method: 'GET',
        headers: { Authorization: 'Bearer owner' },
        signal: AbortSignal.timeout(10000)
    });
    if (res.status === 404) return null;
    const bodyText = await res.text();
    assert.equal(res.status, 200, `getDoc(${docPath}) failed (${res.status}): ${bodyText}`);
    return fromFirestoreDoc(JSON.parse(bodyText));
}

async function callFn(name, data, idToken = null) {
    const headers = { 'Content-Type': 'application/json' };
    if (idToken) headers.Authorization = `Bearer ${idToken}`;
    const res = await fetch(`${FN_BASE}/${name}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ data }),
        signal: AbortSignal.timeout(CALL_TIMEOUT_MS)
    });
    const text = await res.text();
    let body = null;
    try { body = JSON.parse(text); } catch {}
    return { status: res.status, body, result: body?.result ?? null, error: body?.error ?? null };
}

async function backdateSession(runId, ageMs, extra = {}) {
    const existing = await getDoc(`gameSessions/${runId}`);
    assert.ok(existing, `Expected session gameSessions/${runId} to exist`);
    await seedDoc(`gameSessions/${runId}`, {
        ...existing,
        serverStartedAtMs: Date.now() - ageMs,
        ...extra
    });
}

function makeValidRun(runId, mode = 'classic', worldId = 'earth', overrides = {}) {
    const isTimed = mode === 'time_attack_60' || mode === 'time_attack_120';
    const survivalTime = mode === 'time_attack_60' ? 60 : mode === 'time_attack_120' ? 120 : 30;
    return {
        runId,
        mode,
        worldId,
        score: isTimed ? 4500 : 1800,
        coinsCollected: 12,
        gemsCollected: 1,
        netGemsDelta: 1,
        survivalTime,
        energyRemaining: 50,
        nearMissCount: 2,
        maxCombo: 3,
        bossesDefeated: 0,
        gameStatus: 'completed',
        ...overrides
    };
}

/* ── GROUP A: Authentication & Session Creation ─────────────── */

test('A1. Unauthenticated startGameSession is rejected (401 UNAUTHENTICATED)', async () => {
    const res = await callFn('startGameSession', { mode: 'classic', worldId: 'earth' }, null);
    assert.equal(res.status, 401);
    assert.equal(res.error?.status, 'UNAUTHENTICATED');
});

test('A2–A8. Valid sessions for all 5 modes, invalid mode/world rejected, seedKey checks', async () => {
    const p = await createTestPlayer('groupA');
    const modes = ['classic', 'challenge', 'daily_seed', 'time_attack_60', 'time_attack_120'];
    const today = getTodayKey();

    for (const mode of modes) {
        const res = await callFn('startGameSession', { mode, worldId: 'earth' }, p.idToken);
        assert.equal(res.status, 200, `mode ${mode} failed: ${JSON.stringify(res.body)}`);
        assert.ok(res.result?.runId?.length >= 8);
        assert.equal(res.result.mode, mode);
        assert.equal(res.result.worldId, 'earth');

        const sess = await getDoc(`gameSessions/${res.result.runId}`);
        assert.ok(sess, `session doc missing for ${mode}`);
        assert.equal(sess.uid, p.uid);
        assert.equal(sess.runId, res.result.runId);
        assert.equal(sess.mode, mode);
        assert.equal(sess.worldId, 'earth');
        assert.equal(sess.consumed, false);
        assert.equal(typeof sess.serverStartedAtMs, 'number');

        if (mode === 'daily_seed') {
            assert.equal(sess.seedKey, today);
            assert.equal(res.result.seedKey, today);
        } else {
            assert.equal(sess.seedKey, null);
            assert.equal(res.result.seedKey, null);
        }
    }

    const badMode = await callFn('startGameSession', { mode: 'god_mode', worldId: 'earth' }, p.idToken);
    assert.equal(badMode.status, 400);
    assert.equal(badMode.error?.status, 'INVALID_ARGUMENT');

    const badWorld = await callFn('startGameSession', { mode: 'classic', worldId: 'pluto' }, p.idToken);
    assert.equal(badWorld.status, 400);
    assert.equal(badWorld.error?.status, 'INVALID_ARGUMENT');
});

/* ── GROUP B: Valid Game Result Submissions (All 5 Modes) ───── */

test('B. Valid submissions succeed for all 5 modes and write expected leaderboards', async () => {
    const p = await createTestPlayer('groupB');
    const lbExpect = {
        classic: (uid) => `leaderboard/${uid}`,
        challenge: (uid) => `leaderboard_challenge/${uid}`,
        daily_seed: (uid, seed) => `leaderboard_daily_seed/${seed}_${uid}`,
        time_attack_60: (uid) => `leaderboard_time_attack/${uid}_60`,
        time_attack_120: (uid) => `leaderboard_time_attack/${uid}_120`
    };

    for (const mode of Object.keys(lbExpect)) {
        const s = await callFn('startGameSession', { mode, worldId: 'earth' }, p.idToken);
        assert.equal(s.status, 200);
        const runId = s.result.runId;
        const seedKey = s.result.seedKey;
        await backdateSession(runId, 180_000);

        const payload = makeValidRun(runId, mode, 'earth', mode === 'daily_seed' ? { seedKey } : {});
        const sub = await callFn('submitGameRun', payload, p.idToken);
        assert.equal(sub.status, 200, `${mode} submit failed: ${JSON.stringify(sub.body)}`);
        assert.equal(sub.result.alreadySaved, false);

        const runDoc = await getDoc(`users/${p.uid}/gameRuns/${runId}`);
        assert.ok(runDoc, `runDoc missing for ${mode}`);
        assert.equal(runDoc.userId, p.uid);
        assert.equal(runDoc.runId, runId);
        assert.equal(runDoc.mode, mode);
        assert.equal(runDoc.gameId, resolveGameId('earth', mode));

        const sessDoc = await getDoc(`gameSessions/${runId}`);
        assert.equal(sessDoc.consumed, true);

        const lbDoc = await getDoc(lbExpect[mode](p.uid, seedKey));
        assert.ok(lbDoc, `leaderboard doc missing for ${mode}`);
        assert.equal(lbDoc.uid, p.uid);
    }
});

/* ── GROUP C: Session Security & Exact Expiration Boundaries ── */

test('C1–C9. Missing/malformed/nonexistent/foreign/mismatched/bad-timestamp sessions rejected', async () => {
    const a = await createTestPlayer('groupC_A');
    const b = await createTestPlayer('groupC_B');

    // C1: missing runId
    const c1 = await callFn('submitGameRun', makeValidRun('', 'classic'), a.idToken);
    assert.equal(c1.status, 400);
    assert.equal(c1.error?.status, 'INVALID_ARGUMENT');

    // C2: malformed runId
    const c2 = await callFn('submitGameRun', makeValidRun('bad!', 'classic'), a.idToken);
    assert.equal(c2.status, 400);

    // C3: nonexistent runId
    const c3 = await callFn('submitGameRun', makeValidRun(randomUUID(), 'classic'), a.idToken);
    assert.equal(c3.status, 400);
    assert.equal(c3.error?.status, 'FAILED_PRECONDITION');

    // Create A's session
    const sA = await callFn('startGameSession', { mode: 'classic', worldId: 'earth' }, a.idToken);
    const runIdA = sA.result.runId;
    await backdateSession(runIdA, 60_000);

    // C4: B submits A's runId
    const c4 = await callFn('submitGameRun', makeValidRun(runIdA, 'classic'), b.idToken);
    assert.equal(c4.status, 403);
    assert.equal(c4.error?.status, 'PERMISSION_DENIED');

    // C5: mode mismatch
    const c5 = await callFn('submitGameRun', makeValidRun(runIdA, 'challenge'), a.idToken);
    assert.equal(c5.status, 400);
    assert.equal(c5.error?.status, 'INVALID_ARGUMENT');

    // C6: world mismatch
    const c6 = await callFn('submitGameRun', makeValidRun(runIdA, 'classic', 'cyber'), a.idToken);
    assert.equal(c6.status, 400);
    assert.equal(c6.error?.status, 'INVALID_ARGUMENT');

    // C7–C9: missing, invalid, and future timestamps
    await seedDoc(`gameSessions/${runIdA}`, {
        runId: runIdA, uid: a.uid, mode: 'classic', worldId: 'earth', seedKey: null, consumed: false
    });
    const c7 = await callFn('submitGameRun', makeValidRun(runIdA, 'classic'), a.idToken);
    assert.equal(c7.error?.status, 'FAILED_PRECONDITION');

    await seedDoc(`gameSessions/${runIdA}`, {
        runId: runIdA, uid: a.uid, mode: 'classic', worldId: 'earth', seedKey: null, consumed: false,
        serverStartedAtMs: -100
    });
    const c8 = await callFn('submitGameRun', makeValidRun(runIdA, 'classic'), a.idToken);
    assert.equal(c8.error?.status, 'FAILED_PRECONDITION');

    await seedDoc(`gameSessions/${runIdA}`, {
        runId: runIdA, uid: a.uid, mode: 'classic', worldId: 'earth', seedKey: null, consumed: false,
        serverStartedAtMs: Date.now() + 60_000
    });
    const c9 = await callFn('submitGameRun', makeValidRun(runIdA, 'classic'), a.idToken);
    assert.equal(c9.error?.status, 'FAILED_PRECONDITION');

    // Verify rejected submissions never created a run record
    assert.equal(await getDoc(`users/${a.uid}/gameRuns/${runIdA}`), null);
    assert.equal(await getDoc(`users/${b.uid}/gameRuns/${runIdA}`), null);
});

test('C10–C11. Session expiration boundaries (4h open modes, 30m timed modes)', async () => {
    const p = await createTestPlayer('groupC_TTL');

    // Classic expired (>4h) rejected; within 4h succeeds
    const s1 = await callFn('startGameSession', { mode: 'classic', worldId: 'earth' }, p.idToken);
    await backdateSession(s1.result.runId, MAX_OPEN_SESSION_AGE_MS + 5_000);
    const exp1 = await callFn('submitGameRun', makeValidRun(s1.result.runId, 'classic'), p.idToken);
    assert.equal(exp1.error?.status, 'FAILED_PRECONDITION');

    const s2 = await callFn('startGameSession', { mode: 'classic', worldId: 'earth' }, p.idToken);
    await backdateSession(s2.result.runId, MAX_OPEN_SESSION_AGE_MS - 60_000);
    const ok2 = await callFn('submitGameRun', makeValidRun(s2.result.runId, 'classic'), p.idToken);
    assert.equal(ok2.status, 200);

    // Time Attack 60 expired (>30m) rejected; within 30m succeeds
    const s3 = await callFn('startGameSession', { mode: 'time_attack_60', worldId: 'earth' }, p.idToken);
    await backdateSession(s3.result.runId, MAX_TIMED_SESSION_AGE_MS + 5_000);
    const exp3 = await callFn('submitGameRun', makeValidRun(s3.result.runId, 'time_attack_60'), p.idToken);
    assert.equal(exp3.error?.status, 'FAILED_PRECONDITION');

    const s4 = await callFn('startGameSession', { mode: 'time_attack_60', worldId: 'earth' }, p.idToken);
    await backdateSession(s4.result.runId, MAX_TIMED_SESSION_AGE_MS - 60_000);
    const ok4 = await callFn('submitGameRun', makeValidRun(s4.result.runId, 'time_attack_60'), p.idToken);
    assert.equal(ok4.status, 200);
});

/* ── GROUP D: Daily Seed Security ───────────────────────────── */

test('D1–D8. Daily Seed pins strictly to session.seedKey and rejects forged dates', async () => {
    const p = await createTestPlayer('groupD');
    const s = await callFn('startGameSession', { mode: 'daily_seed', worldId: 'earth' }, p.idToken);
    const issuedSeed = s.result.seedKey;
    const runId = s.result.runId;
    await backdateSession(runId, 60_000);

    // D3: forged past seedKey rejected
    const past = await callFn('submitGameRun', makeValidRun(runId, 'daily_seed', 'earth', { seedKey: '2020-01-01' }), p.idToken);
    assert.equal(past.status, 400);
    assert.equal(past.error?.status, 'INVALID_ARGUMENT');
    assert.equal(await getDoc(`leaderboard_daily_seed/2020-01-01_${p.uid}`), null);

    // D4: forged future seedKey rejected
    const future = await callFn('submitGameRun', makeValidRun(runId, 'daily_seed', 'earth', { seedKey: '2099-12-31' }), p.idToken);
    assert.equal(future.status, 400);
    assert.equal(await getDoc(`leaderboard_daily_seed/2099-12-31_${p.uid}`), null);

    // D5 & D6: missing / malformed session seedKey rejected
    await backdateSession(runId, 60_000, { seedKey: null });
    assert.equal((await callFn('submitGameRun', makeValidRun(runId, 'daily_seed', 'earth', { seedKey: issuedSeed }), p.idToken)).status, 400);
    await backdateSession(runId, 60_000, { seedKey: 'not-a-date' });
    assert.equal((await callFn('submitGameRun', makeValidRun(runId, 'daily_seed', 'earth', { seedKey: issuedSeed }), p.idToken)).status, 400);

    // D2: restore valid session seedKey & submit with omitted client seedKey -> pins to issuedSeed
    await backdateSession(runId, 60_000, { seedKey: issuedSeed });
    const ok = await callFn('submitGameRun', makeValidRun(runId, 'daily_seed', 'earth'), p.idToken);
    assert.equal(ok.status, 200);
    const lbDoc = await getDoc(`leaderboard_daily_seed/${issuedSeed}_${p.uid}`);
    assert.ok(lbDoc);
    assert.equal(lbDoc.seedKey, issuedSeed);

    // D8: classic run cannot write to daily_seed leaderboard via forged seedKey
    const sc = await callFn('startGameSession', { mode: 'classic', worldId: 'earth' }, p.idToken);
    await backdateSession(sc.result.runId, 60_000);
    await callFn('submitGameRun', makeValidRun(sc.result.runId, 'classic', 'earth', { seedKey: '2030-05-05' }), p.idToken);
    assert.equal(await getDoc(`leaderboard_daily_seed/2030-05-05_${p.uid}`), null);
});

/* ── GROUP E: Reward & XP Security ──────────────────────────── */

test('E1–E10. Client-supplied xpEarned/bonusXp/level/bonusCoinsEarned are ignored', async () => {
    const p1 = await createTestPlayer('groupE1');
    const p2 = await createTestPlayer('groupE2');

    const s1 = await callFn('startGameSession', { mode: 'classic', worldId: 'earth' }, p1.idToken);
    const s2 = await callFn('startGameSession', { mode: 'classic', worldId: 'earth' }, p2.idToken);
    await backdateSession(s1.result.runId, 60_000);
    await backdateSession(s2.result.runId, 60_000);

    const cleanRes = await callFn('submitGameRun', makeValidRun(s1.result.runId, 'classic', 'earth', { bonusXp: 0 }), p1.idToken);
    const spoofRes = await callFn('submitGameRun', makeValidRun(s2.result.runId, 'classic', 'earth', {
        bonusXp: 250,
        xpEarned: 999999,
        level: 99,
        bonusCoinsEarned: 999999
    }), p2.idToken);

    assert.equal(cleanRes.status, 200);
    assert.equal(spoofRes.status, 200);
    assert.equal(cleanRes.result.xpEarned, spoofRes.result.xpEarned);

    const expectedXp = calculateTrustedRunXp({
        mode: 'classic', score: 1800, survivalTime: 30, coinsCollected: 12,
        nearMissCount: 2, bossesDefeated: 0, completionStatus: 'completed'
    });
    assert.equal(cleanRes.result.xpEarned, expectedXp);

    const user2 = await getDoc(`users/${p2.uid}`);
    assert.ok(user2.level < 99);
    assert.ok(user2.totalCoins < 1000);
});

/* ── GROUP F: Invalid & Impossible Gameplay Data ────────────── */

test('F. Rejects negative/impossible gameplay values', async () => {
    const p = await createTestPlayer('groupF');
    const s = await callFn('startGameSession', { mode: 'classic', worldId: 'earth' }, p.idToken);
    await backdateSession(s.result.runId, 10_000);
    const id = s.result.runId;

    const badCases = [
        { score: -10 },
        { coinsCollected: -1 },
        { gemsCollected: -1 },
        { survivalTime: -5 },
        { survivalTime: 500 }, // exceeds 10s elapsed wall-clock
        { coinsCollected: 5000 },
        { gemsCollected: 50 },
        { netGemsDelta: 50, gemsCollected: 1 }
    ];
    for (const bad of badCases) {
        const res = await callFn('submitGameRun', makeValidRun(id, 'classic', 'earth', bad), p.idToken);
        assert.equal(res.status, 400, `Expected 400 for ${JSON.stringify(bad)}, got ${res.status}`);
        assert.equal(res.error?.status, 'INVALID_ARGUMENT');
    }
    assert.equal(await getDoc(`users/${p.uid}/gameRuns/${id}`), null);
});

/* ── GROUP G: Duplicate & Concurrent Submissions ────────────── */

test('G1–G8. Sequential & concurrent duplicates are idempotent (single reward application)', async () => {
    const p = await createTestPlayer('groupG');
    const s = await callFn('startGameSession', { mode: 'classic', worldId: 'earth' }, p.idToken);
    const runId = s.result.runId;
    await backdateSession(runId, 60_000);
    const payload = makeValidRun(runId, 'classic', 'earth');

    // G7: 3 concurrent identical submissions
    const [r1, r2, r3] = await Promise.all([
        callFn('submitGameRun', payload, p.idToken),
        callFn('submitGameRun', payload, p.idToken),
        callFn('submitGameRun', payload, p.idToken)
    ]);
    for (const r of [r1, r2, r3]) {
        assert.equal(r.status, 200, `Concurrent submit failed: ${JSON.stringify(r.body)}`);
    }
    const savedCount = [r1, r2, r3].filter((r) => r.result.alreadySaved === false).length;
    const dupCount = [r1, r2, r3].filter((r) => r.result.alreadySaved === true).length;
    assert.equal(savedCount, 1, `Expected exactly 1 initial save, got ${savedCount}`);
    assert.equal(dupCount, 2, `Expected exactly 2 idempotent duplicates, got ${dupCount}`);

    // G2: Sequential duplicate after consumption
    const seqDup = await callFn('submitGameRun', payload, p.idToken);
    assert.equal(seqDup.status, 200);
    assert.equal(seqDup.result.alreadySaved, true);

    const userAfter = await getDoc(`users/${p.uid}`);
    assert.equal(userAfter.totalGames, 1);
    assert.equal(userAfter.totalCoins, 12 + (r1.result.bonusCoinsEarned || r2.result.bonusCoinsEarned || r3.result.bonusCoinsEarned || 0));

    // Verify single community contribution doc created
    const contrib = await getDoc(`community/${COMMUNITY_EVENT_ID}/contributions/${p.uid}_${runId}`);
    assert.ok(contrib);
});

/* ── GROUP H: Rate Limiting ─────────────────────────────────── */

test('H. startGameSession enforces 12 req/60s rate limit (13th rejected with RESOURCE_EXHAUSTED)', async () => {
    const p = await createTestPlayer('groupH');
    let lastRes = null;
    for (let i = 1; i <= 13; i++) {
        lastRes = await callFn('startGameSession', { mode: 'classic', worldId: 'earth' }, p.idToken);
        if (i <= 12) {
            assert.equal(lastRes.status, 200, `Request ${i} should succeed, got ${lastRes.status}`);
        }
    }
    assert.equal(lastRes.status, 429);
    assert.equal(lastRes.error?.status, 'RESOURCE_EXHAUSTED');
});

test('H2. submitGameRun enforces 10 req/60s rate limit (11th rejected with RESOURCE_EXHAUSTED)', async () => {
    const p = await createTestPlayer('groupH2');
    const before = await getDoc(`users/${p.uid}`);
    const fakeRunId = randomUUID();

    for (let i = 1; i <= 10; i++) {
        const res = await callFn('submitGameRun', makeValidRun(fakeRunId, 'classic', 'earth'), p.idToken);
        assert.equal(res.status, 400, `Request ${i} expected 400 FAILED_PRECONDITION, got ${res.status}: ${JSON.stringify(res.body)}`);
        assert.equal(res.error?.status, 'FAILED_PRECONDITION');
    }

    const res11 = await callFn('submitGameRun', makeValidRun(fakeRunId, 'classic', 'earth'), p.idToken);
    assert.equal(res11.status, 429, `Request 11 expected 429 RESOURCE_EXHAUSTED, got ${res11.status}: ${JSON.stringify(res11.body)}`);
    assert.equal(res11.error?.status, 'RESOURCE_EXHAUSTED');

    // Verify zero side effects
    const after = await getDoc(`users/${p.uid}`);
    assert.deepEqual(after, before);
    assert.equal(await getDoc(`users/${p.uid}/gameRuns/${fakeRunId}`), null);
    assert.equal(await getDoc(`leaderboard/${p.uid}`), null);
});

/* ── GROUP I: Explicit Before/After Rejected-Submission Integrity ─ */

test('I. Rejected submissions leave player balances, stats, sessions, and leaderboards unchanged', async () => {
    const snapshotPlayer = async (uid) => {
        const u = await getDoc(`users/${uid}`);
        return {
            xp: u.xp,
            totalCoins: u.totalCoins,
            totalGems: u.totalGems,
            totalGames: u.totalGames,
            bestScore: u.bestScore,
            highestStage: u.highestStage
        };
    };

    // 1. Foreign player's session submission
    const owner = await createTestPlayer('groupI_owner');
    const attacker = await createTestPlayer('groupI_attacker');
    const ownerBefore = await snapshotPlayer(owner.uid);
    const attackerBefore = await snapshotPlayer(attacker.uid);
    const sOwn = await callFn('startGameSession', { mode: 'classic', worldId: 'earth' }, owner.idToken);
    await backdateSession(sOwn.result.runId, 60_000);

    const foreignRes = await callFn('submitGameRun', makeValidRun(sOwn.result.runId, 'classic', 'earth'), attacker.idToken);
    assert.equal(foreignRes.status, 403);
    assert.equal(foreignRes.error?.status, 'PERMISSION_DENIED');
    assert.deepEqual(await snapshotPlayer(owner.uid), ownerBefore);
    assert.deepEqual(await snapshotPlayer(attacker.uid), attackerBefore);
    assert.equal((await getDoc(`gameSessions/${sOwn.result.runId}`)).consumed, false);
    assert.equal(await getDoc(`users/${owner.uid}/gameRuns/${sOwn.result.runId}`), null);
    assert.equal(await getDoc(`users/${attacker.uid}/gameRuns/${sOwn.result.runId}`), null);
    assert.equal(await getDoc(`leaderboard/${owner.uid}`), null);
    assert.equal(await getDoc(`leaderboard/${attacker.uid}`), null);

    // 2. Expired session submission (> 4h)
    const expPlayer = await createTestPlayer('groupI_expired');
    const expBefore = await snapshotPlayer(expPlayer.uid);
    const sExp = await callFn('startGameSession', { mode: 'classic', worldId: 'earth' }, expPlayer.idToken);
    await backdateSession(sExp.result.runId, MAX_OPEN_SESSION_AGE_MS + 10_000);

    const expRes = await callFn('submitGameRun', makeValidRun(sExp.result.runId, 'classic', 'earth'), expPlayer.idToken);
    assert.equal(expRes.error?.status, 'FAILED_PRECONDITION');
    assert.deepEqual(await snapshotPlayer(expPlayer.uid), expBefore);
    assert.equal((await getDoc(`gameSessions/${sExp.result.runId}`)).consumed, false);
    assert.equal(await getDoc(`users/${expPlayer.uid}/gameRuns/${sExp.result.runId}`), null);
    assert.equal(await getDoc(`leaderboard/${expPlayer.uid}`), null);

    // 3. Forged Daily Seed submission
    const dsPlayer = await createTestPlayer('groupI_daily');
    const dsBefore = await snapshotPlayer(dsPlayer.uid);
    const sDs = await callFn('startGameSession', { mode: 'daily_seed', worldId: 'earth' }, dsPlayer.idToken);
    await backdateSession(sDs.result.runId, 60_000);

    const dsRes = await callFn('submitGameRun', makeValidRun(sDs.result.runId, 'daily_seed', 'earth', { seedKey: '2020-01-01' }), dsPlayer.idToken);
    assert.equal(dsRes.status, 400);
    assert.equal(dsRes.error?.status, 'INVALID_ARGUMENT');
    assert.deepEqual(await snapshotPlayer(dsPlayer.uid), dsBefore);
    assert.equal((await getDoc(`gameSessions/${sDs.result.runId}`)).consumed, false);
    assert.equal(await getDoc(`users/${dsPlayer.uid}/gameRuns/${sDs.result.runId}`), null);
    assert.equal(await getDoc(`leaderboard_daily_seed/2020-01-01_${dsPlayer.uid}`), null);
    assert.equal(await getDoc(`leaderboard_daily_seed/${sDs.result.seedKey}_${dsPlayer.uid}`), null);

    // 4. Impossible gameplay-value submission
    const impPlayer = await createTestPlayer('groupI_impossible');
    const impBefore = await snapshotPlayer(impPlayer.uid);
    const sImp = await callFn('startGameSession', { mode: 'classic', worldId: 'earth' }, impPlayer.idToken);
    await backdateSession(sImp.result.runId, 60_000);

    const impRes = await callFn('submitGameRun', makeValidRun(sImp.result.runId, 'classic', 'earth', {
        score: 9_999_999,
        coinsCollected: 5000
    }), impPlayer.idToken);
    assert.equal(impRes.status, 400);
    assert.equal(impRes.error?.status, 'INVALID_ARGUMENT');
    assert.deepEqual(await snapshotPlayer(impPlayer.uid), impBefore);
    assert.equal((await getDoc(`gameSessions/${sImp.result.runId}`)).consumed, false);
    assert.equal(await getDoc(`users/${impPlayer.uid}/gameRuns/${sImp.result.runId}`), null);
    assert.equal(await getDoc(`leaderboard/${impPlayer.uid}`), null);
});
