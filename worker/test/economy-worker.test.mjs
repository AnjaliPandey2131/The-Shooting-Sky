/* -------------------------------------------------------------
   SHOOTING SKY — Phase 3D: Worker Economy & Profile Test Suite
   Covers claimDailyReward, unlockSkin, unlockAbility, updateProfile
   using an in-memory Firestore REST v1 mock with preconditions,
   updateMasks, updateTransforms, rollback & conflict injection.
   ZERO real Firebase credentials, ZERO network access.
   ------------------------------------------------------------- */

import test from 'node:test';
import assert from 'node:assert/strict';
import { createFirestoreRestClient } from '../src/firestore/restClient.js';
import { decodeFields } from '../src/firestore/codec.js';
import {
    handleClaimDailyReward,
    handleUnlockSkin,
    handleUnlockAbility,
    handleUpdateProfile
} from '../src/handlers/economy.js';
import workerEntry from '../src/index.js';
import { getTodayKey, getYesterdayKey } from '../../functions/config/gameRules.js';

function jsonRes(body, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' }
    });
}

function createMockFirestore({ projectId = 'shooting-sky-staging', initialDocs = {}, nowMs = () => 1_767_000_000_000 } = {}) {
    const docs = new Map();
    const versions = new Map();
    const txReads = new Map(); // txId -> Map<docPath, versionAtRead>
    let txSeq = 0;
    let verSeq = 1;
    let abortOnNextCommit = 0;

    for (const [k, v] of Object.entries(initialDocs)) {
        docs.set(k, structuredClone(v));
        versions.set(k, verSeq++);
    }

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
        if (Array.isArray(val)) return { arrayValue: val.length ? { values: val.map(encodeRaw) } : {} };
        if (typeof val === 'object') {
            const fields = {};
            for (const [k, v] of Object.entries(val)) if (v !== undefined) fields[k] = encodeRaw(v);
            return { mapValue: Object.keys(fields).length ? { fields } : {} };
        }
        return { nullValue: null };
    };
    const extractPath = (name) => name.slice(name.indexOf('/documents/') + '/documents/'.length).split('/').map(decodeURIComponent).join('/');
    const getDot = (o, fp) => fp.split('.').reduce((c, p) => (c && typeof c === 'object' && p in c ? c[p] : undefined), o);
    const setDot = (o, fp, v) => {
        const parts = fp.split('.');
        let c = o;
        for (let i = 0; i < parts.length - 1; i++) {
            if (!c[parts[i]] || typeof c[parts[i]] !== 'object') c[parts[i]] = {};
            c = c[parts[i]];
        }
        c[parts[parts.length - 1]] = v;
    };

    const client = createFirestoreRestClient({
        projectId,
        getAccessToken: async () => 'mock-oauth-token',
        retryBaseDelayMs: 1,
        fetchFn: async (url, init) => {
            const method = (init?.method || 'GET').toUpperCase();
            const body = init?.body ? JSON.parse(init.body) : null;
            if (method === 'GET') {
                const [base, qs = ''] = url.split('?');
                const path = extractPath(base);
                const txId = new URLSearchParams(qs).get('transaction');
                if (txId && txReads.has(txId)) {
                    const rm = txReads.get(txId);
                    if (!rm.has(path)) rm.set(path, versions.get(path) || 0);
                }
                const rec = docs.get(path);
                if (!rec) return jsonRes({ error: { status: 'NOT_FOUND' } }, 404);
                const fields = {};
                for (const [k, v] of Object.entries(rec)) fields[k] = encodeRaw(v);
                return jsonRes({ name: `projects/${projectId}/databases/(default)/documents/${path}`, fields });
            }
            if (url.endsWith(':beginTransaction')) {
                txSeq += 1;
                const txId = `tx-${txSeq}`;
                txReads.set(txId, new Map());
                return jsonRes({ transaction: txId });
            }
            if (url.endsWith(':rollback')) {
                txReads.delete(body?.transaction);
                return jsonRes({});
            }
            if (url.endsWith(':commit')) {
                const txId = body?.transaction || null;
                if (txId && abortOnNextCommit > 0) {
                    abortOnNextCommit -= 1;
                    txReads.delete(txId);
                    return jsonRes({ error: { status: 'ABORTED' } }, 409);
                }
                // Faithful Firestore optimistic concurrency check: abort if any read doc changed since read.
                if (txId && txReads.has(txId)) {
                    for (const [readPath, readVer] of txReads.get(txId).entries()) {
                        if ((versions.get(readPath) || 0) !== readVer) {
                            txReads.delete(txId);
                            return jsonRes({ error: { status: 'ABORTED', message: 'document modified concurrently' } }, 409);
                        }
                    }
                }
                const staged = structuredClone(docs);
                const touched = [];
                for (const w of body?.writes || []) {
                    const p = extractPath(w.delete || w.update.name);
                    const exists = staged.has(p);
                    if (w.delete) {
                        if (w.currentDocument?.exists === true && !exists) return jsonRes({ error: { status: 'NOT_FOUND' } }, 404);
                        staged.delete(p);
                        touched.push(p);
                        continue;
                    }
                    if (w.currentDocument?.exists === false && exists) return jsonRes({ error: { status: 'ALREADY_EXISTS' } }, 409);
                    if (w.currentDocument?.exists === true && !exists) return jsonRes({ error: { status: 'FAILED_PRECONDITION' } }, 412);
                    const incoming = decodeFields(w.update.fields || {});
                    let next = w.updateMask?.fieldPaths ? (exists ? structuredClone(staged.get(p)) : {}) : incoming;
                    if (w.updateMask?.fieldPaths) {
                        for (const fp of w.updateMask.fieldPaths) {
                            const val = getDot(incoming, fp);
                            if (val !== undefined) setDot(next, fp, val);
                        }
                    }
                    for (const tr of w.updateTransforms || []) {
                        if (tr.setToServerValue === 'REQUEST_TIME') setDot(next, tr.fieldPath, new Date(nowMs()));
                    }
                    staged.set(p, next);
                    touched.push(p);
                }
                docs.clear();
                for (const [k, v] of staged.entries()) docs.set(k, v);
                for (const p of touched) versions.set(p, verSeq++);
                if (txId) txReads.delete(txId);
                return jsonRes({ writeResults: (body?.writes || []).map(() => ({})) });
            }
            return jsonRes({ error: { status: 'NOT_FOUND' } }, 404);
        }
    });

    return {
        docs,
        client,
        seed: (p, d) => docs.set(p, structuredClone(d)),
        injectAborts: (n) => { abortOnNextCommit = n; }
    };
}

