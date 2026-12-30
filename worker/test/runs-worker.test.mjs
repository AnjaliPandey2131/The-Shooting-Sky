/* -------------------------------------------------------------
   SHOOTING SKY — Phase 3C: Worker Runs Endpoints Test Suite
   Tests POST /api/startGameSession & POST /api/submitGameRun
   using an in-memory Firestore REST mock (with preconditions,
   updateMasks, updateTransforms, rollback & conflict injection).
   ZERO real Firebase credentials, ZERO live network calls.
   ------------------------------------------------------------- */

import test from 'node:test';
import assert from 'node:assert/strict';
import { createFirestoreRestClient } from '../src/firestore/restClient.js';
import { decodeFields } from '../src/firestore/codec.js';
import { handleStartGameSession, handleSubmitGameRun } from '../src/handlers/runs.js';
import workerEntry from '../src/index.js';
import {
    MAX_OPEN_SESSION_AGE_MS,
    MAX_TIMED_SESSION_AGE_MS
} from '../../functions/config/gameRules.js';

function jsonRes(body, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' }
    });
}

/**
 * Minimal faithful in-memory Firestore REST v1 mock server.
 * Supports getDocument, :runQuery, :beginTransaction, :rollback, :commit
 * (with currentDocument exists preconditions, updateMask merging,
 * and REQUEST_TIME transforms). Also supports one-shot ABORTED injection.
 */
