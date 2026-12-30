/* -------------------------------------------------------------
   SHOOTING SKY — Phase 3E: Worker Admin & Privacy Test Suite
   Tests:
     - POST /api/adminRemoveLeaderboardEntry
     - POST /api/adminSetUserBan
     - POST /api/exportMyAccountData
     - POST /api/deleteMyAccount
     - worker/src/auth/firebaseAuthAdmin.js REST client
   ZERO real credentials, ZERO live network calls.
   ------------------------------------------------------------- */

import test from 'node:test';
import assert from 'node:assert/strict';
import { createFirestoreRestClient } from '../src/firestore/restClient.js';
import { decodeFields } from '../src/firestore/codec.js';
import {
    REQUIRED_AUTH_ADMIN_IAM_PERMISSIONS,
    createFirebaseAuthAdminClient
} from '../src/auth/firebaseAuthAdmin.js';
import {
    handleAdminRemoveLeaderboardEntry,
    handleAdminSetUserBan
} from '../src/handlers/admin.js';
import {
    handleExportMyAccountData,
    handleDeleteMyAccount
} from '../src/handlers/privacy.js';
import workerEntry from '../src/index.js';

function jsonRes(body, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' }
    });
}

function createMockFirestore({ projectId = 'shooting-sky-staging', initialDocs = {}, nowMs = () => 1_767_000_000_000 } = {}) {
    const docs = new Map();
    let txSeq = 0;

    for (const [k, v] of Object.entries(initialDocs)) docs.set(k, structuredClone(v));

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
    const toDoc = (path, rec) => {
        const fields = {};
        for (const [k, v] of Object.entries(rec)) fields[k] = encodeRaw(v);
        return { name: `projects/${projectId}/databases/(default)/documents/${path}`, fields };
    };
    const extractPath = (name) => {
        const idx = name.indexOf('/documents/');
        if (idx === -1) return '';
        return name.slice(idx + '/documents/'.length).split('/').map(decodeURIComponent).join('/');
    };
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
                const path = extractPath(url.split('?')[0]);
                const rec = docs.get(path);
                if (!rec) return jsonRes({ error: { status: 'NOT_FOUND' } }, 404);
                return jsonRes(toDoc(path, rec));
            }
            if (url.endsWith(':runQuery')) {
                const parentRaw = url.slice(0, url.lastIndexOf(':runQuery'));
                const parentPath = parentRaw.endsWith('/documents') ? '' : extractPath(parentRaw);
                const sq = body?.structuredQuery || {};
                const colId = sq.from?.[0]?.collectionId;
                const prefix = parentPath ? `${parentPath}/${colId}/` : `${colId}/`;
                const expectedDepth = prefix.split('/').length;
                const ff = sq.where?.fieldFilter;
                const limit = sq.limit || 1000;
                const out = [];
                for (const [p, rec] of docs.entries()) {
                    if (!p.startsWith(prefix)) continue;
                    if (p.split('/').length !== expectedDepth) continue;
                    if (ff?.op === 'EQUAL') {
                        const fieldName = ff.field?.fieldPath;
                        const expected = ff.value?.stringValue;
                        if (rec[fieldName] !== expected) continue;
                    }
                    out.push({ document: toDoc(p, rec) });
                    if (out.length >= limit) break;
                }
                return jsonRes(out.length ? out : [{ readTime: new Date(nowMs()).toISOString() }]);
            }
            if (url.endsWith(':beginTransaction')) {
                txSeq += 1;
                return jsonRes({ transaction: `tx-${txSeq}` });
            }
            if (url.endsWith(':rollback')) return jsonRes({});
            if (url.endsWith(':commit')) {
                const staged = structuredClone(docs);
                for (const w of body?.writes || []) {
                    const p = extractPath(w.delete || w.update.name);
                    const exists = staged.has(p);
                    if (w.delete) {
                        if (w.currentDocument?.exists === true && !exists) return jsonRes({ error: { status: 'NOT_FOUND' } }, 404);
                        staged.delete(p);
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
                }
                docs.clear();
                for (const [k, v] of staged.entries()) docs.set(k, v);
                return jsonRes({ writeResults: (body?.writes || []).map(() => ({})) });
            }
            return jsonRes({ error: { status: 'NOT_FOUND' } }, 404);
        }
    });

    return { docs, client, seed: (p, d) => docs.set(p, structuredClone(d)) };
}