function makeDeps(server, { nowMs = () => 1_767_000_000_000 } = {}) {
    return {
        projectId: 'shooting-sky-staging',
        firestoreClient: server.client,
        nowMs,
        verifyIdToken: async (token) => {
            if (token === 'tok-alpha') return { ok: true, uid: 'user_alpha', claims: { sub: 'user_alpha' } };
            return { ok: false, error: { code: 'unauthenticated', status: 'UNAUTHENTICATED', message: 'invalid' } };
        }
    };
}

function postReq(path, body = {}, token = 'tok-alpha') {
    const headers = { 'Content-Type': 'application/json' };
    if (token !== null) headers.Authorization = `Bearer ${token}`;
    return new Request(`https://worker.local${path}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body)
    });
}

test('ECON-1. Router enforces 401 & 405 on all 4 economy routes', async () => {
    const env = { FIREBASE_PROJECT_ID: 'shooting-sky-staging', ALLOWED_ORIGINS: 'http://localhost:8000' };
    const routes = ['/api/claimDailyReward', '/api/unlockSkin', '/api/unlockAbility', '/api/updateProfile'];
    for (const path of routes) {
        const getRes = await workerEntry.fetch(new Request(`https://worker.local${path}`), env, {});
        assert.equal(getRes.status, 405, `GET ${path} must return 405`);
        const unauth = await workerEntry.fetch(postReq(path, {}, null), env, {});
        assert.equal(unauth.status, 401, `unauthenticated POST ${path} must return 401`);
    }
});

