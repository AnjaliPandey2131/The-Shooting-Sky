/* -------------------------------------------------------------
   SHOOTING SKY — Phase 3D: Worker Social / Friendship Test Suite
   Covers all 7 endpoints reusing functions/lib/socialGuard.js
   with an in-memory Firestore REST v1 mock (including :runQuery,
   preconditions, rollback & conflict injection).
   ZERO real Firebase credentials, ZERO network access.
   ------------------------------------------------------------- */

import test from 'node:test';
import assert from 'node:assert/strict';
import { createFirestoreRestClient } from '../src/firestore/restClient.js';
import { decodeFields } from '../src/firestore/codec.js';
import {
    handleSendFriendRequest,
    handleAcceptFriendRequest,
    handleDeclineFriendRequest,
    handleCancelFriendRequest,
    handleRemoveFriend,
    handleAssignFriendId,
    handleLookupFriendByCode
} from '../src/handlers/social.js';
import workerEntry from '../src/index.js';
import { FRIEND_LIMITS } from '../../functions/lib/socialGuard.js';

function jsonRes(body, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' }
    });
}

function createMockFirestore({ projectId = 'shooting-sky-staging', initialDocs = {}, nowMs = () => 1_767_000_000_000 } = {}) {
    const docs = new Map();
    let txSeq = 0;
    let abortOnNextCommit = 0;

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
                const path = extractPath(url.split('?')[0]);
                const rec = docs.get(path);
                if (!rec) return jsonRes({ error: { status: 'NOT_FOUND' } }, 404);
                return jsonRes(toDoc(path, rec));
            }
            if (url.endsWith(':runQuery')) {
                const sq = body?.structuredQuery || {};
                const colId = sq.from?.[0]?.collectionId;
                const ff = sq.where?.fieldFilter;
                const limit = sq.limit || 100;
                const out = [];
                for (const [p, rec] of docs.entries()) {
                    const segs = p.split('/');
                    if (segs.length !== 2 || segs[0] !== colId) continue;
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
                if (body?.transaction && abortOnNextCommit > 0) {
                    abortOnNextCommit -= 1;
                    return jsonRes({ error: { status: 'ABORTED' } }, 409);
                }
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

    return {
        docs,
        client,
        seed: (p, d) => docs.set(p, structuredClone(d)),
        injectAborts: (n) => { abortOnNextCommit = n; }
    };
}

function makeDeps(server, { nowMs = () => 1_767_000_000_000, generateCandidateCode } = {}) {
    const tokens = new Map([
        ['tok-alice', 'alice'],
        ['tok-bob', 'bob'],
        ['tok-charlie', 'charlie']
    ]);
    return {
        projectId: 'shooting-sky-staging',
        firestoreClient: server.client,
        nowMs,
        generateCandidateCode,
        verifyIdToken: async (tok) => {
            const uid = tokens.get(tok);
            if (!uid) return { ok: false, error: { code: 'unauthenticated', status: 'UNAUTHENTICATED', message: 'bad' } };
            return { ok: true, uid, claims: { sub: uid } };
        }
    };
}

function postReq(path, body = {}, token = 'tok-alice') {
    const headers = { 'Content-Type': 'application/json' };
    if (token !== null) headers.Authorization = `Bearer ${token}`;
    return new Request(`https://worker.local${path}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body)
    });
}

function seedPlayers(server) {
    server.seed('users/alice', { uid: 'alice', displayName: 'Alice', friendId: 'SS-ALIC1111', level: 5 });
    server.seed('users/bob', { uid: 'bob', displayName: 'Bob', friendId: 'SS-BOBB2222', level: 3 });
    server.seed('users/charlie', { uid: 'charlie', displayName: 'Charlie', friendId: 'SS-CHAR3333', level: 2, banned: true });
    server.seed('publicProfiles/alice', { uid: 'alice', displayName: 'Alice', photoURL: '', friendId: 'SS-ALIC1111', currentLevel: 5, bestClassicScore: 9000 });
    server.seed('publicProfiles/bob', { uid: 'bob', displayName: 'Bob', photoURL: '', friendId: 'SS-BOBB2222', currentLevel: 3, bestClassicScore: 4200, email: 'private@example.com' });
    server.seed('publicProfiles/charlie', { uid: 'charlie', displayName: 'Charlie', photoURL: '', friendId: 'SS-CHAR3333', currentLevel: 2, bestClassicScore: 500 });
    server.seed('friendCodes/SS-ALIC1111', { uid: 'alice', friendId: 'SS-ALIC1111' });
    server.seed('friendCodes/SS-BOBB2222', { uid: 'bob', friendId: 'SS-BOBB2222' });
    server.seed('friendCodes/SS-CHAR3333', { uid: 'charlie', friendId: 'SS-CHAR3333' });
}

test('SOC-1. Router enforces 401 & 405 on all 7 social routes', async () => {
    const env = { FIREBASE_PROJECT_ID: 'shooting-sky-staging', ALLOWED_ORIGINS: 'http://localhost:8000' };
    const routes = [
        '/api/sendFriendRequest',
        '/api/acceptFriendRequest',
        '/api/declineFriendRequest',
        '/api/cancelFriendRequest',
        '/api/removeFriend',
        '/api/assignFriendId',
        '/api/lookupFriendByCode'
    ];
    for (const path of routes) {
        assert.equal((await workerEntry.fetch(new Request(`https://worker.local${path}`), env, {})).status, 405);
        assert.equal((await workerEntry.fetch(postReq(path, {}, null), env, {})).status, 401);
    }
});