function createMockAuthAdmin() {
    const users = new Map([
        ['admin_1', { uid: 'admin_1', disabled: false, customClaims: { admin: true } }],
        ['admin_2', { uid: 'admin_2', disabled: false, customClaims: { admin: true } }],
        ['player_1', { uid: 'player_1', disabled: false, customClaims: {} }],
        ['player_2', { uid: 'player_2', disabled: false, customClaims: {} }]
    ]);
    const calls = [];
    let failRevoke = false;
    let failDelete = false;

    const client = {
        async getUser(uid) {
            calls.push({ op: 'getUser', uid });
            const u = users.get(uid);
            if (!u) {
                const err = new Error('User not found');
                err.code = 'not-found';
                throw err;
            }
            return structuredClone(u);
        },
        async setUserDisabled(uid, disabled) {
            calls.push({ op: 'setUserDisabled', uid, disabled });
            const u = users.get(uid);
            if (!u) throw new Error('missing');
            u.disabled = Boolean(disabled);
            return { ok: true, uid, disabled: Boolean(disabled) };
        },
        async revokeRefreshTokens(uid) {
            calls.push({ op: 'revokeRefreshTokens', uid });
            if (failRevoke) throw new Error('simulated revoke failure');
            return { ok: true, uid };
        },
        async deleteUser(uid) {
            calls.push({ op: 'deleteUser', uid });
            if (failDelete) throw new Error('simulated auth delete failure');
            users.delete(uid);
            return { ok: true, uid, deleted: true };
        }
    };

    return {
        users,
        calls,
        client,
        setFailRevoke: (v) => { failRevoke = v; },
        setFailDelete: (v) => { failDelete = v; }
    };
}

function makeDeps(server, authMock, { nowMs = () => 1_767_000_000_000 } = {}) {
    let logSeq = 0;
    const tokenMap = new Map([
        ['tok-admin', { uid: 'admin_1', claims: { sub: 'admin_1', admin: true } }],
        ['tok-player1', { uid: 'player_1', claims: { sub: 'player_1' } }],
        ['tok-player2', { uid: 'player_2', claims: { sub: 'player_2' } }]
    ]);
    return {
        projectId: 'shooting-sky-staging',
        firestoreClient: server.client,
        authAdminClient: authMock?.client,
        nowMs,
        generateLogId: () => `log-${++logSeq}`,
        verifyIdToken: async (tok) => {
            const hit = tokenMap.get(tok);
            if (!hit) return { ok: false, error: { code: 'unauthenticated', status: 'UNAUTHENTICATED', message: 'invalid' } };
            return { ok: true, uid: hit.uid, claims: hit.claims };
        }
    };
}

function postReq(path, body = {}, token = 'tok-admin') {
    const headers = { 'Content-Type': 'application/json' };
    if (token !== null) headers.Authorization = `Bearer ${token}`;
    return new Request(`https://worker.local${path}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body)
    });
}

test('AP-1. Router enforces 401 & 405 on all 4 admin/privacy routes', async () => {
    const env = { FIREBASE_PROJECT_ID: 'shooting-sky-staging', ALLOWED_ORIGINS: 'http://localhost:8000' };
    const routes = [
        '/api/adminRemoveLeaderboardEntry',
        '/api/adminSetUserBan',
        '/api/exportMyAccountData',
        '/api/deleteMyAccount'
    ];
    for (const path of routes) {
        assert.equal((await workerEntry.fetch(new Request(`https://worker.local${path}`), env, {})).status, 405);
        assert.equal((await workerEntry.fetch(postReq(path, {}, null), env, {})).status, 401);
    }
});

