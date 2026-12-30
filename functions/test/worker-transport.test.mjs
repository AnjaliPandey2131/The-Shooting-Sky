/* -------------------------------------------------------------
   SHOOTING SKY — Phase 4: Worker HTTP Transport Unit Tests
   Executes the real transport helpers and all 13 backend wrappers
   extracted from js/db.js using Node vm + mocked fetch/auth.
   Zero real credentials; zero network calls.
   ------------------------------------------------------------- */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');
const dbSource = fs.readFileSync(path.join(rootDir, 'js/db.js'), 'utf8');

function extractTransportSlice(src) {
    const startMarker = 'export const USE_TRUSTED_BACKEND = false;';
    const endMarker = "import { computeUnlockedWorlds } from './worlds.js';";
    const startIdx = src.indexOf(startMarker);
    const endIdx = src.indexOf(endMarker);
    assert.ok(startIdx !== -1 && endIdx > startIdx, 'Could not locate transport block in js/db.js');
    return src.slice(startIdx, endIdx);
}

function loadTransportWithStubs({
    firebaseEnv = 'staging',
    workerBaseUrls = {
        staging: 'https://staging-api.example.invalid',
        production: 'https://prod-api.example.invalid'
    },
    location = { hostname: 'shooting-sky.example.invalid', search: '' },
    authUser = { getIdToken: async () => 'fake-jwt-token-123' },
    fetchImpl = async () => new Response(JSON.stringify({ ok: true }), { status: 200 })
} = {}) {
    let slice = extractTransportSlice(dbSource);
    slice = slice
        .replace(
            /export const WORKER_API_BASE_URLS = Object\.freeze\(\{[\s\S]*?\}\);/,
            `const WORKER_API_BASE_URLS = Object.freeze(${JSON.stringify(workerBaseUrls)});`
        )
        .replace(/\bexport\s+const\s+/g, 'const ')
        .replace(/\bexport\s+function\s+/g, 'function ')
        .replace(/\bexport\s+async\s+function\s+/g, 'async function ');

    const wrapped = `
        ${slice}
        __exports.USE_TRUSTED_BACKEND = USE_TRUSTED_BACKEND;
        __exports.WORKER_API_BASE_URLS = WORKER_API_BASE_URLS;
        __exports.WORKER_API_BASE_URL = WORKER_API_BASE_URL;
        __exports.resolveWorkerApiBaseUrl = resolveWorkerApiBaseUrl;
        __exports.startTrustedGameSession = startTrustedGameSession;
        __exports.submitGameRunViaBackend = submitGameRunViaBackend;
        __exports.claimDailyRewardViaBackend = claimDailyRewardViaBackend;
        __exports.unlockSkinViaBackend = unlockSkinViaBackend;
        __exports.unlockAbilityViaBackend = unlockAbilityViaBackend;
        __exports.updateProfileViaBackend = updateProfileViaBackend;
        __exports.sendFriendRequestViaBackend = sendFriendRequestViaBackend;
        __exports.acceptFriendRequestViaBackend = acceptFriendRequestViaBackend;
        __exports.declineFriendRequestViaBackend = declineFriendRequestViaBackend;
        __exports.cancelFriendRequestViaBackend = cancelFriendRequestViaBackend;
        __exports.removeFriendViaBackend = removeFriendViaBackend;
        __exports.assignFriendIdViaBackend = assignFriendIdViaBackend;
        __exports.lookupFriendByCodeViaBackend = lookupFriendByCodeViaBackend;
    `;

    const exportsObj = {};
    const ctx = vm.createContext({
        FIREBASE_ENV: firebaseEnv,
        auth: { currentUser: authUser },
        window: { location },
        URL,
        URLSearchParams,
        fetch: fetchImpl,
        Response,
        console,
        __exports: exportsObj
    });
    new vm.Script(wrapped, { filename: 'js/db.js#transport' }).runInContext(ctx);
    return exportsObj;
}

test('TR-1. USE_TRUSTED_BACKEND remains false and no httpsCallable remains in js/db.js', () => {
    assert.match(dbSource, /export const USE_TRUSTED_BACKEND\s*=\s*false\s*;/);
    assert.doesNotMatch(dbSource, /\bhttpsCallable\b/);
    assert.match(dbSource, /import \{ db, functions \} from '\.\/firebase\.js';/);
    assert.match(dbSource, /import \{ auth, FIREBASE_ENV \} from '\.\/firebase\.js';/);
    assert.match(dbSource, /staging:\s*''/);
    assert.match(dbSource, /production:\s*''/);
});

