/* -------------------------------------------------------------
   SHOOTING SKY — Phase 3B: Firestore REST Adapter Test Suite
   Uses Node.js 22 built-ins (node:test, node:assert/strict) + Web Crypto.
   ZERO real Firebase credentials, ZERO network access, ZERO secrets.
   ------------------------------------------------------------- */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
    DEFAULT_FIRESTORE_SCOPE,
    DEFAULT_OAUTH_TOKEN_URL,
    clearAccessTokenCache,
    parseServiceAccountConfig,
    buildJwtAssertion,
    getServiceAccountAccessToken,
    createServiceAccountTokenProvider
} from '../src/auth/serviceAccountAuth.js';
import {
    serverTimestamp,
    documentReference,
    getDocumentReferenceName,
    firestoreInt,
    firestoreDouble,
    validateDocumentPath,
    validateCollectionPath,
    buildDocumentName,
    encodeValue,
    decodeValue,
    encodeWriteFields,
    decodeDocument
} from '../src/firestore/codec.js';
import {
    REQUIRED_FIRESTORE_IAM_PERMISSIONS,
    createFirestoreRestClient
} from '../src/firestore/restClient.js';
import {
    BackendError,
    mapFirestoreHttpError,
    toPublicErrorResponse
} from '../src/lib/errors.js';
import { enforceRateLimit } from '../src/lib/rateLimitStore.js';

function arrayBufferToBase64(buf) {
    const bytes = new Uint8Array(buf);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
}

