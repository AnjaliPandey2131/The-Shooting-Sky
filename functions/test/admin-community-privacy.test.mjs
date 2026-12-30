/* -------------------------------------------------------------
   SHOOTING SKY — Phase 2F Step 2: Admin, Community & Privacy Tests
   Tests adminRemoveLeaderboardEntry, adminSetUserBan, community
   contribution integrity, exportMyAccountData, and deleteMyAccount
   strictly against local `demo-shooting-sky` emulators.
   ------------------------------------------------------------- */

import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { COMMUNITY_EVENT_ID, MAX_COINS_PER_CONTRIBUTION, evaluateCommunityContribution } from '../lib/communityGuard.js';

const PROJECT_ID = 'demo-shooting-sky';
const AUTH_BASE = 'http://127.0.0.1:9099';
const FS_BASE = `http://127.0.0.1:8080/v1/projects/${PROJECT_ID}/databases/(default)/documents`;
const FN_BASE = `http://127.0.0.1:5001/${PROJECT_ID}/us-central1`;
const CALL_TIMEOUT_MS = 40000;

function toFirestoreValue(v) {
    if (v === null || v === undefined) return { nullValue: null };
    if (typeof v === 'boolean') return { booleanValue: v };
    if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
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
        for (const [k, val] of Object.entries(v.mapValue.fields || {})) out[k] = fromFirestoreValue(val);
        return out;
    }
    return null;
}

function fromFirestoreDoc(doc) {
    if (!doc?.fields) return null;
    const out = {};
    for (const [k, val] of Object.entries(doc.fields)) out[k] = fromFirestoreValue(val);
    return out;
}

async function seedDoc(docPath, data) {
    const fields = {};
    for (const [k, val] of Object.entries(data)) {
        if (val !== undefined) fields[k] = toFirestoreValue(val);
    }
    const res = await fetch(`${FS_BASE}/${docPath}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
        body: JSON.stringify({ fields }),
        signal: AbortSignal.timeout(CALL_TIMEOUT_MS)
    });
    const text = await res.text();
    assert.equal(res.status, 200, `seedDoc(${docPath}) failed (${res.status}): ${text}`);
}

async function getDoc(docPath) {
    const res = await fetch(`${FS_BASE}/${docPath}`, {
        method: 'GET',
        headers: { Authorization: 'Bearer owner' },
        signal: AbortSignal.timeout(CALL_TIMEOUT_MS)
    });
    if (res.status === 404) return null;
    const text = await res.text();
    assert.equal(res.status, 200, `getDoc(${docPath}) failed (${res.status}): ${text}`);
    return fromFirestoreDoc(JSON.parse(text));
}

async function createUser(tag, { isAdmin = false } = {}) {
    const email = `${tag}-${randomUUID().slice(0, 8)}@emulator.local`;
    const password = 'TestPassword123!';
    const signRes = await fetch(`${AUTH_BASE}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-api-key`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, returnSecureToken: true }),
        signal: AbortSignal.timeout(CALL_TIMEOUT_MS)
    });
    const signBody = await signRes.json();
    assert.equal(signRes.status, 200, `Auth signup failed: ${JSON.stringify(signBody)}`);
    const uid = signBody.localId;
    let idToken = signBody.idToken;

    if (isAdmin) {
        const claimRes = await fetch(`${AUTH_BASE}/identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts:update`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
            body: JSON.stringify({ localId: uid, customAttributes: JSON.stringify({ admin: true, role: 'admin' }) }),
            signal: AbortSignal.timeout(CALL_TIMEOUT_MS)
        });
        assert.equal(claimRes.status, 200, `Set admin claim failed: ${await claimRes.text()}`);
        const loginRes = await fetch(`${AUTH_BASE}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, password, returnSecureToken: true }),
            signal: AbortSignal.timeout(CALL_TIMEOUT_MS)
        });
        const loginBody = await loginRes.json();
        assert.equal(loginRes.status, 200);
        idToken = loginBody.idToken;
    }

    await seedDoc(`users/${uid}`, {
        uid,
        displayName: `Pilot_${tag}`,
        email,
        photoURL: '',
        friendId: `SS-${uid.slice(0, 6).toUpperCase()}`,
        bestScore: 0,
        totalCoins: 0,
        totalGems: 0,
        xp: 0,
        level: 1,
        highestStage: 1,
        totalGames: 0,
        banned: false
    });
    return { uid, idToken, email, password, friendId: `SS-${uid.slice(0, 6).toUpperCase()}` };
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