test('TR-2. All 13 backend wrappers map to exact POST /api/* endpoints with Bearer token and JSON body', async () => {
    const calls = [];
    const transport = loadTransportWithStubs({
        firebaseEnv: 'staging',
        fetchImpl: async (url, init) => {
            calls.push({ url, init });
            return new Response(JSON.stringify({ ok: true, echoed: JSON.parse(init.body) }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' }
            });
        }
    });

    const cases = [
        ['startTrustedGameSession', ['time_attack_60', 'moon'], '/api/startGameSession', { mode: 'time_attack_60', worldId: 'moon' }],
        ['submitGameRunViaBackend', [{ runId: 'run-12345678', score: 100 }], '/api/submitGameRun', { runId: 'run-12345678', score: 100 }],
        ['claimDailyRewardViaBackend', [], '/api/claimDailyReward', {}],
        ['unlockSkinViaBackend', ['solar'], '/api/unlockSkin', { skinId: 'solar' }],
        ['unlockAbilityViaBackend', ['shield'], '/api/unlockAbility', { abilityId: 'shield' }],
        ['updateProfileViaBackend', [{ displayName: 'Nova' }], '/api/updateProfile', { displayName: 'Nova' }],
        ['sendFriendRequestViaBackend', ['uid-2'], '/api/sendFriendRequest', { receiverUid: 'uid-2' }],
        ['acceptFriendRequestViaBackend', ['req-1'], '/api/acceptFriendRequest', { requestId: 'req-1' }],
        ['declineFriendRequestViaBackend', ['req-2'], '/api/declineFriendRequest', { requestId: 'req-2' }],
        ['cancelFriendRequestViaBackend', ['req-3'], '/api/cancelFriendRequest', { requestId: 'req-3' }],
        ['removeFriendViaBackend', ['uid-3'], '/api/removeFriend', { partnerUid: 'uid-3' }],
        ['assignFriendIdViaBackend', [], '/api/assignFriendId', {}],
        ['lookupFriendByCodeViaBackend', ['SS-NOVA1234'], '/api/lookupFriendByCode', { friendId: 'SS-NOVA1234' }]
    ];

    for (const [fnName, args, expectedPath, expectedBody] of cases) {
        const res = await transport[fnName](...args);
        assert.equal(res.ok, true);
        assert.deepEqual(JSON.parse(JSON.stringify(res.echoed)), expectedBody);
        const last = calls[calls.length - 1];
        assert.equal(last.url, `https://staging-api.example.invalid${expectedPath}`);
        assert.equal(last.init.method, 'POST');
        assert.equal(last.init.headers['Content-Type'], 'application/json');
        assert.equal(last.init.headers.Authorization, 'Bearer fake-jwt-token-123');
        assert.ok(!last.url.includes('fake-jwt-token-123'), 'Token must never be placed in URL');
    }
    assert.equal(calls.length, 13, 'Each wrapper must perform exactly one request');
});

test('TR-3. Staging vs Production base URL separation and fail-closed unconfigured behavior', () => {
    const staging = loadTransportWithStubs({ firebaseEnv: 'staging' });
    assert.equal(staging.resolveWorkerApiBaseUrl('staging'), 'https://staging-api.example.invalid');
    assert.equal(staging.resolveWorkerApiBaseUrl('production'), 'https://prod-api.example.invalid');

    const unconfigured = loadTransportWithStubs({
        firebaseEnv: 'production',
        workerBaseUrls: { staging: 'https://staging-api.example.invalid', production: '' }
    });
    assert.throws(
        () => unconfigured.resolveWorkerApiBaseUrl('production'),
        (err) => err.code === 'failed-precondition' && /not configured/i.test(err.message)
    );

    const insecureProd = loadTransportWithStubs({
        firebaseEnv: 'production',
        workerBaseUrls: { staging: '', production: 'http://prod-api.example.invalid' }
    });
    assert.throws(
        () => insecureProd.resolveWorkerApiBaseUrl('production'),
        (err) => err.code === 'failed-precondition'
    );

    // Localhost loopback override allowed only on loopback host & loopback target
    const localOk = loadTransportWithStubs({
        firebaseEnv: 'staging',
        workerBaseUrls: { staging: '', production: '' },
        location: { hostname: 'localhost', search: '?firebaseEnv=staging&workerApi=http://127.0.0.1:8787' }
    });
    assert.equal(localOk.resolveWorkerApiBaseUrl('staging'), 'http://127.0.0.1:8787');

    // Non-loopback override rejected even on localhost
    const localExternal = loadTransportWithStubs({
        firebaseEnv: 'staging',
        workerBaseUrls: { staging: '', production: '' },
        location: { hostname: 'localhost', search: '?workerApi=https://evil.example.invalid' }
    });
    assert.throws(
        () => localExternal.resolveWorkerApiBaseUrl('staging'),
        (err) => err.code === 'invalid-argument'
    );

    // Override ignored completely on non-localhost origins
    const prodIgnoreOverride = loadTransportWithStubs({
        firebaseEnv: 'production',
        location: { hostname: 'shooting-sky.example.invalid', search: '?workerApi=http://127.0.0.1:8787' }
    });
    assert.equal(prodIgnoreOverride.resolveWorkerApiBaseUrl('production'), 'https://prod-api.example.invalid');
});