function createMockFirestoreServer({
    projectId = 'shooting-sky-staging',
    initialDocs = {},
    nowMs = () => 1_767_000_000_000
} = {}) {
    const docs = new Map(); // docPath -> plain JS object
    const txSnapshots = new Map(); // txId -> Map snapshot
    const txLog = [];
    let txSeq = 0;
    let injectAbortOnNextCommit = false;
    let abortCount = 0;

    const seed = (path, data) => {
        docs.set(path, structuredClone(data));
    };
    for (const [k, v] of Object.entries(initialDocs)) seed(k, v);

    const encodeRaw = (val) => {
        if (val === null || val === undefined) return { nullValue: null };
        if (typeof val === 'boolean') return { booleanValue: val };
        if (typeof val === 'string') return { stringValue: val };
        if (typeof val === 'bigint') return { integerValue: val.toString() };
        if (typeof val === 'number') {
            return Number.isInteger(val) && Number.isSafeInteger(val)
                ? { integerValue: String(val) }
                : { doubleValue: val };
        }
        if (val instanceof Date) return { timestampValue: val.toISOString() };
        if (Array.isArray(val)) {
            return { arrayValue: val.length ? { values: val.map(encodeRaw) } : {} };
        }
        if (typeof val === 'object') {
            const fields = {};
            for (const [k, v] of Object.entries(val)) {
                if (v !== undefined) fields[k] = encodeRaw(v);
            }
            return { mapValue: Object.keys(fields).length ? { fields } : {} };
        }
        return { nullValue: null };
    };

    const extractPath = (fullName) => {
        const idx = fullName.indexOf('/documents/');
        return fullName.slice(idx + '/documents/'.length).split('/').map(decodeURIComponent).join('/');
    };

    const getByDotPath = (obj, fieldPath) => {
        const parts = fieldPath.split('.');
        let cur = obj;
        for (const p of parts) {
            if (!cur || typeof cur !== 'object' || !(p in cur)) return undefined;
            cur = cur[p];
        }
        return cur;
    };

    const setByDotPath = (obj, fieldPath, value) => {
        const parts = fieldPath.split('.');
        let cur = obj;
        for (let i = 0; i < parts.length - 1; i++) {
            const p = parts[i];
            if (!cur[p] || typeof cur[p] !== 'object' || Array.isArray(cur[p])) cur[p] = {};
            cur = cur[p];
        }
        cur[parts[parts.length - 1]] = value;
    };

    const fetchFn = async (url, init) => {
        const method = (init?.method || 'GET').toUpperCase();
        const body = init?.body ? JSON.parse(init.body) : null;

        if (method === 'GET') {
            const [base] = url.split('?');
            const path = extractPath(base);
            const rec = docs.get(path);
            if (!rec) return jsonRes({ error: { status: 'NOT_FOUND', message: 'not found' } }, 404);
            const fields = {};
            for (const [k, v] of Object.entries(rec)) fields[k] = encodeRaw(v);
            return jsonRes({
                name: `projects/${projectId}/databases/(default)/documents/${path}`,
                fields,
                createTime: new Date(nowMs()).toISOString(),
                updateTime: new Date(nowMs()).toISOString()
            });
        }

        if (url.endsWith(':beginTransaction')) {
            txSeq += 1;
            const txId = `tx-${txSeq}`;
            txSnapshots.set(txId, structuredClone(docs));
            txLog.push({ op: 'begin', txId, retryTransaction: body?.options?.readWrite?.retryTransaction || null });
            return jsonRes({ transaction: txId });
        }

        if (url.endsWith(':rollback')) {
            txSnapshots.delete(body?.transaction);
            txLog.push({ op: 'rollback', txId: body?.transaction });
            return jsonRes({});
        }

        if (url.endsWith(':commit')) {
            const txId = body?.transaction || null;
            txLog.push({ op: 'commit', txId, writeCount: (body?.writes || []).length });

            if (txId && injectAbortOnNextCommit) {
                injectAbortOnNextCommit = false;
                abortCount += 1;
                return jsonRes({ error: { status: 'ABORTED', message: 'simulated contention' } }, 409);
            }

            // Validate all preconditions atomically before applying any write
            const staged = structuredClone(docs);
            for (const w of body?.writes || []) {
                if (w.delete) {
                    const p = extractPath(w.delete);
                    if (w.currentDocument?.exists === true && !staged.has(p)) {
                        return jsonRes({ error: { status: 'NOT_FOUND' } }, 404);
                    }
                    staged.delete(p);
                    continue;
                }
                const p = extractPath(w.update.name);
                const exists = staged.has(p);
                if (w.currentDocument?.exists === false && exists) {
                    return jsonRes({ error: { status: 'ALREADY_EXISTS' } }, 409);
                }
                if (w.currentDocument?.exists === true && !exists) {
                    return jsonRes({ error: { status: 'FAILED_PRECONDITION' } }, 412);
                }

                const incoming = decodeFields(w.update.fields || {});
                let next;
                if (w.updateMask?.fieldPaths) {
                    next = exists ? structuredClone(staged.get(p)) : {};
                    for (const fp of w.updateMask.fieldPaths) {
                        const v = getByDotPath(incoming, fp);
                        if (v !== undefined) setByDotPath(next, fp, v);
                    }
                } else {
                    next = incoming;
                }

                for (const tr of w.updateTransforms || []) {
                    if (tr.setToServerValue === 'REQUEST_TIME') {
                        setByDotPath(next, tr.fieldPath, new Date(nowMs()));
                    }
                }
                staged.set(p, next);
            }

            docs.clear();
            for (const [k, v] of staged.entries()) docs.set(k, v);
            if (txId) txSnapshots.delete(txId);
            return jsonRes({
                writeResults: (body?.writes || []).map(() => ({ updateTime: new Date(nowMs()).toISOString() })),
                commitTime: new Date(nowMs()).toISOString()
            });
        }

        return jsonRes({ error: { status: 'NOT_FOUND' } }, 404);
    };

    const client = createFirestoreRestClient({
        projectId,
        getAccessToken: async () => 'mock-oauth-token',
        retryBaseDelayMs: 1,
        fetchFn
    });

    return {
        docs,
        txLog,
        client,
        seed,
        injectAbortOnce: () => { injectAbortOnNextCommit = true; },
        getAbortCount: () => abortCount
    };
}

function makeDeps(mockServer, {
    uid = 'user_alpha',
    validTokens = new Map([['tok-alpha', 'user_alpha'], ['tok-beta', 'user_beta']]),
    nowMs = () => 1_767_000_000_000,
    generateRunId
} = {}) {
    return {
        projectId: 'shooting-sky-staging',
        firestoreClient: mockServer.client,
        nowMs,
        generateRunId,
        verifyIdToken: async (token) => {
            const matchedUid = validTokens.get(token);
            if (!matchedUid) {
                return { ok: false, error: { code: 'unauthenticated', status: 'UNAUTHENTICATED', message: 'bad token' } };
            }
            return { ok: true, uid: matchedUid, claims: { sub: matchedUid } };
        }
    };
}