test('ECON-2. Daily reward claim, legacy dailyReward compat, duplicate & expired streak reset', async () => {
    const nowMs = 1_767_000_000_000;
    const today = getTodayKey(new Date(nowMs));
    const yesterday = getYesterdayKey(new Date(nowMs));
    const server = createMockFirestore({ nowMs: () => nowMs });
    server.seed('users/user_alpha', {
        uid: 'user_alpha',
        totalCoins: 50,
        totalGems: 1,
        dailyReward: { streakDay: 2, lastClaimDate: yesterday } // legacy field name!
    });
    const env = { FIREBASE_PROJECT_ID: 'shooting-sky-staging' };
    const deps = makeDeps(server, { nowMs: () => nowMs });

    // Valid day-3 claim (15 coins + 1 gem)
    const r1 = await handleClaimDailyReward(postReq('/api/claimDailyReward'), env, {}, deps);
    assert.equal(r1.status, 200);
    assert.equal(r1.body.claimed, true);
    assert.equal(r1.body.streakDay, 3);
    assert.equal(r1.body.totalCoins, 65);
    assert.equal(r1.body.totalGems, 2);
    assert.equal(server.docs.get('users/user_alpha').dailyRewardState.lastClaimDate, today);

    // Duplicate same-day claim blocked cleanly (no extra reward)
    const r2 = await handleClaimDailyReward(postReq('/api/claimDailyReward'), env, {}, deps);
    assert.equal(r2.status, 200);
    assert.equal(r2.body.claimed, false);
    assert.equal(r2.body.alreadyClaimed, true);
    assert.equal(server.docs.get('users/user_alpha').totalCoins, 65);

    // Broken/expired streak resets back to day 1 (20 coins + 0 gems)
    const staleDate = getYesterdayKey(new Date(nowMs - 3 * 86_400_000));
    server.seed('users/user_alpha', {
        uid: 'user_alpha',
        totalCoins: 10,
        totalGems: 0,
        dailyRewardState: { streakDay: 6, lastClaimDate: staleDate }
    });
    const r3 = await handleClaimDailyReward(postReq('/api/claimDailyReward'), env, {}, deps);
    assert.equal(r3.status, 200);
    assert.equal(r3.body.claimed, true);
    assert.equal(r3.body.streakDay, 1);
    assert.equal(r3.body.totalCoins, 30);
    assert.equal(r3.body.totalGems, 0);
});

test('ECON-3. Concurrent daily reward claims award reward exactly once (with ABORTED retry)', async () => {
    const nowMs = 1_767_000_000_000;
    const server = createMockFirestore({ nowMs: () => nowMs });
    server.seed('users/user_alpha', { uid: 'user_alpha', totalCoins: 0, totalGems: 0 });
    const env = { FIREBASE_PROJECT_ID: 'shooting-sky-staging' };
    const deps = makeDeps(server, { nowMs: () => nowMs });

    server.injectAborts(1);
    const [a, b] = await Promise.all([
        handleClaimDailyReward(postReq('/api/claimDailyReward'), env, {}, deps),
        handleClaimDailyReward(postReq('/api/claimDailyReward'), env, {}, deps)
    ]);
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);
    assert.deepEqual([a.body.claimed, b.body.claimed].sort(), [false, true]);
    assert.equal(server.docs.get('users/user_alpha').totalCoins, 20, 'day-1 reward granted strictly once');
});

test('ECON-4. Skin & ability unlocks enforce server cost, ignore tampered price/balance & handle duplicates', async () => {
    const server = createMockFirestore();
    server.seed('users/user_alpha', {
        uid: 'user_alpha',
        totalCoins: 130,
        unlockedSkins: ['cyan'],
        unlockedAbilities: ['dash']
    });
    const env = { FIREBASE_PROJECT_ID: 'shooting-sky-staging' };
    const deps = makeDeps(server);

    // Client tries to spoof cost: 0 and totalCoins: 99999 for gold (real cost 50)
    const s1 = await handleUnlockSkin(
        postReq('/api/unlockSkin', { skinId: 'gold', cost: 0, totalCoins: 99999 }),
        env, {}, deps
    );
    assert.equal(s1.status, 200);
    assert.equal(s1.body.alreadyUnlocked, false);
    assert.equal(s1.body.totalCoins, 80, 'server deducted authoritative 50 coins');

    // Duplicate skin unlock equips without double-deducting
    const s2 = await handleUnlockSkin(postReq('/api/unlockSkin', { skinId: 'gold' }), env, {}, deps);
    assert.equal(s2.status, 200);
    assert.equal(s2.body.alreadyUnlocked, true);
    assert.equal(s2.body.totalCoins, 80);

    // Insufficient coins for crimson (cost 120, balance 80)
    const sLow = await handleUnlockSkin(postReq('/api/unlockSkin', { skinId: 'crimson', cost: 1 }), env, {}, deps);
    assert.equal(sLow.status, 412);
    assert.equal(server.docs.get('users/user_alpha').totalCoins, 80);

    // Insufficient coins for aegis ability (cost 100, balance 80)
    const aLow = await handleUnlockAbility(postReq('/api/unlockAbility', { abilityId: 'aegis', cost: 0 }), env, {}, deps);
    assert.equal(aLow.status, 412);

    // Top up to 160 & run concurrent ability unlocks — deducts strictly ONCE
    server.docs.get('users/user_alpha').totalCoins = 160;
    const [ab1, ab2] = await Promise.all([
        handleUnlockAbility(postReq('/api/unlockAbility', { abilityId: 'aegis', cost: 0 }), env, {}, deps),
        handleUnlockAbility(postReq('/api/unlockAbility', { abilityId: 'aegis', cost: 0 }), env, {}, deps)
    ]);
    assert.equal(ab1.status, 200);
    assert.equal(ab2.status, 200);
    assert.deepEqual([ab1.body.alreadyUnlocked, ab2.body.alreadyUnlocked].sort(), [false, true]);
    assert.equal(server.docs.get('users/user_alpha').totalCoins, 60, 'single authoritative 100-coin deduction');
});