async function authLookupUser(uid) {
    const res = await fetch(`${AUTH_BASE}/identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts:lookup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
        body: JSON.stringify({ localId: [uid] }),
        signal: AbortSignal.timeout(CALL_TIMEOUT_MS)
    });
    const body = await res.json();
    return body.users?.[0] || null;
}

/* ── ADMIN SECURITY TESTS ───────────────────────────────────── */

test('ADM-1. Unauthenticated, normal player & forged body admin calls rejected', async () => {
    const player = await createUser('admPlayer');
    assert.equal((await callFn('adminRemoveLeaderboardEntry', { collectionName: 'leaderboard', docId: 'x' }, null)).status, 401);
    assert.equal((await callFn('adminSetUserBan', { targetUid: 'x', banned: true }, null)).status, 401);

    // Normal player + forged admin fields in request body
    const f1 = await callFn('adminRemoveLeaderboardEntry', { collectionName: 'leaderboard', docId: 'x', isAdmin: true, admin: true, role: 'admin' }, player.idToken);
    assert.equal(f1.status, 403);
    assert.equal(f1.error?.status, 'PERMISSION_DENIED');

    const f2 = await callFn('adminSetUserBan', { targetUid: 'x', banned: true, isAdmin: true, role: 'admin' }, player.idToken);
    assert.equal(f2.status, 403);
    assert.equal(f2.error?.status, 'PERMISSION_DENIED');
});

test('ADM-2. Genuine admin removes existing LB entry, gets 404 for missing, cannot self-ban or ban another admin, and revokes tokens on ban', async () => {
    const admin1 = await createUser('adm1', { isAdmin: true });
    const admin2 = await createUser('adm2', { isAdmin: true });
    const target = await createUser('admTarget');

    await seedDoc(`leaderboard/${target.uid}`, { uid: target.uid, displayName: 'Cheater', bestScore: 999999, highestStage: 5 });

    // Missing LB entry -> 404 NOT_FOUND
    const missing = await callFn('adminRemoveLeaderboardEntry', { collectionName: 'leaderboard', docId: 'nonexistent-lb-id', reason: 'test' }, admin1.idToken);
    assert.equal(missing.status, 404);
    assert.equal(missing.error?.status, 'NOT_FOUND');

    // Existing LB entry -> 200 & deleted
    const rm = await callFn('adminRemoveLeaderboardEntry', { collectionName: 'leaderboard', docId: target.uid, reason: 'Verified cheat' }, admin1.idToken);
    assert.equal(rm.status, 200);
    assert.equal(await getDoc(`leaderboard/${target.uid}`), null);

    // Self-ban rejected
    const selfBan = await callFn('adminSetUserBan', { targetUid: admin1.uid, banned: true }, admin1.idToken);
    assert.equal(selfBan.error?.status, 'FAILED_PRECONDITION');

    // Banning another admin rejected
    const adminBan = await callFn('adminSetUserBan', { targetUid: admin2.uid, banned: true }, admin1.idToken);
    assert.equal(adminBan.error?.status, 'FAILED_PRECONDITION');

    // Banning normal player disables Auth account, sets banned: true, and returns tokensRevoked: true
    const ban = await callFn('adminSetUserBan', { targetUid: target.uid, banned: true, reason: 'Abuse' }, admin1.idToken);
    assert.equal(ban.status, 200);
    assert.equal(ban.result.tokensRevoked, true);
    assert.equal((await getDoc(`users/${target.uid}`)).banned, true);
    const targetAuth = await authLookupUser(target.uid);
    assert.equal(targetAuth?.disabled, true);

    // Verify audit logs exist
    const logsRes = await fetch(`${FS_BASE}/adminLogs`, {
        method: 'GET',
        headers: { Authorization: 'Bearer owner' },
        signal: AbortSignal.timeout(CALL_TIMEOUT_MS)
    });
    const logsBody = await logsRes.json();
    assert.ok((logsBody.documents || []).length >= 4, 'Expected admin audit log entries recorded');
});

/* ── COMMUNITY CONTRIBUTION TESTS ───────────────────────────── */

test('COM-1. Community contribution guard enforces duplicate rejection & coin cap', () => {
    const ok = evaluateCommunityContribution({ uid: 'u1', runId: 'run-12345678', coinsCollected: 40, existingContribution: false, currentTotalCoins: 100, currentTotalRuns: 2 });
    assert.equal(ok.ok, true);
    assert.equal(ok.coinsDelta, 40);
    assert.equal(ok.nextTotalCoins, 140);
    assert.equal(ok.nextTotalRuns, 3);

    const dup = evaluateCommunityContribution({ uid: 'u1', runId: 'run-12345678', coinsCollected: 40, existingContribution: true });
    assert.equal(dup.ok, false);
    assert.equal(dup.code, 'already-exists');

    const capped = evaluateCommunityContribution({ uid: 'u1', runId: 'run-87654321', coinsCollected: 99999, existingContribution: false });
    assert.equal(capped.ok, true);
    assert.equal(capped.coinsDelta, MAX_COINS_PER_CONTRIBUTION);
});

/* ── PRIVACY EXPORT & DELETION TESTS ────────────────────────── */

test('PRIV-1. exportMyAccountData includes legacy playedAt runs, strips internals & enforces 3/min rate limit', async () => {
    const u = await createUser('privExp');
    await seedDoc(`users/${u.uid}`, {
        uid: u.uid,
        displayName: 'Exporter',
        fcmToken: 'secret-token',
        internalFlags: { debug: true },
        totalCoins: 50
    });
    await seedDoc(`friendCodes/${u.friendId}`, { uid: u.uid, friendId: u.friendId });
    await seedDoc(`users/${u.uid}/gameRuns/legacy-run-1`, {
        runId: 'legacy-run-1',
        score: 777,
        playedAt: '2026-01-01T00:00:00.000Z'
    });

    assert.equal((await callFn('exportMyAccountData', {}, null)).status, 401);

    const exp = await callFn('exportMyAccountData', { uid: 'someone-else' }, u.idToken);
    assert.equal(exp.status, 200);
    assert.equal(exp.result.uid, u.uid);
    assert.equal('fcmToken' in exp.result.profile, false);
    assert.equal('internalFlags' in exp.result.profile, false);
    assert.ok(exp.result.gameRuns.some((r) => r.id === 'legacy-run-1'), 'Legacy playedAt run must be included in export');
    assert.ok(exp.result.friendCodes.includes(u.friendId), 'Owned friendCode must be included in export');

    // Rate limit: 3 req/min (used 1 above -> 2 more allowed, 4th returns 429)
    assert.equal((await callFn('exportMyAccountData', {}, u.idToken)).status, 200);
    assert.equal((await callFn('exportMyAccountData', {}, u.idToken)).status, 200);
    assert.equal((await callFn('exportMyAccountData', {}, u.idToken)).status, 429);
});

test('PRIV-2. deleteMyAccount enforces DELETE confirm, cleans friendCodes & contributions, preserves other users & community totals', async () => {
    const a = await createUser('privDelA');
    const b = await createUser('privDelB');

    // Seed community aggregate + contributions for both A and B
    await seedDoc(`community/${COMMUNITY_EVENT_ID}`, { totalCoins: 150, totalRuns: 2 });
    await seedDoc(`community/${COMMUNITY_EVENT_ID}/contributions/${a.uid}_runA12345`, { uid: a.uid, runId: 'runA12345', coinsContributed: 50 });
    await seedDoc(`community/${COMMUNITY_EVENT_ID}/contributions/${b.uid}_runB12345`, { uid: b.uid, runId: 'runB12345', coinsContributed: 100 });

    // Seed friendCodes for both A and B
    await seedDoc(`friendCodes/${a.friendId}`, { uid: a.uid, friendId: a.friendId });
    await seedDoc(`friendCodes/${b.friendId}`, { uid: b.uid, friendId: b.friendId });

    // Seed profile & leaderboard for A and B
    await seedDoc(`publicProfiles/${a.uid}`, { uid: a.uid, displayName: 'DelA', friendId: a.friendId, currentLevel: 1 });
    await seedDoc(`publicProfiles/${b.uid}`, { uid: b.uid, displayName: 'KeepB', friendId: b.friendId, currentLevel: 1 });
    await seedDoc(`leaderboard/${a.uid}`, { uid: a.uid, displayName: 'DelA', bestScore: 100, highestStage: 1 });
    await seedDoc(`leaderboard/${b.uid}`, { uid: b.uid, displayName: 'KeepB', bestScore: 200, highestStage: 1 });

    // Missing/wrong confirmText rejected (consumes 1 of 2 rate limit slots)
    const badConfirm = await callFn('deleteMyAccount', { confirmText: 'delete' }, a.idToken);
    assert.equal(badConfirm.error?.status, 'FAILED_PRECONDITION');
    assert.ok(await getDoc(`users/${a.uid}`));

    // Valid deletion
    const del = await callFn('deleteMyAccount', { confirmText: 'DELETE' }, a.idToken);
    assert.equal(del.status, 200);
    assert.equal(del.result.authDeleted, true);
    assert.equal(del.result.preserveAnonymizedCommunityTotals, true);

    // A's records & Auth deleted
    assert.equal(await getDoc(`users/${a.uid}`), null);
    assert.equal(await getDoc(`publicProfiles/${a.uid}`), null);
    assert.equal(await getDoc(`leaderboard/${a.uid}`), null);
    assert.equal(await getDoc(`friendCodes/${a.friendId}`), null);
    assert.equal(await getDoc(`community/${COMMUNITY_EVENT_ID}/contributions/${a.uid}_runA12345`), null);
    assert.equal(await authLookupUser(a.uid), null);

    // B's records & anonymized community aggregate totals COMPLETELY UNTOUCHED!
    assert.ok(await getDoc(`users/${b.uid}`));
    assert.ok(await getDoc(`publicProfiles/${b.uid}`));
    assert.ok(await getDoc(`leaderboard/${b.uid}`));
    assert.ok(await getDoc(`friendCodes/${b.friendId}`));
    assert.ok(await getDoc(`community/${COMMUNITY_EVENT_ID}/contributions/${b.uid}_runB12345`));
    const comm = await getDoc(`community/${COMMUNITY_EVENT_ID}`);
    assert.equal(comm.totalCoins, 150);
    assert.equal(comm.totalRuns, 2);
});

test('PRIV-3. deleteMyAccount enforces 2 req/min rate limit (blocks 3rd with 429 RESOURCE_EXHAUSTED)', async () => {
    const u = await createUser('privRL');
    assert.equal((await callFn('deleteMyAccount', { confirmText: 'DELETE' }, null)).status, 401);

    // Seed rateLimits counter at configured max (2) within active window
    await seedDoc(`rateLimits/${u.uid}_deleteMyAccount`, {
        uid: u.uid,
        operation: 'deleteMyAccount',
        count: 2,
        windowStartMs: Date.now()
    });
    const rl = await callFn('deleteMyAccount', { confirmText: 'DELETE' }, u.idToken);
    assert.equal(rl.status, 429);
    assert.equal(rl.error?.status, 'RESOURCE_EXHAUSTED');
    // Account must remain untouched when rate-limited
    assert.ok(await getDoc(`users/${u.uid}`));
});