function postReq(path, body, token = 'tok-alpha') {
    const headers = { 'Content-Type': 'application/json' };
    if (token !== null) headers.Authorization = `Bearer ${token}`;
    return new Request(`https://worker.local${path}`, {
        method: 'POST',
        headers,
        body: typeof body === 'string' ? body : JSON.stringify(body)
    });
}

function seedPlayer(server, uid = 'user_alpha', extra = {}) {
    server.seed(`users/${uid}`, {
        uid,
        displayName: 'StarPilot',
        photoURL: '',
        friendId: 'SS-TEST1234',
        bestScore: 500,
        bestChallengeScore: 0,
        bestChallengeCoins: 0,
        bestTimeAttackScore: 0,
        totalGames: 0,
        totalCompletions: 0,
        totalCoins: 100,
        totalGems: 2,
        xp: 0,
        level: 1,
        highestStage: 1,
        totalSurvivalTime: 0,
        totalNearMisses: 0,
        bestCombo: 0,
        bossesDefeated: 0,
        currentStreak: 0,
        bestStreak: 0,
        unlockedAchievements: [],
        ...extra
    });
}

test('RUN-1. Router exposes /health, POST /api/startGameSession, POST /api/submitGameRun & enforces 405/CORS', async () => {
    const env = {
        ENVIRONMENT: 'local',
        ALLOWED_ORIGINS: 'http://localhost:8000',
        FIREBASE_PROJECT_ID: 'shooting-sky-staging'
    };

    const health = await workerEntry.fetch(
        new Request('https://worker.local/health', { headers: { Origin: 'http://localhost:8000' } }),
        env,
        {}
    );
    assert.equal(health.status, 200);
    assert.equal(health.headers.get('Access-Control-Allow-Origin'), 'http://localhost:8000');

    const getStart = await workerEntry.fetch(new Request('https://worker.local/api/startGameSession'), env, {});
    assert.equal(getStart.status, 405);

    const unauthStart = await workerEntry.fetch(postReq('/api/startGameSession', { mode: 'classic' }, null), env, {});
    assert.equal(unauthStart.status, 401);
    const body = await unauthStart.json();
    assert.equal(body.ok, false);
    assert.equal(body.error.code, 'unauthenticated');

    const preflight = await workerEntry.fetch(
        new Request('https://worker.local/api/submitGameRun', {
            method: 'OPTIONS',
            headers: { Origin: 'http://localhost:8000' }
        }),
        env,
        {}
    );
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), 'http://localhost:8000');
});

test('RUN-2. Authentication & input validation on startGameSession and submitGameRun', async () => {
    const server = createMockFirestoreServer();
    const deps = makeDeps(server);
    const env = { FIREBASE_PROJECT_ID: 'shooting-sky-staging' };

    // Invalid token
    const badTok = await handleStartGameSession(postReq('/api/startGameSession', { mode: 'classic' }, 'bad-tok'), env, {}, deps);
    assert.equal(badTok.status, 401);

    // Malformed JSON
    const badJson = await handleStartGameSession(postReq('/api/startGameSession', '{bad-json'), env, {}, deps);
    assert.equal(badJson.status, 400);

    // Invalid mode / worldId
    const badMode = await handleStartGameSession(postReq('/api/startGameSession', { mode: 'godmode', worldId: 'earth' }), env, {}, deps);
    assert.equal(badMode.status, 400);
    const badWorld = await handleStartGameSession(postReq('/api/startGameSession', { mode: 'classic', worldId: 'pluto' }), env, {}, deps);
    assert.equal(badWorld.status, 400);

    // Missing / malformed runId on submitGameRun
    const noRunId = await handleSubmitGameRun(postReq('/api/submitGameRun', { mode: 'classic' }), env, {}, deps);
    assert.equal(noRunId.status, 400);
    const shortRunId = await handleSubmitGameRun(postReq('/api/submitGameRun', { runId: 'abc' }), env, {}, deps);
    assert.equal(shortRunId.status, 400);
});