test('ECON-5. updateProfile rejects protected fields & locked items, syncs name to existing leaderboards only', async () => {
    const server = createMockFirestore();
    server.seed('users/user_alpha', {
        uid: 'user_alpha',
        displayName: 'OldName',
        bestScore: 1000,
        totalCoins: 10,
        unlockedSkins: ['cyan', 'gold'],
        unlockedAbilities: ['dash']
    });
    server.seed('leaderboard/user_alpha', { uid: 'user_alpha', displayName: 'OldName', bestScore: 1000 });
    const env = { FIREBASE_PROJECT_ID: 'shooting-sky-staging' };
    const deps = makeDeps(server);

    // Reject protected fields even when paired with valid displayName
    for (const badField of [
        { displayName: 'NewPilot', totalCoins: 99999 },
        { xp: 9999 },
        { level: 99 },
        { admin: true },
        { unlockedSkins: ['violet'] },
        { bestScore: 999999 },
        { uid: 'other_uid' }
    ]) {
        const res = await handleUpdateProfile(postReq('/api/updateProfile', badField), env, {}, deps);
        assert.equal(res.status, 400, `must reject protected payload ${JSON.stringify(badField)}`);
    }

    // Reject locked world, unowned skin & unowned ability
    assert.equal((await handleUpdateProfile(postReq('/api/updateProfile', { selectedWorld: 'cyber' }), env, {}, deps)).status, 403);
    assert.equal((await handleUpdateProfile(postReq('/api/updateProfile', { selectedSkin: 'violet' }), env, {}, deps)).status, 403);
    assert.equal((await handleUpdateProfile(postReq('/api/updateProfile', { selectedAbility: 'aegis' }), env, {}, deps)).status, 403);

    // Valid permitted profile update
    const okRes = await handleUpdateProfile(
        postReq('/api/updateProfile', { displayName: 'Nova_Ace', selectedWorld: 'earth', selectedSkin: 'gold' }),
        env, {}, deps
    );
    assert.equal(okRes.status, 200);
    assert.deepEqual(okRes.body.updated, { displayName: 'Nova_Ace', selectedWorld: 'earth', selectedSkin: 'gold' });
    assert.equal(server.docs.get('leaderboard/user_alpha').displayName, 'Nova_Ace');
    assert.equal(server.docs.get('leaderboard/user_alpha').bestScore, 1000, 'score untouched');
    assert.equal(server.docs.has('leaderboard_challenge/user_alpha'), false, 'must not create missing leaderboard doc');
});

test('ECON-6. Rate limiting enforces claimDailyReward (6/60s) limit', async () => {
    const nowMs = 1_767_000_000_000;
    const server = createMockFirestore({ nowMs: () => nowMs });
    server.seed('users/user_alpha', { uid: 'user_alpha', totalCoins: 0, totalGems: 0 });
    const env = { FIREBASE_PROJECT_ID: 'shooting-sky-staging' };
    const deps = makeDeps(server, { nowMs: () => nowMs });

    for (let i = 0; i < 6; i++) {
        const res = await handleClaimDailyReward(postReq('/api/claimDailyReward'), env, {}, deps);
        assert.equal(res.status, 200);
    }
    const r7 = await handleClaimDailyReward(postReq('/api/claimDailyReward'), env, {}, deps);
    assert.equal(r7.status, 429);
    assert.equal(r7.body.error.code, 'resource-exhausted');
});