function formatPem(label, derBuffer) {
    const b64 = arrayBufferToBase64(derBuffer);
    const lines = b64.match(/.{1,64}/g) || [b64];
    return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----`;
}

function decodeB64UrlJson(seg) {
    const padded = seg + '='.repeat((4 - (seg.length % 4)) % 4);
    const text = atob(padded.replace(/-/g, '+').replace(/_/g, '/'));
    return JSON.parse(text);
}

function decodeB64UrlBytes(seg) {
    const padded = seg + '='.repeat((4 - (seg.length % 4)) % 4);
    const bin = atob(padded.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
}

async function generateTestKeyPair() {
    const kp = await crypto.subtle.generateKey(
        {
            name: 'RSASSA-PKCS1-v1_5',
            modulusLength: 2048,
            publicExponent: new Uint8Array([1, 0, 1]),
            hash: 'SHA-256'
        },
        true,
        ['sign', 'verify']
    );
    const pkcs8 = await crypto.subtle.exportKey('pkcs8', kp.privateKey);
    return {
        privateKeyPem: formatPem('PRIVATE KEY', pkcs8),
        publicKey: kp.publicKey
    };
}

function jsonRes(body, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' }
    });
}

let TEST_KEYS;
test.before(async () => {
    TEST_KEYS = await generateTestKeyPair();
});

test.beforeEach(() => {
    clearAccessTokenCache();
});

test('FS-1. OAuth2 JWT construction & RS256 signature verify with Web Crypto', async () => {
    const nowSec = 1_767_000_000;
    const jwt = await buildJwtAssertion({
        clientEmail: 'worker@shooting-sky-staging.iam.gserviceaccount.com',
        privateKeyPem: TEST_KEYS.privateKeyPem,
        nowSec
    });

    const parts = jwt.split('.');
    assert.equal(parts.length, 3);
    const header = decodeB64UrlJson(parts[0]);
    const payload = decodeB64UrlJson(parts[1]);

    assert.deepEqual(header, { alg: 'RS256', typ: 'JWT' });
    assert.equal(payload.iss, 'worker@shooting-sky-staging.iam.gserviceaccount.com');
    assert.equal(payload.scope, DEFAULT_FIRESTORE_SCOPE);
    assert.equal(payload.aud, DEFAULT_OAUTH_TOKEN_URL);
    assert.equal(payload.iat, nowSec);
    assert.equal(payload.exp, nowSec + 3600);

    const valid = await crypto.subtle.verify(
        'RSASSA-PKCS1-v1_5',
        TEST_KEYS.publicKey,
        decodeB64UrlBytes(parts[2]),
        new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
    );
    assert.equal(valid, true, 'RS256 assertion signature must verify against public key');
});

test('FS-2. OAuth2 token caching, expiry refresh margin, deduplication & mid-flight clear', async () => {
    const env = {
        GOOGLE_CLIENT_EMAIL: 'worker@shooting-sky-staging.iam.gserviceaccount.com',
        GOOGLE_PRIVATE_KEY: TEST_KEYS.privateKeyPem
    };
    let fetchCalls = 0;
    let fakeNowMs = 1_767_000_000_000;
    const fetchFn = async (url, init) => {
        fetchCalls += 1;
        assert.equal(url, DEFAULT_OAUTH_TOKEN_URL);
        assert.equal(init.method, 'POST');
        assert.match(init.body, /grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer/);
        await new Promise((r) => setTimeout(r, 15));
        return jsonRes({ access_token: `tok-${fetchCalls}`, expires_in: 3600 });
    };

    // Concurrent cold-cache calls share one OAuth2 exchange
    const [t1, t2] = await Promise.all([
        getServiceAccountAccessToken(env, { fetchFn, nowMs: () => fakeNowMs }),
        getServiceAccountAccessToken(env, { fetchFn, nowMs: () => fakeNowMs })
    ]);
    assert.equal(fetchCalls, 1);
    assert.equal(t1, 'tok-1');
    assert.equal(t2, 'tok-1');

    // Warm cache reuses token well before expiry
    fakeNowMs += 3000 * 1000;
    const t3 = await getServiceAccountAccessToken(env, { fetchFn, nowMs: () => fakeNowMs });
    assert.equal(fetchCalls, 1);
    assert.equal(t3, 'tok-1');

    // Within 60s refresh margin triggers fresh exchange
    fakeNowMs += 550 * 1000; // 3550s elapsed -> 50s remaining (< 60s margin)
    const t4 = await getServiceAccountAccessToken(env, { fetchFn, nowMs: () => fakeNowMs });
    assert.equal(fetchCalls, 2);
    assert.equal(t4, 'tok-2');

    // Clearing cache mid-flight prevents stale response from polluting cache
    const slowFetch = async () => {
        fetchCalls += 1;
        await new Promise((r) => setTimeout(r, 25));
        return jsonRes({ access_token: `tok-${fetchCalls}`, expires_in: 3600 });
    };
    const pSlow = getServiceAccountAccessToken(env, { fetchFn: slowFetch, nowMs: () => fakeNowMs + 4000_000 });
    clearAccessTokenCache();
    await pSlow;
    const tAfterClear = await getServiceAccountAccessToken(env, { fetchFn: slowFetch, nowMs: () => fakeNowMs + 4000_000 });
    assert.equal(fetchCalls, 4, 'stale mid-flight fetch must not populate cleared cache');
    assert.equal(tAfterClear, 'tok-4');
});

test('FS-3. OAuth2 endpoint failure, malformed JSON, missing fields & timeout handling', async () => {
    const env = {
        FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
            client_email: 'worker@shooting-sky-staging.iam.gserviceaccount.com',
            private_key: TEST_KEYS.privateKeyPem.replace(/\n/g, '\\n')
        })
    };

    await assert.rejects(
        () => getServiceAccountAccessToken(env, { fetchFn: async () => jsonRes({ error: 'invalid_grant' }, 400) }),
        (err) => err instanceof BackendError && err.code === 'unauthenticated' && !err.retryable
    );

    await assert.rejects(
        () => getServiceAccountAccessToken(env, { fetchFn: async () => jsonRes({}, 503) }),
        (err) => err instanceof BackendError && err.code === 'unavailable' && err.retryable
    );

    await assert.rejects(
        () => getServiceAccountAccessToken(env, { fetchFn: async () => new Response('not-json', { status: 200 }) }),
        (err) => err instanceof BackendError && err.code === 'unavailable'
    );

    await assert.rejects(
        () => getServiceAccountAccessToken(env, { fetchFn: async () => jsonRes({ access_token: 'only-token' }, 200) }),
        (err) => err instanceof BackendError && err.code === 'unavailable'
    );

    await assert.rejects(
        () => getServiceAccountAccessToken(env, {
            timeoutMs: 30,
            fetchFn: () => new Promise(() => {})
        }),
        (err) => err instanceof BackendError && err.code === 'deadline-exceeded' && err.retryable
    );
});

test('FS-4. Firestore value codec preserves all supported types, serverTimestamp & rejects NaN/Infinity', () => {
    const date = new Date('2026-12-30T10:15:30.123Z');
    const refName = buildDocumentName('shooting-sky-staging', 'users/u1');
    const sample = {
        str: 'hello',
        int: 42,
        explicitInt: firestoreInt(7),
        bigInt: 9007199254740993n,
        dbl: 3.14159,
        explicitDbl: firestoreDouble(2.0),
        boolT: true,
        boolF: false,
        nil: null,
        ts: date,
        ref: documentReference(refName),
        arr: [1, 'two', { nested: true }],
        emptyArr: [],
        emptyMap: {},
        map: { a: { b: 100 } }
    };

    const encoded = encodeValue(sample);
    assert.deepEqual(encoded.mapValue.fields.int, { integerValue: '42' });
    assert.deepEqual(encoded.mapValue.fields.explicitInt, { integerValue: '7' });
    assert.deepEqual(encoded.mapValue.fields.bigInt, { integerValue: '9007199254740993' });
    assert.deepEqual(encoded.mapValue.fields.dbl, { doubleValue: 3.14159 });
    assert.deepEqual(encoded.mapValue.fields.explicitDbl, { doubleValue: 2 });
    assert.deepEqual(encoded.mapValue.fields.ts, { timestampValue: '2026-12-30T10:15:30.123Z' });
    assert.deepEqual(encoded.mapValue.fields.ref, { referenceValue: refName });

    const decoded = decodeValue(encoded);
    assert.equal(decoded.str, 'hello');
    assert.equal(decoded.int, 42);
    assert.equal(decoded.bigInt, 9007199254740993n);
    assert.equal(decoded.dbl, 3.14159);
    assert.equal(decoded.boolT, true);
    assert.equal(decoded.nil, null);
    assert.equal(decoded.ts.toISOString(), date.toISOString());
    assert.equal(getDocumentReferenceName(decoded.ref), refName);
    assert.deepEqual(decoded.arr, [1, 'two', { nested: true }]);
    assert.deepEqual(decoded.emptyArr, []);
    assert.deepEqual(decoded.emptyMap, {});

    // ISO mode option
    assert.equal(decodeValue({ timestampValue: '2026-12-30T10:15:30.123Z' }, { timestampsAs: 'iso' }), '2026-12-30T10:15:30.123Z');

    // serverTimestamp separated into updateTransforms (including nested map!)
    const wf = encodeWriteFields({
        score: 500,
        meta: { updatedAt: serverTimestamp(), version: 1 },
        createdAt: serverTimestamp()
    });
    assert.deepEqual(wf.fieldTransforms, [
        { fieldPath: 'meta.updatedAt', setToServerValue: 'REQUEST_TIME' },
        { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }
    ]);
    assert.deepEqual(wf.fields.score, { integerValue: '500' });

    assert.throws(() => encodeValue(NaN), (e) => e instanceof BackendError && e.code === 'invalid-argument');
    assert.throws(() => encodeValue(Infinity), (e) => e instanceof BackendError && e.code === 'invalid-argument');
    assert.throws(() => encodeValue(serverTimestamp()), (e) => e instanceof BackendError && e.code === 'invalid-argument');
});

test('FS-5. Document CRUD operations & safe retry semantics', async () => {
    const calls = [];
    let getFailuresLeft = 1;
    const client = createFirestoreRestClient({
        projectId: 'shooting-sky-staging',
        getAccessToken: async () => 'test-bearer',
        retryBaseDelayMs: 1,
        fetchFn: async (url, init) => {
            calls.push({ url, method: init.method, auth: init.headers.Authorization, body: init.body ? JSON.parse(init.body) : null });
            if (init.method === 'GET' && url.endsWith('/users/u1')) {
                if (getFailuresLeft > 0) {
                    getFailuresLeft -= 1;
                    return jsonRes({ error: { status: 'UNAVAILABLE', message: 'transient' } }, 503);
                }
                return jsonRes({
                    name: 'projects/shooting-sky-staging/databases/(default)/documents/users/u1',
                    fields: { score: { integerValue: '1200' }, name: { stringValue: 'Pilot' } },
                    createTime: '2026-12-30T00:00:00Z',
                    updateTime: '2026-12-30T01:00:00Z'
                });
            }
            if (init.method === 'GET' && url.endsWith('/users/missing')) {
                return jsonRes({ error: { status: 'NOT_FOUND', message: 'not found' } }, 404);
            }
            if (url.endsWith('/documents:commit')) {
                return jsonRes({ writeResults: [{ updateTime: '2026-12-30T02:00:00Z' }], commitTime: '2026-12-30T02:00:00Z' });
            }
            return jsonRes({ error: { status: 'NOT_FOUND' } }, 404);
        }
    });

    // Safe read retries once on transient 503 and succeeds
    const doc = await client.getDocument('users/u1');
    assert.equal(doc.exists, true);
    assert.equal(doc.id, 'u1');
    assert.deepEqual(doc.data, { score: 1200, name: 'Pilot' });
    assert.equal(calls.length, 2);
    assert.equal(calls[0].auth, 'Bearer test-bearer');

    // Missing document returns exists: false (no throw)
    const missing = await client.getDocument('users/missing');
    assert.equal(missing.exists, false);
    assert.equal(missing.data, null);

    // Create uses exists: false precondition (never overwrites!)
    await client.createDocument('gameSessions/run-1', { runId: 'run-1', createdAt: serverTimestamp() });
    const createCall = calls[calls.length - 1];
    assert.deepEqual(createCall.body.writes[0].currentDocument, { exists: false });
    assert.deepEqual(createCall.body.writes[0].updateTransforms, [
        { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }
    ]);

    // Update uses exists: true precondition + updateMask
    await client.updateDocument('users/u1', { name: 'Ace' });
    const updCall = calls[calls.length - 1];
    assert.deepEqual(updCall.body.writes[0].currentDocument, { exists: true });
    assert.deepEqual(updCall.body.writes[0].updateMask, { fieldPaths: ['name'] });

    // Delete sends delete write
    await client.deleteDocument('users/u1', { exists: true });
    const delCall = calls[calls.length - 1];
    assert.ok(delCall.body.writes[0].delete.endsWith('/users/u1'));
    assert.deepEqual(delCall.body.writes[0].currentDocument, { exists: true });

    // Non-idempotent create MUST NOT retry blindly on 503
    let writeAttempts = 0;
    const noRetryClient = createFirestoreRestClient({
        projectId: 'shooting-sky-staging',
        getAccessToken: async () => 'test-bearer',
        retryBaseDelayMs: 1,
        fetchFn: async () => {
            writeAttempts += 1;
            return jsonRes({ error: { status: 'UNAVAILABLE' } }, 503);
        }
    });
    await assert.rejects(
        () => noRetryClient.createDocument('gameSessions/run-2', { runId: 'run-2' }),
        (e) => e instanceof BackendError && e.code === 'unavailable'
    );
    assert.equal(writeAttempts, 1, 'non-idempotent write must not retry blindly');
});

test('FS-6. Structured query decodes matching documents & empty readTime responses', async () => {
    const client = createFirestoreRestClient({
        projectId: 'shooting-sky-staging',
        getAccessToken: async () => 'test-bearer',
        fetchFn: async (url, init) => {
            assert.ok(url.endsWith('/documents:runQuery'));
            const body = JSON.parse(init.body);
            if (body.structuredQuery.from[0].collectionId === 'empty') {
                return jsonRes([{ readTime: '2026-12-30T00:00:00Z' }]);
            }
            return jsonRes([
                {
                    document: {
                        name: 'projects/shooting-sky-staging/databases/(default)/documents/leaderboard/u1',
                        fields: { bestScore: { integerValue: '5000' } }
                    }
                },
                { readTime: '2026-12-30T00:00:00Z' }
            ]);
        }
    });

    const rows = await client.runQuery('', { from: [{ collectionId: 'leaderboard' }], limit: 10 });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].id, 'u1');
    assert.equal(rows[0].data.bestScore, 5000);

    const empty = await client.runQuery('', { from: [{ collectionId: 'empty' }] });
    assert.deepEqual(empty, []);
});

test('FS-7. Transaction commit, conflict retry with rollback & stable runId outside callback', async () => {
    const events = [];
    let txCounter = 0;
    const seenRunIds = [];
    const seenRetryTokens = [];

    const client = createFirestoreRestClient({
        projectId: 'shooting-sky-staging',
        getAccessToken: async () => 'test-bearer',
        retryBaseDelayMs: 1,
        fetchFn: async (url, init) => {
            const body = init.body ? JSON.parse(init.body) : null;
            if (url.endsWith(':beginTransaction')) {
                txCounter += 1;
                seenRetryTokens.push(body?.options?.readWrite?.retryTransaction || null);
                events.push(`begin:${txCounter}`);
                return jsonRes({ transaction: `tx-${txCounter}` });
            }
            if (init.method === 'GET') {
                events.push(`get:${url.split('transaction=')[1]}`);
                return jsonRes({
                    name: 'projects/shooting-sky-staging/databases/(default)/documents/rateLimits/u1_startGameSession',
                    fields: { count: { integerValue: '1' }, windowStartMs: { integerValue: '1000' } }
                });
            }
            if (url.endsWith(':commit')) {
                events.push(`commit:${body.transaction}`);
                if (body.transaction === 'tx-1') {
                    return jsonRes({ error: { status: 'ABORTED', message: 'contention' } }, 409);
                }
                return jsonRes({ writeResults: [{ updateTime: '2026-12-30T00:00:00Z' }] });
            }
            if (url.endsWith(':rollback')) {
                events.push(`rollback:${body.transaction}`);
                return jsonRes({});
            }
            return jsonRes({}, 404);
        }
    });

    // Phase 3A correction #2: stable runId generated OUTSIDE retry callback
    const stableRunId = 'run-stable-uuid-001';
    const out = await client.runTransaction(async (tx) => {
        seenRunIds.push(stableRunId);
        const snap = await tx.get('rateLimits/u1_startGameSession');
        tx.set('rateLimits/u1_startGameSession', { count: snap.data.count + 1 }, { merge: true });
        tx.create(`gameSessions/${stableRunId}`, { runId: stableRunId });
        return { runId: stableRunId, attempt: tx.attempt };
    });

    assert.equal(out.runId, stableRunId);
    assert.equal(out.attempt, 2);
    assert.deepEqual(seenRunIds, [stableRunId, stableRunId], 'runId must stay identical across retries');
    assert.deepEqual(seenRetryTokens, [null, 'tx-1'], 'second attempt passes previous tx as retryTransaction');
    assert.deepEqual(events, [
        'begin:1', 'get:tx-1', 'commit:tx-1', 'rollback:tx-1',
        'begin:2', 'get:tx-2', 'commit:tx-2'
    ]);

    // Callback error triggers rollback and propagates cleanly without retrying
    const failEvents = [];
    const failClient = createFirestoreRestClient({
        projectId: 'shooting-sky-staging',
        getAccessToken: async () => 'test-bearer',
        retryBaseDelayMs: 1,
        fetchFn: async (url) => {
            if (url.endsWith(':beginTransaction')) { failEvents.push('begin'); return jsonRes({ transaction: 'tx-err' }); }
            if (url.endsWith(':rollback')) { failEvents.push('rollback'); return jsonRes({}); }
            if (url.endsWith(':commit')) { failEvents.push('commit'); return jsonRes({}); }
            return jsonRes({}, 404);
        }
    });
    await assert.rejects(
        () => failClient.runTransaction(async () => { throw new BackendError('failed-precondition', 'bad state'); }),
        (e) => e instanceof BackendError && e.code === 'failed-precondition'
    );
    assert.deepEqual(failEvents, ['begin', 'rollback']);
});

test('FS-8. Worker rateLimitStore reuses functions/lib/rateLimit.js atomically', async () => {
    const store = new Map();
    const client = createFirestoreRestClient({
        projectId: 'shooting-sky-staging',
        getAccessToken: async () => 'test-bearer',
        retryBaseDelayMs: 1,
        fetchFn: async (url, init) => {
            const body = init.body ? JSON.parse(init.body) : null;
            if (url.endsWith(':beginTransaction')) return jsonRes({ transaction: 'tx-rl' });
            if (init.method === 'GET') {
                const key = url.split('/documents/')[1].split('?')[0];
                const rec = store.get(key);
                if (!rec) return jsonRes({ error: { status: 'NOT_FOUND' } }, 404);
                return jsonRes({
                    name: `projects/shooting-sky-staging/databases/(default)/documents/${key}`,
                    fields: {
                        count: { integerValue: String(rec.count) },
                        windowStartMs: { integerValue: String(rec.windowStartMs) }
                    }
                });
            }
            if (url.endsWith(':commit')) {
                for (const w of body.writes || []) {
                    const key = w.update.name.split('/documents/')[1];
                    store.set(key, {
                        count: Number(w.update.fields.count.integerValue),
                        windowStartMs: Number(w.update.fields.windowStartMs.integerValue)
                    });
                }
                return jsonRes({ writeResults: [{}] });
            }
            return jsonRes({});
        }
    });

    // startGameSession limit is 12 / 60_000ms
    for (let i = 0; i < 12; i++) {
        const res = await enforceRateLimit(client, 'user_1', 'startGameSession', { nowMs: 100_000 });
        assert.equal(res.ok, true);
    }
    await assert.rejects(
        () => enforceRateLimit(client, 'user_1', 'startGameSession', { nowMs: 100_001 }),
        (e) => e instanceof BackendError && e.code === 'resource-exhausted'
    );
});

test('FS-9. Error mapping, IAM checklist, config validation & path guards', () => {
    assert.ok(
        REQUIRED_FIRESTORE_IAM_PERMISSIONS.includes('datastore.databases.get'),
        'Phase 3A correction #1: IAM list must include datastore.databases.get'
    );

    const cases = [
        [400, { error: { status: 'INVALID_ARGUMENT', message: 'internal detail' } }, 'invalid-argument', false],
        [401, { error: { status: 'UNAUTHENTICATED' } }, 'unauthenticated', false],
        [403, { error: { status: 'PERMISSION_DENIED' } }, 'permission-denied', false],
        [404, { error: { status: 'NOT_FOUND' } }, 'not-found', false],
        [409, { error: { status: 'ABORTED' } }, 'aborted', true],
        [409, { error: { status: 'ALREADY_EXISTS' } }, 'already-exists', false],
        [412, { error: { status: 'FAILED_PRECONDITION' } }, 'failed-precondition', false],
        [429, { error: { status: 'RESOURCE_EXHAUSTED' } }, 'resource-exhausted', true],
        [503, { error: { status: 'UNAVAILABLE' } }, 'unavailable', true],
        [504, { error: { status: 'DEADLINE_EXCEEDED' } }, 'deadline-exceeded', true]
    ];
    for (const [status, body, code, retryable] of cases) {
        const err = mapFirestoreHttpError(status, body, 'Test');
        assert.equal(err.code, code);
        assert.equal(err.retryable, retryable);
        const pub = toPublicErrorResponse(err);
        assert.equal(pub.body.ok, false);
        assert.equal(pub.body.error.code, code);
        assert.ok(!pub.body.error.message.includes('internal detail'));
    }

    // Missing / invalid configs fail closed
    assert.throws(() => parseServiceAccountConfig(null), (e) => e instanceof BackendError);
    assert.throws(() => parseServiceAccountConfig({}), (e) => e instanceof BackendError);
    assert.throws(() => parseServiceAccountConfig({ FIREBASE_SERVICE_ACCOUNT_JSON: '{bad' }), (e) => e instanceof BackendError);
    assert.throws(() => createFirestoreRestClient({ projectId: '', getAccessToken: async () => 'x' }), (e) => e instanceof BackendError);
    assert.throws(() => createFirestoreRestClient({ projectId: 'p', getAccessToken: null }), (e) => e instanceof BackendError);

    // Path validation rejects odd/even mismatch & traversal
    assert.equal(validateDocumentPath('users/u1'), 'users/u1');
    assert.equal(validateCollectionPath('users/u1/gameRuns'), 'users/u1/gameRuns');
    assert.throws(() => validateDocumentPath('users'), (e) => e instanceof BackendError);
    assert.throws(() => validateDocumentPath('users/../secret/a'), (e) => e instanceof BackendError);
    assert.throws(() => validateCollectionPath('users/u1'), (e) => e instanceof BackendError);
});

test('FS-10. Zero secret leakage in logs, errors & public error responses', async () => {
    const sentinelKey = TEST_KEYS.privateKeyPem.slice(30, 70);
    const sentinelToken = 'ya29.SUPER_SECRET_SENTINEL_TOKEN_12345';
    const logged = [];
    const origLog = console.log;
    const origWarn = console.warn;
    const origErr = console.error;
    console.log = (...a) => logged.push(a.join(' '));
    console.warn = (...a) => logged.push(a.join(' '));
    console.error = (...a) => logged.push(a.join(' '));

    try {
        const provider = createServiceAccountTokenProvider({
            GOOGLE_CLIENT_EMAIL: 'worker@shooting-sky-staging.iam.gserviceaccount.com',
            GOOGLE_PRIVATE_KEY: TEST_KEYS.privateKeyPem
        }, {
            fetchFn: async () => jsonRes({ access_token: sentinelToken, expires_in: 3600 })
        });
        const tok = await provider.getAccessToken();
        assert.equal(tok, sentinelToken);

        const client = createFirestoreRestClient({
            projectId: 'shooting-sky-staging',
            getAccessToken: () => provider.getAccessToken(),
            fetchFn: async () => jsonRes({ error: { status: 'PERMISSION_DENIED', message: `leaked ${sentinelToken}` } }, 403)
        });
        let caught = null;
        try {
            await client.getDocument('users/u1');
        } catch (err) {
            caught = err;
        }
        assert.ok(caught instanceof BackendError);
        const pub = JSON.stringify(toPublicErrorResponse(caught));
        const allOutput = `${logged.join('\n')}\n${caught.message}\n${pub}`;
        assert.ok(!allOutput.includes(sentinelKey), 'private key material must never leak');
        assert.ok(!allOutput.includes(sentinelToken), 'access token must never leak');
    } finally {
        console.log = origLog;
        console.warn = origWarn;
        console.error = origErr;
    }
});