test('RUN-3. startGameSession ignores spoofed client uid, pins Daily Seed & keeps rate-limit tx separate', async () => {
    const fixedNow = 1_767_000_000_000;
    const server = createMockFirestoreServer({ nowMs: () => fixedNow });
    const deps = makeDeps(server, {
        nowMs: () => fixedNow,
        generateRunId: () => 'run-daily-0001'
    });
    const env = { FIREBASE_PROJECT_ID: 'shooting-sky-staging' };

    const res = await handleStartGameSession(
        postReq('/api/startGameSession', { mode: 'daily_seed', worldId: 'moon', uid: 'spoofed_admin' }),
        env,
        {},
        deps
    );
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.runId, 'run-daily-0001');
    assert.equal(res.body.mode, 'daily_seed');
    assert.equal(res.body.worldId, 'moon');
    assert.match(res.body.seedKey, /^\d{4}-\d{2}-\d{2}$/);
    // Never expose uid or internal serverStartedAtMs in public response
    assert.equal('uid' in res.body, false);
    assert.equal('serverStartedAtMs' in res.body, false);

    // Stored session uses VERIFIED token uid, NEVER spoofed client uid
    const stored = server.docs.get('gameSessions/run-daily-0001');
    assert.equal(stored.uid, 'user_alpha');
    assert.equal(stored.consumed, false);
    assert.equal(stored.seedKey, res.body.seedKey);

    // Rate-limit commit happened in its own transaction, separate from session creation
    assert.ok(server.docs.has('rateLimits/user_alpha_startGameSession'));
    assert.equal(server.txLog.filter((e) => e.op === 'begin').length, 1);
});

test('RUN-4. Full classic submitGameRun computes trusted XP/rewards, updates leaderboard & community atomically', async () => {
    let clockMs = 1_767_000_000_000;
    const server = createMockFirestoreServer({ nowMs: () => clockMs });
    seedPlayer(server, 'user_alpha');
    const env = { FIREBASE_PROJECT_ID: 'shooting-sky-staging' };

    const startRes = await handleStartGameSession(
        postReq('/api/startGameSession', { mode: 'classic', worldId: 'moon' }),
        env,
        {},
        makeDeps(server, { nowMs: () => clockMs, generateRunId: () => 'run-classic-1001' })
    );
    assert.equal(startRes.status, 200);

    // Advance trusted server clock by 45s
    clockMs += 45_000;
    const submitRes = await handleSubmitGameRun(
        postReq('/api/submitGameRun', {
            runId: 'run-classic-1001',
            mode: 'classic',
            worldId: 'moon',
            score: 4200,
            coinsCollected: 12,
            gemsCollected: 1,
            survivalTime: 44,
            energyRemaining: 60,
            nearMissCount: 3,
            maxCombo: 4,
            bossesDefeated: 0,
            gameStatus: 'failed',
            // Client tries to spoof rewards/XP — MUST be ignored!
            xpEarned: 999999,
            bonusXp: 999999
        }),
        env,
        {},
        makeDeps(server, { nowMs: () => clockMs })
    );

    assert.equal(submitRes.status, 200);
    assert.equal(submitRes.body.ok, true);
    assert.equal(submitRes.body.alreadySaved, false);
    assert.equal(submitRes.body.isNewBest, true);
    assert.ok(submitRes.body.xpEarned > 15 && submitRes.body.xpEarned < 2000, 'trusted XP computed server-side');

    // Verify stored immutable run, leaderboard, profile, publicProfile, community & session consumed
    const savedRun = server.docs.get('users/user_alpha/gameRuns/run-classic-1001');
    assert.equal(savedRun.bonusXp, 0);
    assert.equal(savedRun.xpEarned, submitRes.body.xpEarned);

    const lb = server.docs.get('leaderboard/user_alpha');
    assert.equal(lb.bestScore, 4200);

    const profile = server.docs.get('users/user_alpha');
    assert.equal(profile.bestScore, 4200);
    assert.equal(profile.totalGames, 1);
    assert.ok(profile.totalCoins >= 112);

    const pub = server.docs.get('publicProfiles/user_alpha');
    assert.equal(pub.bestClassicScore, 4200);

    const contrib = server.docs.get('community/cosmic_surge_s1/contributions/user_alpha_run-classic-1001');
    assert.equal(contrib.coinsContributed, 12);
    const goal = server.docs.get('community/cosmic_surge_s1');
    assert.equal(goal.totalCoins, 12);
    assert.equal(goal.totalRuns, 1);

    assert.equal(server.docs.get('gameSessions/run-classic-1001').consumed, true);
});