test('AP-2. Non-admin & forged client admin/uid attempts rejected with 403', async () => {
    const server = createMockFirestore();
    const authMock = createMockAuthAdmin();
    const env = { FIREBASE_PROJECT_ID: 'shooting-sky-staging' };
    const deps = makeDeps(server, authMock);

    const rmRes = await handleAdminRemoveLeaderboardEntry(
        postReq('/api/adminRemoveLeaderboardEntry', {
            collectionName: 'leaderboard',
            docId: 'player_2',
            admin: true,
            role: 'admin',
            uid: 'admin_1'
        }, 'tok-player1'),
        env, {}, deps
    );
    assert.equal(rmRes.status, 403);

    const banRes = await handleAdminSetUserBan(
        postReq('/api/adminSetUserBan', {
            targetUid: 'player_2',
            banned: true,
            admin: true,
            isAdmin: true,
            uid: 'admin_1'
        }, 'tok-player1'),
        env, {}, deps
    );
    assert.equal(banRes.status, 403);
    assert.equal(authMock.calls.length, 0, 'non-admin must never invoke Auth Admin');
});

test('AP-3. Admin leaderboard removal deletes entry, validates collection & writes audit log', async () => {
    const server = createMockFirestore();
    server.seed('leaderboard/player_1', { uid: 'player_1', bestScore: 999999 });
    const env = { FIREBASE_PROJECT_ID: 'shooting-sky-staging' };
    const deps = makeDeps(server, createMockAuthAdmin());

    // Disallowed collection rejected
    assert.equal(
        (await handleAdminRemoveLeaderboardEntry(
            postReq('/api/adminRemoveLeaderboardEntry', { collectionName: 'users', docId: 'player_1' }),
            env, {}, deps
        )).status,
        400
    );

    // Valid removal + audit log
    const ok = await handleAdminRemoveLeaderboardEntry(
        postReq('/api/adminRemoveLeaderboardEntry', { collectionName: 'leaderboard', docId: 'player_1', reason: 'Cheated score' }),
        env, {}, deps
    );
    assert.equal(ok.status, 200);
    assert.equal(ok.body.removed, 'leaderboard/player_1');
    assert.equal(server.docs.has('leaderboard/player_1'), false);

    const logEntry = server.docs.get('adminLogs/log-1');
    assert.equal(logEntry.adminUid, 'admin_1');
    assert.equal(logEntry.action, 'remove_leaderboard_entry');
    assert.equal(logEntry.target, 'leaderboard/player_1');
    assert.equal(logEntry.result, 'success');

    // Missing entry -> 404 + error audit log
    const miss = await handleAdminRemoveLeaderboardEntry(
        postReq('/api/adminRemoveLeaderboardEntry', { collectionName: 'leaderboard', docId: 'player_missing' }),
        env, {}, deps
    );
    assert.equal(miss.status, 404);
    assert.equal(server.docs.get('adminLogs/log-2').result, 'error');
});