test('SOC-2. Valid friend request, self-request, duplicate, reverse request & banned checks', async () => {
    const nowMs = 1_767_000_000_000;
    const server = createMockFirestore({ nowMs: () => nowMs });
    seedPlayers(server);
    const env = { FIREBASE_PROJECT_ID: 'shooting-sky-staging' };
    const deps = makeDeps(server, { nowMs: () => nowMs });

    // Self request rejected
    assert.equal((await handleSendFriendRequest(postReq('/api/sendFriendRequest', { receiverUid: 'alice' }, 'tok-alice'), env, {}, deps)).status, 400);

    // Banned target rejected without exposing ban reason
    const toBanned = await handleSendFriendRequest(postReq('/api/sendFriendRequest', { receiverUid: 'charlie' }, 'tok-alice'), env, {}, deps);
    assert.equal(toBanned.status, 412);
    assert.ok(!toBanned.body.error.message.toLowerCase().includes('banned'));

    // Valid send
    const ok = await handleSendFriendRequest(postReq('/api/sendFriendRequest', { receiverUid: 'bob' }, 'tok-alice'), env, {}, deps);
    assert.equal(ok.status, 200);
    assert.equal(ok.body.requestId, 'alice_bob');
    assert.equal(ok.body.status, 'pending');

    // Duplicate send rejected
    assert.equal((await handleSendFriendRequest(postReq('/api/sendFriendRequest', { receiverUid: 'bob' }, 'tok-alice'), env, {}, deps)).status, 409);

    // Reverse send rejected
    assert.equal((await handleSendFriendRequest(postReq('/api/sendFriendRequest', { receiverUid: 'alice' }, 'tok-bob'), env, {}, deps)).status, 409);
});

test('SOC-3. Accept, invalid accept, decline + 24h cooldown, cancel & remove permissions', async () => {
    let nowMs = 1_767_000_000_000;
    const server = createMockFirestore({ nowMs: () => nowMs });
    seedPlayers(server);
    const env = { FIREBASE_PROJECT_ID: 'shooting-sky-staging' };
    const deps = makeDeps(server, { nowMs: () => nowMs });

    await handleSendFriendRequest(postReq('/api/sendFriendRequest', { receiverUid: 'bob' }, 'tok-alice'), env, {}, deps);

    // Sender cannot accept own request; unrelated third party cannot accept/decline/cancel
    assert.equal((await handleAcceptFriendRequest(postReq('/api/acceptFriendRequest', { requestId: 'alice_bob' }, 'tok-alice'), env, {}, deps)).status, 403);
    assert.equal((await handleAcceptFriendRequest(postReq('/api/acceptFriendRequest', { requestId: 'alice_bob' }, 'tok-charlie'), env, {}, deps)).status, 403);
    assert.equal((await handleCancelFriendRequest(postReq('/api/cancelFriendRequest', { requestId: 'alice_bob' }, 'tok-bob'), env, {}, deps)).status, 403);
    assert.equal((await handleDeclineFriendRequest(postReq('/api/declineFriendRequest', { requestId: 'alice_bob' }, 'tok-alice'), env, {}, deps)).status, 403);

    // Bob declines -> 24h cooldown prevents immediate re-send
    const dec = await handleDeclineFriendRequest(postReq('/api/declineFriendRequest', { requestId: 'alice_bob' }, 'tok-bob'), env, {}, deps);
    assert.equal(dec.status, 200);
    assert.equal(dec.body.status, 'declined');
    assert.equal((await handleSendFriendRequest(postReq('/api/sendFriendRequest', { receiverUid: 'bob' }, 'tok-alice'), env, {}, deps)).status, 412);

    // After 24h cooldown, re-send succeeds & Alice can cancel
    nowMs += FRIEND_LIMITS.DECLINED_COOLDOWN_MS + 1000;
    const resend = await handleSendFriendRequest(postReq('/api/sendFriendRequest', { receiverUid: 'bob' }, 'tok-alice'), env, {}, deps);
    assert.equal(resend.status, 200);
    const can = await handleCancelFriendRequest(postReq('/api/cancelFriendRequest', { requestId: 'alice_bob' }, 'tok-alice'), env, {}, deps);
    assert.equal(can.status, 200);
    assert.equal(can.body.status, 'cancelled');
    assert.equal(server.docs.has('friendRequests/alice_bob'), false);

    // Send & accept (with concurrent ABORTED retry safety)
    await handleSendFriendRequest(postReq('/api/sendFriendRequest', { receiverUid: 'bob' }, 'tok-alice'), env, {}, deps);
    server.injectAborts(1);
    const [ac1, ac2] = await Promise.all([
        handleAcceptFriendRequest(postReq('/api/acceptFriendRequest', { requestId: 'alice_bob' }, 'tok-bob'), env, {}, deps),
        handleAcceptFriendRequest(postReq('/api/acceptFriendRequest', { requestId: 'alice_bob' }, 'tok-bob'), env, {}, deps)
    ]);
    assert.deepEqual([ac1.status, ac2.status].sort(), [200, 412]);
    assert.equal(server.docs.get('friendships/alice_bob').status, 'accepted');

    // Non-participant cannot remove; Alice can remove
    assert.equal((await handleRemoveFriend(postReq('/api/removeFriend', { partnerUid: 'bob' }, 'tok-charlie'), env, {}, deps)).status, 404);
    assert.equal((await handleRemoveFriend(postReq('/api/removeFriend', { partnerUid: 'bob' }, 'tok-alice'), env, {}, deps)).status, 200);
    assert.equal(server.docs.has('friendships/alice_bob'), false);
});