test('RUN-5. Session ownership, unknown runId, expired open & timed sessions rejected safely', async () => {
    let clockMs = 1_767_000_000_000;
    const server = createMockFirestoreServer({ nowMs: () => clockMs });
    seedPlayer(server, 'user_alpha');
    seedPlayer(server, 'user_beta');
    const env = { FIREBASE_PROJECT_ID: 'shooting-sky-staging' };

    // Unknown runId
    const missing = await handleSubmitGameRun(
        postReq('/api/submitGameRun', { runId: 'run-missing-9999', mode: 'classic', score: 100, coinsCollected: 1, survivalTime: 5 }),
        env,
        {},
        makeDeps(server, { nowMs: () => clockMs })
    );
    assert.equal(missing.status, 412);

    // Alpha creates classic session; Beta attempts to hijack it
    await handleStartGameSession(
        postReq('/api/startGameSession', { mode: 'classic', worldId: 'earth' }, 'tok-alpha'),
        env,
        {},
        makeDeps(server, { nowMs: () => clockMs, generateRunId: () => 'run-owned-0001' })
    );
    const hijack = await handleSubmitGameRun(
        postReq('/api/submitGameRun', { runId: 'run-owned-0001', mode: 'classic', worldId: 'earth', score: 500, coinsCollected: 2, survivalTime: 10 }, 'tok-beta'),
        env,
        {},
        makeDeps(server, { nowMs: () => clockMs })
    );
    assert.equal(hijack.status, 403);
    assert.equal(hijack.body.error.code, 'permission-denied');
    assert.ok(!hijack.body.error.message.includes('gameSessions/'));

    // Timed session expires after 30 minutes
    await handleStartGameSession(
        postReq('/api/startGameSession', { mode: 'time_attack_60', worldId: 'earth' }, 'tok-alpha'),
        env,
        {},
        makeDeps(server, { nowMs: () => clockMs, generateRunId: () => 'run-timed-exp1' })
    );
    const timedExpRes = await handleSubmitGameRun(
        postReq('/api/submitGameRun', { runId: 'run-timed-exp1', mode: 'time_attack_60', worldId: 'earth', score: 1000, coinsCollected: 5, survivalTime: 60, gameStatus: 'completed' }),
        env,
        {},
        makeDeps(server, { nowMs: () => clockMs + MAX_TIMED_SESSION_AGE_MS + 1000 })
    );
    assert.equal(timedExpRes.status, 412);
    assert.match(timedExpRes.body.error.message, /expired/i);

    // Open session expires after 4 hours
    const openExpRes = await handleSubmitGameRun(
        postReq('/api/submitGameRun', { runId: 'run-owned-0001', mode: 'classic', worldId: 'earth', score: 500, coinsCollected: 2, survivalTime: 10 }),
        env,
        {},
        makeDeps(server, { nowMs: () => clockMs + MAX_OPEN_SESSION_AGE_MS + 1000 })
    );
    assert.equal(openExpRes.status, 412);
    assert.match(openExpRes.body.error.message, /expired/i);
});

test('RUN-6. Anti-cheat validation rejects impossible score, coins, duration & mismatched Daily Seed', async () => {
    let clockMs = 1_767_000_000_000;
    const server = createMockFirestoreServer({ nowMs: () => clockMs });
    seedPlayer(server, 'user_alpha');
    const env = { FIREBASE_PROJECT_ID: 'shooting-sky-staging' };

    await handleStartGameSession(
        postReq('/api/startGameSession', { mode: 'daily_seed', worldId: 'earth' }),
        env,
        {},
        makeDeps(server, { nowMs: () => clockMs, generateRunId: () => 'run-cheat-0001' })
    );

    clockMs += 10_000;
    const base = { runId: 'run-cheat-0001', mode: 'daily_seed', worldId: 'earth', score: 1000, coinsCollected: 3, survivalTime: 9, gameStatus: 'failed' };

    // Time skip / duration exceeds server elapsed
    const badTime = await handleSubmitGameRun(postReq('/api/submitGameRun', { ...base, survivalTime: 120 }), env, {}, makeDeps(server, { nowMs: () => clockMs }));
    assert.equal(badTime.status, 400);

    // Impossible score
    const badScore = await handleSubmitGameRun(postReq('/api/submitGameRun', { ...base, score: 5_000_000 }), env, {}, makeDeps(server, { nowMs: () => clockMs }));
    assert.equal(badScore.status, 400);

    // Impossible coins
    const badCoins = await handleSubmitGameRun(postReq('/api/submitGameRun', { ...base, coinsCollected: 500 }), env, {}, makeDeps(server, { nowMs: () => clockMs }));
    assert.equal(badCoins.status, 400);

    // Spoofed Daily Seed key
    const badSeed = await handleSubmitGameRun(postReq('/api/submitGameRun', { ...base, seedKey: '1999-01-01' }), env, {}, makeDeps(server, { nowMs: () => clockMs }));
    assert.equal(badSeed.status, 400);

    // Session must remain unconsumed after rejected submissions
    assert.equal(server.docs.get('gameSessions/run-cheat-0001').consumed, false);
});