test('AP-4. Admin ban/unban, self-ban block, other-admin block & fail-closed revocation failure', async () => {
    const server = createMockFirestore();
    const authMock = createMockAuthAdmin();
    const env = { FIREBASE_PROJECT_ID: 'shooting-sky-staging' };
    const deps = makeDeps(server, authMock);

    // Self-ban blocked
    assert.equal((await handleAdminSetUserBan(postReq('/api/adminSetUserBan', { targetUid: 'admin_1', banned: true }), env, {}, deps)).status, 412);

    // Banning another admin blocked + error audit log
    assert.equal((await handleAdminSetUserBan(postReq('/api/adminSetUserBan', { targetUid: 'admin_2', banned: true }), env, {}, deps)).status, 412);
    assert.equal(authMock.users.get('admin_2').disabled, false);

    // Token revocation failure MUST fail closed (no Firestore banned:true, no ok:true!)
    authMock.setFailRevoke(true);
    const revFail = await handleAdminSetUserBan(postReq('/api/adminSetUserBan', { targetUid: 'player_1', banned: true }), env, {}, deps);
    assert.equal(revFail.status, 503);
    assert.equal(server.docs.has('users/player_1'), false, 'must not mark banned when revocation failed');

    // Successful ban revokes refresh tokens, sets Firestore banned:true & writes audit log
    authMock.setFailRevoke(false);
    const bannedRes = await handleAdminSetUserBan(postReq('/api/adminSetUserBan', { targetUid: 'player_1', banned: true, reason: 'Exploit' }), env, {}, deps);
    assert.equal(bannedRes.status, 200);
    assert.equal(bannedRes.body.banned, true);
    assert.equal(bannedRes.body.tokensRevoked, true);
    assert.equal(authMock.users.get('player_1').disabled, true);
    assert.equal(server.docs.get('users/player_1').banned, true);

    // Unban succeeds cleanly
    const unbanRes = await handleAdminSetUserBan(postReq('/api/adminSetUserBan', { targetUid: 'player_1', banned: false }), env, {}, deps);
    assert.equal(unbanRes.status, 200);
    assert.equal(unbanRes.body.banned, false);
    assert.equal(unbanRes.body.tokensRevoked, false);
    assert.equal(authMock.users.get('player_1').disabled, false);
    assert.equal(server.docs.get('users/player_1').banned, false);
});

test('AP-5. exportMyAccountData exports strictly own sanitized data & excludes other users', async () => {
    const server = createMockFirestore();
    server.seed('users/player_1', { uid: 'player_1', displayName: 'One', fcmToken: 'secret-tok', internalFlags: { x: 1 }, totalCoins: 40 });
    server.seed('users/player_2', { uid: 'player_2', displayName: 'Two', email: 'other@example.com' });
    server.seed('users/player_1/gameRuns/r1', { score: 100, playedAt: '2026-12-20T00:00:00Z' });
    server.seed('users/player_1/gameRuns/r2', { score: 250, completedAt: '2026-12-25T00:00:00Z' });
    server.seed('users/player_2/gameRuns/r_other', { score: 999 });
    server.seed('users/player_1/gameStats/EARTH_CLASSIC_NORMAL', { bestScore: 250 });
    server.seed('friendCodes/SS-ONE1111', { uid: 'player_1' });
    server.seed('friendCodes/SS-TWO2222', { uid: 'player_2' });
    server.seed('friendRequests/player_1_player_2', { senderUid: 'player_1', receiverUid: 'player_2', status: 'pending' });
    server.seed('friendships/player_1_player_2', { userA: 'player_1', userB: 'player_2' });

    const env = { FIREBASE_PROJECT_ID: 'shooting-sky-staging' };
    const deps = makeDeps(server, createMockAuthAdmin());

    // Passing another user's uid in request body must be completely ignored!
    const exp = await handleExportMyAccountData(
        postReq('/api/exportMyAccountData', { uid: 'player_2', targetUid: 'player_2' }, 'tok-player1'),
        env, {}, deps
    );
    assert.equal(exp.status, 200);
    assert.equal(exp.body.uid, 'player_1');
    assert.equal('fcmToken' in exp.body.profile, false);
    assert.equal('internalFlags' in exp.body.profile, false);
    assert.equal(exp.body.gameRuns.length, 2);
    assert.equal(exp.body.gameRuns[0].id, 'r2', 'sorted newest first');
    assert.deepEqual(exp.body.friendCodes, ['SS-ONE1111']);
    assert.ok(!JSON.stringify(exp.body).includes('other@example.com'));
    assert.ok(!JSON.stringify(exp.body).includes('r_other'));
});