test('TR-4. Missing auth user and expired/failing getIdToken fail before sending HTTP request', async () => {
    let fetchCalled = 0;
    const noUser = loadTransportWithStubs({
        authUser: null,
        fetchImpl: async () => { fetchCalled += 1; return new Response('{}', { status: 200 }); }
    });
    await assert.rejects(
        () => noUser.startTrustedGameSession('classic', 'earth'),
        (err) => err.code === 'unauthenticated' && err.status === 401
    );

    const tokenFail = loadTransportWithStubs({
        authUser: { getIdToken: async () => { throw new Error('token expired'); } },
        fetchImpl: async () => { fetchCalled += 1; return new Response('{}', { status: 200 }); }
    });
    await assert.rejects(
        () => tokenFail.claimDailyRewardViaBackend(),
        (err) => err.code === 'unauthenticated' && err.status === 401
    );
    assert.equal(fetchCalled, 0, 'Must never send HTTP request without a valid Firebase ID token');
});

test('TR-5. HTTP error responses (400/401/403/409/429/500) and network failure map safely without retry', async () => {
    const errorMatrix = [
        [400, { ok: false, error: { code: 'invalid-argument', status: 'INVALID_ARGUMENT', message: 'Invalid world.' } }, 'invalid-argument'],
        [401, { ok: false, error: { code: 'unauthenticated', status: 'UNAUTHENTICATED', message: 'Expired.' } }, 'unauthenticated'],
        [403, { ok: false, error: { code: 'permission-denied', status: 'PERMISSION_DENIED', message: 'Denied.' } }, 'permission-denied'],
        [409, { ok: false, error: { code: 'already-exists', status: 'ALREADY_EXISTS', message: 'Already recorded.' } }, 'already-exists'],
        [429, { ok: false, error: { code: 'resource-exhausted', status: 'RESOURCE_EXHAUSTED', message: 'Slow down.' } }, 'resource-exhausted'],
        [500, { ok: false, error: { code: 'internal', status: 'INTERNAL', message: 'Server error.' } }, 'internal']
    ];

    for (const [httpStatus, body, expectedCode] of errorMatrix) {
        let attempts = 0;
        const transport = loadTransportWithStubs({
            fetchImpl: async () => {
                attempts += 1;
                return new Response(JSON.stringify(body), { status: httpStatus });
            }
        });
        await assert.rejects(
            () => transport.submitGameRunViaBackend({ runId: 'run-abc12345', score: 10 }),
            (err) => err.code === expectedCode && err.status === httpStatus
        );
        assert.equal(attempts, 1, `HTTP ${httpStatus} must not auto-retry non-idempotent POST`);
    }

    let netAttempts = 0;
    const netFail = loadTransportWithStubs({
        fetchImpl: async () => {
            netAttempts += 1;
            throw new TypeError('Failed to fetch');
        }
    });
    await assert.rejects(
        () => netFail.unlockSkinViaBackend('solar'),
        (err) => err.code === 'unavailable' && /connection/i.test(err.message)
    );
    assert.equal(netAttempts, 1, 'Network failure must not auto-retry POST');
});

test('TR-6. No Worker fetch occurs when USE_TRUSTED_BACKEND is false (legacy paths preserved)', async () => {
    const startIdx = dbSource.indexOf('export async function saveGameRun(');
    const saveBody = dbSource.slice(startIdx, dbSource.indexOf('\nexport ', startIdx + 1));
    assert.match(saveBody, /if\s*\(\s*USE_TRUSTED_BACKEND\s*\)\s*\{\s*return submitGameRunViaBackend\(runData\);/);
    assert.match(saveBody, /runTransaction\(db,/);
    assert.match(dbSource, /export const USE_TRUSTED_BACKEND\s*=\s*false\s*;/);
});