test('RUN-7. Replay protection, transaction conflict retry & concurrent duplicate submissions', async () => {
    let clockMs = 1_767_000_000_000;
    const server = createMockFirestoreServer({ nowMs: () => clockMs });
    seedPlayer(server, 'user_alpha');
    const env = { FIREBASE_PROJECT_ID: 'shooting-sky-staging' };

    await handleStartGameSession(
        postReq('/api/startGameSession', { mode: 'challenge', worldId: 'moon' }),
        env,
        {},
        makeDeps(server, { nowMs: () => clockMs, generateRunId: () => 'run-replay-0001' })
    );

    clockMs += 30_000;
    const payload = {
        runId: 'run-replay-0001',
        mode: 'challenge',
        worldId: 'moon',
        score: 2600,
        coinsCollected: 18,
        survivalTime: 28,
        gameStatus: 'failed'
    };

    // Inject one 409 ABORTED contention error — runTransaction must retry with stable runId & succeed!
    server.injectAbortOnce();
    const [r1, r2] = await Promise.all([
        handleSubmitGameRun(postReq('/api/submitGameRun', payload), env, {}, makeDeps(server, { nowMs: () => clockMs })),
        handleSubmitGameRun(postReq('/api/submitGameRun', payload), env, {}, makeDeps(server, { nowMs: () => clockMs }))
    ]);

    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    assert.equal(server.getAbortCount(), 1, 'simulated contention triggered retry');

    const savedFlags = [r1.body.alreadySaved, r2.body.alreadySaved].sort();
    assert.deepEqual(savedFlags, [false, true], 'exactly one submission awards rewards; concurrent replay is idempotent');

    // Third replay request also returns alreadySaved: true without mutating totals
    const r3 = await handleSubmitGameRun(postReq('/api/submitGameRun', payload), env, {}, makeDeps(server, { nowMs: () => clockMs }));
    assert.equal(r3.status, 200);
    assert.equal(r3.body.alreadySaved, true);

    assert.equal(server.docs.get('users/user_alpha').totalGames, 1);
    assert.equal(server.docs.get('community/cosmic_surge_s1').totalRuns, 1);
    // Challenge leaderboard ranked by coins!
    assert.equal(server.docs.get('leaderboard_challenge/user_alpha').rankingMetric, 'coins');
    assert.equal(server.docs.get('leaderboard_challenge/user_alpha').bestCoins, 18);
});