test('AP-6. deleteMyAccount enforces confirmation, UID scope, preserves community totals & retries safely after Auth error', async () => {
    const server = createMockFirestore();
    const authMock = createMockAuthAdmin();
    server.seed('users/player_1', { uid: 'player_1', displayName: 'One' });
    server.seed('users/player_2', { uid: 'player_2', displayName: 'Two' });
    server.seed('users/player_1/gameRuns/r1', { score: 100 });
    server.seed('users/player_2/gameRuns/r2', { score: 900 });
    server.seed('publicProfiles/player_1', { uid: 'player_1' });
    server.seed('publicProfiles/player_2', { uid: 'player_2' });
    server.seed('leaderboard/player_1', { uid: 'player_1', bestScore: 100 });
    server.seed('leaderboard/player_2', { uid: 'player_2', bestScore: 900 });
    server.seed('leaderboard_daily_seed/2026-12-30_player_1', { uid: 'player_1', bestScore: 100 });
    server.seed('leaderboard_daily_seed/2026-12-30_player_2', { uid: 'player_2', bestScore: 900 });
    server.seed('friendCodes/SS-ONE1111', { uid: 'player_1' });
    server.seed('friendCodes/SS-TWO2222', { uid: 'player_2' });
    server.seed('gameSessions/sess_1', { uid: 'player_1' });
    server.seed('gameSessions/sess_2', { uid: 'player_2' });
    server.seed('community/cosmic_surge_s1', { totalCoins: 5000, totalRuns: 100 });
    server.seed('community/cosmic_surge_s1/contributions/player_1_sess_1', { uid: 'player_1', coinsContributed: 15 });
    server.seed('community/cosmic_surge_s1/contributions/player_2_sess_2', { uid: 'player_2', coinsContributed: 20 });

    const env = { FIREBASE_PROJECT_ID: 'shooting-sky-staging' };
    const deps = makeDeps(server, authMock);

    // Missing confirmation phrase rejected
    assert.equal(
        (await handleDeleteMyAccount(postReq('/api/deleteMyAccount', { confirmText: 'yes' }, 'tok-player1'), env, {}, deps)).status,
        412
    );

    // Auth deletion failure MUST fail closed (no success response, no false audit success log)
    authMock.setFailDelete(true);
    const failDel = await handleDeleteMyAccount(
        postReq('/api/deleteMyAccount', { confirmText: 'DELETE', targetUid: 'player_2' }, 'tok-player1'),
        env, {}, deps
    );
    assert.equal(failDel.status, 503);
    assert.equal(authMock.users.has('player_1'), true);
    assert.equal(server.docs.has('adminLogs/log-1'), false, 'must not log account_deleted success before Auth deletion succeeds');

    // Retry after Auth recovers completes idempotently & cleanly!
    authMock.setFailDelete(false);
    const okDel = await handleDeleteMyAccount(
        postReq('/api/deleteMyAccount', { confirmText: 'DELETE', targetUid: 'player_2' }, 'tok-player1'),
        env, {}, deps
    );
    assert.equal(okDel.status, 200);
    assert.equal(okDel.body.authDeleted, true);
    assert.equal(okDel.body.preserveAnonymizedCommunityTotals, true);

    // Player 1 deleted; Player 2 & shared community aggregate totals strictly preserved!
    assert.equal(server.docs.has('users/player_1'), false);
    assert.equal(server.docs.has('friendCodes/SS-ONE1111'), false);
    assert.equal(server.docs.has('community/cosmic_surge_s1/contributions/player_1_sess_1'), false);
    assert.equal(authMock.users.has('player_1'), false);

    assert.equal(server.docs.has('users/player_2'), true);
    assert.equal(server.docs.has('users/player_2/gameRuns/r2'), true);
    assert.equal(server.docs.has('friendCodes/SS-TWO2222'), true);
    assert.equal(server.docs.has('community/cosmic_surge_s1/contributions/player_2_sess_2'), true);
    assert.equal(authMock.users.has('player_2'), true);
    assert.deepEqual(server.docs.get('community/cosmic_surge_s1'), { totalCoins: 5000, totalRuns: 100 });
    assert.equal(server.docs.get('adminLogs/log-1').target, 'users/[deleted]');
});