test('SOC-4. assignFriendId preserves valid code & avoids collisions when issuing new code', async () => {
    const server = createMockFirestore();
    server.seed('users/alice', { uid: 'alice', displayName: 'Alice', friendId: 'SS-ALIC1111', level: 5 });
    server.seed('publicProfiles/alice', { uid: 'alice', displayName: 'Alice', friendId: 'SS-ALIC1111' });
    server.seed('friendCodes/SS-ALIC1111', { uid: 'alice', friendId: 'SS-ALIC1111' });

    server.seed('users/bob', { uid: 'bob', displayName: 'Bob', friendId: '', level: 3 });
    server.seed('friendCodes/SS-BOBB0001', { uid: 'someone_else', friendId: 'SS-BOBB0001' });

    const env = { FIREBASE_PROJECT_ID: 'shooting-sky-staging' };
    const seq = ['SS-BOBB0001', 'SS-BOBB9999'];
    let idx = 0;
    const deps = makeDeps(server, { generateCandidateCode: () => seq[Math.min(idx++, seq.length - 1)] });

    // Existing valid ID preserved
    const preserved = await handleAssignFriendId(postReq('/api/assignFriendId', {}, 'tok-alice'), env, {}, deps);
    assert.equal(preserved.status, 200);
    assert.equal(preserved.body.friendId, 'SS-ALIC1111');
    assert.equal(preserved.body.preserved, true);

    // Colliding candidate skipped, unique code assigned
    const issued = await handleAssignFriendId(postReq('/api/assignFriendId', {}, 'tok-bob'), env, {}, deps);
    assert.equal(issued.status, 200);
    assert.equal(issued.body.friendId, 'SS-BOBB9999');
    assert.equal(issued.body.preserved, false);
    assert.equal(server.docs.get('friendCodes/SS-BOBB9999').uid, 'bob');
});

test('SOC-5. lookupFriendByCode filters private fields, hides banned users & validates format', async () => {
    const server = createMockFirestore();
    seedPlayers(server);
    const env = { FIREBASE_PROJECT_ID: 'shooting-sky-staging' };
    const deps = makeDeps(server);

    // Invalid format
    assert.equal((await handleLookupFriendByCode(postReq('/api/lookupFriendByCode', { friendId: '!!' }), env, {}, deps)).status, 400);

    // Valid lookup strips private fields (e.g. email)
    const found = await handleLookupFriendByCode(postReq('/api/lookupFriendByCode', { friendId: 'ss-bobb2222' }), env, {}, deps);
    assert.equal(found.status, 200);
    assert.equal(found.body.uid, 'bob');
    assert.equal(found.body.displayName, 'Bob');
    assert.equal('email' in found.body, false, 'must never leak private fields');

    // Banned user returns identical 404 as non-existent code (no enumeration)
    const bannedRes = await handleLookupFriendByCode(postReq('/api/lookupFriendByCode', { friendId: 'SS-CHAR3333' }), env, {}, deps);
    const missRes = await handleLookupFriendByCode(postReq('/api/lookupFriendByCode', { friendId: 'SS-NOPE9999' }), env, {}, deps);
    assert.equal(bannedRes.status, 404);
    assert.equal(missRes.status, 404);
    assert.deepEqual(bannedRes.body, missRes.body);
});

test('SOC-6. Rate limiting blocks lookupFriendByCode burst (10/60s -> 429)', async () => {
    const nowMs = 1_767_000_000_000;
    const server = createMockFirestore({ nowMs: () => nowMs });
    seedPlayers(server);
    const env = { FIREBASE_PROJECT_ID: 'shooting-sky-staging' };
    const deps = makeDeps(server, { nowMs: () => nowMs });

    for (let i = 0; i < 10; i++) {
        const res = await handleLookupFriendByCode(postReq('/api/lookupFriendByCode', { friendId: 'SS-BOBB2222' }), env, {}, deps);
        assert.equal(res.status, 200);
    }
    const r11 = await handleLookupFriendByCode(postReq('/api/lookupFriendByCode', { friendId: 'SS-BOBB2222' }), env, {}, deps);
    assert.equal(r11.status, 429);
    assert.equal(r11.body.error.code, 'resource-exhausted');
});