test('RUN-8. Rate limiting blocks excessive startGameSession & submitGameRun bursts (429)', async () => {
    const clockMs = 1_767_000_000_000;
    const server = createMockFirestoreServer({ nowMs: () => clockMs });
    seedPlayer(server, 'user_alpha');
    const env = { FIREBASE_PROJECT_ID: 'shooting-sky-staging' };

    // startGameSession limit: 12 per 60s
    for (let i = 0; i < 12; i++) {
        const res = await handleStartGameSession(
            postReq('/api/startGameSession', { mode: 'classic', worldId: 'earth' }),
            env,
            {},
            makeDeps(server, { nowMs: () => clockMs, generateRunId: () => `run-rl-start-${String(i).padStart(2, '0')}` })
        );
        assert.equal(res.status, 200);
    }
    const start13 = await handleStartGameSession(
        postReq('/api/startGameSession', { mode: 'classic', worldId: 'earth' }),
        env,
        {},
        makeDeps(server, { nowMs: () => clockMs, generateRunId: () => 'run-rl-start-99' })
    );
    assert.equal(start13.status, 429);
    assert.equal(start13.body.error.code, 'resource-exhausted');

    // submitGameRun limit: 10 per 60s (using nonexistent runId that reaches limiter first)
    for (let i = 0; i < 10; i++) {
        const res = await handleSubmitGameRun(
            postReq('/api/submitGameRun', { runId: `run-missing-${i}`, mode: 'classic', score: 0, coinsCollected: 0, survivalTime: 0 }),
            env,
            {},
            makeDeps(server, { nowMs: () => clockMs })
        );
        assert.equal(res.status, 412);
    }
    const submit11 = await handleSubmitGameRun(
        postReq('/api/submitGameRun', { runId: 'run-missing-99', mode: 'classic', score: 0, coinsCollected: 0, survivalTime: 0 }),
        env,
        {},
        makeDeps(server, { nowMs: () => clockMs })
    );
    assert.equal(submit11.status, 429);
    assert.equal(submit11.body.error.code, 'resource-exhausted');
});

test('RUN-9. Mode separation across time_attack_60, time_attack_120 & monotonic leaderboard updates', async () => {
    let clockMs = 1_767_000_000_000;
    const server = createMockFirestoreServer({ nowMs: () => clockMs });
    seedPlayer(server, 'user_alpha');
    const env = { FIREBASE_PROJECT_ID: 'shooting-sky-staging' };

    // 120s run
    await handleStartGameSession(postReq('/api/startGameSession', { mode: 'time_attack_120', worldId: 'mars' }), env, {}, makeDeps(server, { nowMs: () => clockMs, generateRunId: () => 'run-ta120-001' }));
    clockMs += 121_000;
    const r120 = await handleSubmitGameRun(
        postReq('/api/submitGameRun', { runId: 'run-ta120-001', mode: 'time_attack_120', worldId: 'mars', score: 6500, coinsCollected: 20, survivalTime: 120, energyRemaining: 50, gameStatus: 'completed' }),
        env, {}, makeDeps(server, { nowMs: () => clockMs })
    );
    assert.equal(r120.status, 200);
    assert.equal(r120.body.performanceRating, 'S');
    assert.equal(server.docs.get('leaderboard_time_attack/user_alpha_120').bestScore, 6500);

    // 60s run writes to its OWN doc ID (`_60`)
    await handleStartGameSession(postReq('/api/startGameSession', { mode: 'time_attack_60', worldId: 'cyber' }), env, {}, makeDeps(server, { nowMs: () => clockMs, generateRunId: () => 'run-ta60-001' }));
    clockMs += 61_000;
    const r60 = await handleSubmitGameRun(
        postReq('/api/submitGameRun', { runId: 'run-ta60-001', mode: 'time_attack_60', worldId: 'cyber', score: 3400, coinsCollected: 8, survivalTime: 60, energyRemaining: 20, gameStatus: 'completed' }),
        env, {}, makeDeps(server, { nowMs: () => clockMs })
    );
    assert.equal(r60.status, 200);
    assert.equal(r60.body.performanceRating, 'A');
    assert.equal(server.docs.get('leaderboard_time_attack/user_alpha_60').bestScore, 3400);
    assert.equal(server.docs.get('leaderboard_time_attack/user_alpha_120').bestScore, 6500);

    // Worse 60s run must NOT downgrade leaderboard
    await handleStartGameSession(postReq('/api/startGameSession', { mode: 'time_attack_60', worldId: 'cyber' }), env, {}, makeDeps(server, { nowMs: () => clockMs, generateRunId: () => 'run-ta60-002' }));
    clockMs += 20_000;
    const r60Low = await handleSubmitGameRun(
        postReq('/api/submitGameRun', { runId: 'run-ta60-002', mode: 'time_attack_60', worldId: 'cyber', score: 900, coinsCollected: 2, survivalTime: 18, gameStatus: 'failed' }),
        env, {}, makeDeps(server, { nowMs: () => clockMs })
    );
    assert.equal(r60Low.status, 200);
    assert.equal(server.docs.get('leaderboard_time_attack/user_alpha_60').bestScore, 3400, 'best score never downgraded');
});