test('AP-7. Rate limits enforced on export (3/60s), delete (2/60s), admin ban (10/60s) & admin remove (20/60s)', async () => {
    const nowMs = 1_767_000_000_000;
    const server = createMockFirestore({ nowMs: () => nowMs });
    const env = { FIREBASE_PROJECT_ID: 'shooting-sky-staging' };
    const deps = makeDeps(server, createMockAuthAdmin(), { nowMs: () => nowMs });

    for (let i = 0; i < 3; i++) {
        assert.equal((await handleExportMyAccountData(postReq('/api/exportMyAccountData', {}, 'tok-player1'), env, {}, deps)).status, 200);
    }
    assert.equal((await handleExportMyAccountData(postReq('/api/exportMyAccountData', {}, 'tok-player1'), env, {}, deps)).status, 429);

    for (let i = 0; i < 2; i++) {
        await handleDeleteMyAccount(postReq('/api/deleteMyAccount', { confirmText: 'DELETE' }, 'tok-player2'), env, {}, deps);
    }
    assert.equal((await handleDeleteMyAccount(postReq('/api/deleteMyAccount', { confirmText: 'DELETE' }, 'tok-player2'), env, {}, deps)).status, 429);

    for (let i = 0; i < 10; i++) {
        await handleAdminSetUserBan(postReq('/api/adminSetUserBan', { targetUid: 'player_1', banned: false }), env, {}, deps);
    }
    assert.equal((await handleAdminSetUserBan(postReq('/api/adminSetUserBan', { targetUid: 'player_1', banned: false }), env, {}, deps)).status, 429);

    for (let i = 0; i < 20; i++) {
        await handleAdminRemoveLeaderboardEntry(postReq('/api/adminRemoveLeaderboardEntry', { collectionName: 'leaderboard', docId: 'nope' }), env, {}, deps);
    }
    assert.equal((await handleAdminRemoveLeaderboardEntry(postReq('/api/adminRemoveLeaderboardEntry', { collectionName: 'leaderboard', docId: 'nope' }), env, {}, deps)).status, 429);
});

test('AP-8. firebaseAuthAdmin REST client builds official Identity Toolkit requests & checks IAM list', async () => {
    assert.deepEqual(REQUIRED_AUTH_ADMIN_IAM_PERMISSIONS, [
        'firebaseauth.users.get',
        'firebaseauth.users.update',
        'firebaseauth.users.delete'
    ]);

    const calls = [];
    const client = createFirebaseAuthAdminClient({
        projectId: 'shooting-sky-staging',
        getAccessToken: async () => 'mock-id-toolkit-tok',
        fetchFn: async (url, init) => {
            calls.push({ url, auth: init.headers.Authorization, body: JSON.parse(init.body) });
            if (url.endsWith('/accounts:lookup')) {
                return jsonRes({ users: [{ localId: 'u1', disabled: false, customAttributes: '{"admin":true}' }] });
            }
            return jsonRes({});
        }
    });

    const u = await client.getUser('u1');
    assert.equal(u.customClaims.admin, true);
    await client.setUserDisabled('u1', true);
    await client.revokeRefreshTokens('u1', 1_767_000_000_000);
    await client.deleteUser('u1');

    assert.equal(calls.length, 4);
    assert.ok(calls[0].url.endsWith('/projects/shooting-sky-staging/accounts:lookup'));
    assert.deepEqual(calls[1].body, { localId: 'u1', disableUser: true });
    assert.deepEqual(calls[2].body, { localId: 'u1', validSince: '1767000000' });
    assert.ok(calls[3].url.endsWith('/accounts:delete'));
});
