/* -------------------------------------------------------------
   SHOOTING SKY — Phase 2A: Firebase ID Token Verifier Tests
   Uses Web Crypto generated RSA-2048 key pairs & mocked JWKS.
   Zero real credentials, zero network calls.
   ------------------------------------------------------------- */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
    verifyFirebaseIdToken,
    extractBearerToken,
    clearJwksCache,
    RECOMMENDED_CLOCK_SKEW_SEC,
    DEFAULT_JWKS_TIMEOUT_MS
} from '../src/auth/firebaseTokenVerifier.js';

const PROJECT_ID = 'shooting-sky-staging';
const NOW_SEC = 1_766_600_000;
const NOW_MS = NOW_SEC * 1000;

function toBase64Url(input) {
    const bytes = input instanceof Uint8Array
        ? input
        : new TextEncoder().encode(input);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function generateRsaPair(kid = 'test-kid-1') {
    const pair = await crypto.subtle.generateKey(
        {
            name: 'RSASSA-PKCS1-v1_5',
            modulusLength: 2048,
            publicExponent: new Uint8Array([1, 0, 1]),
            hash: 'SHA-256'
        },
        true,
        ['sign', 'verify']
    );
    const pubJwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
    return {
        kid,
        privateKey: pair.privateKey,
        publicJwk: { ...pubJwk, kid, alg: 'RS256', use: 'sig' }
    };
}

async function signJwt(header, payload, privateKey) {
    const h = toBase64Url(JSON.stringify(header));
    const p = toBase64Url(JSON.stringify(payload));
    const signingInput = new TextEncoder().encode(`${h}.${p}`);
    const sig = new Uint8Array(
        await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, signingInput)
    );
    return `${h}.${p}.${toBase64Url(sig)}`;
}

function makeMockFetch(jwks, cacheControl = 'public, max-age=3600') {
    let fetchCount = 0;
    const fetchFn = async () => {
        fetchCount += 1;
        return new Response(JSON.stringify({ keys: jwks }), {
            status: 200,
            headers: {
                'Content-Type': 'application/json',
                'Cache-Control': cacheControl
            }
        });
    };
    return { fetchFn, getCount: () => fetchCount };
}

function basePayload(overrides = {}) {
    return {
        iss: `https://securetoken.google.com/${PROJECT_ID}`,
        aud: PROJECT_ID,
        sub: 'firebase-test-uid-123',
        iat: NOW_SEC - 60,
        exp: NOW_SEC + 3540,
        auth_time: NOW_SEC - 60,
        email: 'player@test.local',
        ...overrides
    };
}

const keyPairPromise = generateRsaPair('kid-primary');
const wrongKeyPairPromise = generateRsaPair('kid-primary');

test('TOK-1. Valid RS256 signed Firebase ID token succeeds & returns uid + claims', async () => {
    clearJwksCache();
    const kp = await keyPairPromise;
    const mock = makeMockFetch([kp.publicJwk]);
    const token = await signJwt({ alg: 'RS256', typ: 'JWT', kid: kp.kid }, basePayload(), kp.privateKey);

    const res = await verifyFirebaseIdToken(token, { projectId: PROJECT_ID, fetchFn: mock.fetchFn, nowMs: NOW_MS });
    assert.equal(res.ok, true);
    assert.equal(res.uid, 'firebase-test-uid-123');
    assert.equal(res.claims.aud, PROJECT_ID);
    assert.equal(mock.getCount(), 1);

    // Second call uses cached JWKS (no extra fetch!)
    const res2 = await verifyFirebaseIdToken(token, { projectId: PROJECT_ID, fetchFn: mock.fetchFn, nowMs: NOW_MS + 10_000 });
    assert.equal(res2.ok, true);
    assert.equal(mock.getCount(), 1);
});

test('TOK-2. Malformed JWT and missing segments rejected', async () => {
    const kp = await keyPairPromise;
    const mock = makeMockFetch([kp.publicJwk]);
    for (const bad of ['', null, undefined, 'not-a-jwt', 'only.two', 'a.b.c.d', 'a..c', '@@.bb.cc']) {
        const res = await verifyFirebaseIdToken(bad, { projectId: PROJECT_ID, fetchFn: mock.fetchFn, nowMs: NOW_MS });
        assert.equal(res.ok, false);
        assert.equal(res.error.status, 'UNAUTHENTICATED');
    }
});

test('TOK-3. Unsigned alg:none JWT rejected', async () => {
    const kp = await keyPairPromise;
    const mock = makeMockFetch([kp.publicJwk]);
    const fake = `${toBase64Url(JSON.stringify({ alg: 'none', kid: kp.kid }))}.${toBase64Url(JSON.stringify(basePayload()))}.abc`;
    const res = await verifyFirebaseIdToken(fake, { projectId: PROJECT_ID, fetchFn: mock.fetchFn, nowMs: NOW_MS });
    assert.equal(res.ok, false);
    assert.equal(res.error.status, 'UNAUTHENTICATED');
});

test('TOK-4. Invalid RS256 signature (signed with wrong key) rejected', async () => {
    clearJwksCache();
    const kp = await keyPairPromise;
    const wrongKp = await wrongKeyPairPromise;
    const mock = makeMockFetch([kp.publicJwk]);
    const token = await signJwt({ alg: 'RS256', kid: kp.kid }, basePayload(), wrongKp.privateKey);
    const res = await verifyFirebaseIdToken(token, { projectId: PROJECT_ID, fetchFn: mock.fetchFn, nowMs: NOW_MS });
    assert.equal(res.ok, false);
    assert.match(res.error.message, /signature/i);
});

test('TOK-5. Wrong issuer rejected', async () => {
    clearJwksCache();
    const kp = await keyPairPromise;
    const mock = makeMockFetch([kp.publicJwk]);
    const token = await signJwt(
        { alg: 'RS256', kid: kp.kid },
        basePayload({ iss: 'https://securetoken.google.com/shooting-sky-11975' }),
        kp.privateKey
    );
    const res = await verifyFirebaseIdToken(token, { projectId: PROJECT_ID, fetchFn: mock.fetchFn, nowMs: NOW_MS });
    assert.equal(res.ok, false);
    assert.match(res.error.message, /issuer/i);
});

test('TOK-6. Wrong audience rejected', async () => {
    clearJwksCache();
    const kp = await keyPairPromise;
    const mock = makeMockFetch([kp.publicJwk]);
    const token = await signJwt(
        { alg: 'RS256', kid: kp.kid },
        basePayload({ aud: 'shooting-sky-11975' }),
        kp.privateKey
    );
    const res = await verifyFirebaseIdToken(token, { projectId: PROJECT_ID, fetchFn: mock.fetchFn, nowMs: NOW_MS });
    assert.equal(res.ok, false);
    assert.match(res.error.message, /audience/i);
});

test('TOK-7. Expired token rejected', async () => {
    clearJwksCache();
    const kp = await keyPairPromise;
    const mock = makeMockFetch([kp.publicJwk]);
    const token = await signJwt(
        { alg: 'RS256', kid: kp.kid },
        basePayload({ exp: NOW_SEC - 10 }),
        kp.privateKey
    );
    const res = await verifyFirebaseIdToken(token, { projectId: PROJECT_ID, fetchFn: mock.fetchFn, nowMs: NOW_MS });
    assert.equal(res.ok, false);
    assert.match(res.error.message, /expired/i);
});

test('TOK-8. Future issued-at time rejected', async () => {
    clearJwksCache();
    const kp = await keyPairPromise;
    const mock = makeMockFetch([kp.publicJwk]);
    const token = await signJwt(
        { alg: 'RS256', kid: kp.kid },
        basePayload({ iat: NOW_SEC + 120 }),
        kp.privateKey
    );
    const res = await verifyFirebaseIdToken(token, { projectId: PROJECT_ID, fetchFn: mock.fetchFn, nowMs: NOW_MS });
    assert.equal(res.ok, false);
    assert.match(res.error.message, /future/i);
});

test('TOK-9. Empty or whitespace subject rejected', async () => {
    clearJwksCache();
    const kp = await keyPairPromise;
    const mock = makeMockFetch([kp.publicJwk]);
    for (const sub of ['', '   ', null]) {
        const token = await signJwt(
            { alg: 'RS256', kid: kp.kid },
            basePayload({ sub }),
            kp.privateKey
        );
        const res = await verifyFirebaseIdToken(token, { projectId: PROJECT_ID, fetchFn: mock.fetchFn, nowMs: NOW_MS });
        assert.equal(res.ok, false);
        assert.match(res.error.message, /subject/i);
    }
});

test('TOK-10. extractBearerToken reads only Authorization Bearer header', () => {
    assert.equal(extractBearerToken(new Request('http://127.0.0.1/x', { headers: { Authorization: 'Bearer abc.def.ghi' } })), 'abc.def.ghi');
    assert.equal(extractBearerToken(new Request('http://127.0.0.1/x', { headers: { Authorization: 'Basic abc' } })), null);
    assert.equal(extractBearerToken(new Request('http://127.0.0.1/x', { headers: { 'X-User-Id': 'spoofed' } })), null);
});

const rotatedKeyPairPromise = generateRsaPair('kid-rotated');

test('TOK-11. Concurrent cold-cache JWKS fetches are deduplicated into one request', async () => {
    clearJwksCache();
    const kp = await keyPairPromise;
    const token = await signJwt({ alg: 'RS256', kid: kp.kid }, basePayload(), kp.privateKey);

    let fetchCount = 0;
    let releaseFetch;
    const fetchGate = new Promise((resolve) => { releaseFetch = resolve; });
    const fetchFn = async () => {
        fetchCount += 1;
        await fetchGate;
        return new Response(JSON.stringify({ keys: [kp.publicJwk] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' }
        });
    };

    const pending = Promise.all([
        verifyFirebaseIdToken(token, { projectId: PROJECT_ID, fetchFn, nowMs: NOW_MS }),
        verifyFirebaseIdToken(token, { projectId: PROJECT_ID, fetchFn, nowMs: NOW_MS }),
        verifyFirebaseIdToken(token, { projectId: PROJECT_ID, fetchFn, nowMs: NOW_MS }),
        verifyFirebaseIdToken(token, { projectId: PROJECT_ID, fetchFn, nowMs: NOW_MS })
    ]);

    // Give microtasks a chance to enter _loadPublicKeys before releasing the mock fetch.
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(fetchCount, 1);
    releaseFetch();

    const results = await pending;
    assert.equal(fetchCount, 1);
    for (const res of results) {
        assert.equal(res.ok, true);
        assert.equal(res.uid, 'firebase-test-uid-123');
    }
});

test('TOK-12. JWKS fetch timeout aborts hung requests & clears in-flight state', async () => {
    clearJwksCache();
    assert.equal(DEFAULT_JWKS_TIMEOUT_MS, 5000);
    const kp = await keyPairPromise;
    const token = await signJwt({ alg: 'RS256', kid: kp.kid }, basePayload(), kp.privateKey);

    let call = 0;
    let sawSignal = false;
    const fetchFn = async (_url, init) => {
        call += 1;
        if (call === 1) {
            sawSignal = init?.signal instanceof AbortSignal;
            return new Promise((_resolve, reject) => {
                // Keep Node's event loop alive because AbortSignal.timeout() uses an unref'd timer.
                const safetyTimer = setTimeout(() => {
                    reject(new Error('AbortSignal.timeout did not abort within 2000ms'));
                }, 2000);
                init?.signal?.addEventListener('abort', () => {
                    clearTimeout(safetyTimer);
                    reject(init.signal.reason || new DOMException('Aborted', 'AbortError'));
                }, { once: true });
            });
        }
        return new Response(JSON.stringify({ keys: [kp.publicJwk] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' }
        });
    };

    const timedOut = await verifyFirebaseIdToken(token, {
        projectId: PROJECT_ID,
        fetchFn,
        nowMs: NOW_MS,
        jwksTimeoutMs: 40
    });
    assert.equal(sawSignal, true);
    assert.equal(timedOut.ok, false);
    assert.equal(timedOut.error.status, 'UNAUTHENTICATED');

    // Subsequent call recovers cleanly (in-flight promise cleared).
    const recovered = await verifyFirebaseIdToken(token, {
        projectId: PROJECT_ID,
        fetchFn,
        nowMs: NOW_MS
    });
    assert.equal(recovered.ok, true);
    assert.equal(call, 2);
});

test('TOK-13. HTTP 500 and network failure fail closed & allow subsequent recovery', async () => {
    clearJwksCache();
    const kp = await keyPairPromise;
    const token = await signJwt({ alg: 'RS256', kid: kp.kid }, basePayload(), kp.privateKey);

    const fail500 = await verifyFirebaseIdToken(token, {
        projectId: PROJECT_ID,
        nowMs: NOW_MS,
        fetchFn: async () => new Response('Server error', { status: 500 })
    });
    assert.equal(fail500.ok, false);
    assert.equal(fail500.error.status, 'UNAUTHENTICATED');

    const failNet = await verifyFirebaseIdToken(token, {
        projectId: PROJECT_ID,
        nowMs: NOW_MS,
        fetchFn: async () => { throw new TypeError('Network failed'); }
    });
    assert.equal(failNet.ok, false);
    assert.equal(failNet.error.status, 'UNAUTHENTICATED');

    const mock = makeMockFetch([kp.publicJwk]);
    const ok = await verifyFirebaseIdToken(token, {
        projectId: PROJECT_ID,
        nowMs: NOW_MS,
        fetchFn: mock.fetchFn
    });
    assert.equal(ok.ok, true);
    assert.equal(mock.getCount(), 1);
});

test('TOK-14. Empty JWKS response rejected', async () => {
    clearJwksCache();
    const kp = await keyPairPromise;
    const token = await signJwt({ alg: 'RS256', kid: kp.kid }, basePayload(), kp.privateKey);

    for (const body of [{ keys: [] }, { keys: 'not-an-array' }, {}]) {
        const res = await verifyFirebaseIdToken(token, {
            projectId: PROJECT_ID,
            nowMs: NOW_MS,
            fetchFn: async () => new Response(JSON.stringify(body), { status: 200 })
        });
        assert.equal(res.ok, false);
        assert.equal(res.error.status, 'UNAUTHENTICATED');
    }
});

test('TOK-15. Invalid individual JWK entries skipped while valid sibling key still works; all invalid fails closed', async () => {
    clearJwksCache();
    const kp = await keyPairPromise;
    const token = await signJwt({ alg: 'RS256', kid: kp.kid }, basePayload(), kp.privateKey);

    const invalidEntries = [
        null,
        { kty: 'EC', kid: 'ec-key', crv: 'P-256', x: 'a', y: 'b' },
        { ...kp.publicJwk, kid: 'wrong-use', use: 'enc' },
        { ...kp.publicJwk, kid: 'wrong-alg', alg: 'RS512' },
        { ...kp.publicJwk, kid: ' bad-kid ' },
        { kty: 'RSA', kid: 'corrupt-rsa', n: '!!!', e: 'AQAB', use: 'sig', alg: 'RS256' }
    ];

    const mixedMock = makeMockFetch([...invalidEntries, kp.publicJwk]);
    const ok = await verifyFirebaseIdToken(token, {
        projectId: PROJECT_ID,
        nowMs: NOW_MS,
        fetchFn: mixedMock.fetchFn
    });
    assert.equal(ok.ok, true);
    assert.equal(ok.uid, 'firebase-test-uid-123');

    clearJwksCache();
    const onlyInvalidMock = makeMockFetch(invalidEntries);
    const fail = await verifyFirebaseIdToken(token, {
        projectId: PROJECT_ID,
        nowMs: NOW_MS,
        fetchFn: onlyInvalidMock.fetchFn
    });
    assert.equal(fail.ok, false);
    assert.equal(fail.error.status, 'UNAUTHENTICATED');
});

test('TOK-16. Unknown-kid refresh cooldown prevents DoS & key rotation succeeds after cooldown', async () => {
    clearJwksCache();
    const kp1 = await keyPairPromise;
    const kp2 = await rotatedKeyPairPromise;
    let activeKeys = [kp1.publicJwk];
    let fetchCount = 0;
    const fetchFn = async () => {
        fetchCount += 1;
        return new Response(JSON.stringify({ keys: activeKeys }), {
            status: 200,
            headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' }
        });
    };

    const t1 = await signJwt({ alg: 'RS256', kid: kp1.kid }, basePayload(), kp1.privateKey);
    const r1 = await verifyFirebaseIdToken(t1, { projectId: PROJECT_ID, fetchFn, nowMs: NOW_MS });
    assert.equal(r1.ok, true);
    assert.equal(fetchCount, 1);

    // Forged unknown kid within 60s cooldown must NOT trigger extra fetch.
    const unknown = await signJwt({ alg: 'RS256', kid: 'kid-forged' }, basePayload(), kp1.privateKey);
    const r2 = await verifyFirebaseIdToken(unknown, { projectId: PROJECT_ID, fetchFn, nowMs: NOW_MS + 10_000 });
    assert.equal(r2.ok, false);
    assert.match(r2.error.message, /unknown/i);
    assert.equal(fetchCount, 1);

    // Google rotates to include kp2 after 60s cooldown window; valid rotated token refreshes & passes.
    activeKeys = [kp1.publicJwk, kp2.publicJwk];
    const t2 = await signJwt({ alg: 'RS256', kid: kp2.kid }, basePayload(), kp2.privateKey);
    const r3 = await verifyFirebaseIdToken(t2, { projectId: PROJECT_ID, fetchFn, nowMs: NOW_MS + 61_000 });
    assert.equal(r3.ok, true);
    assert.equal(r3.uid, 'firebase-test-uid-123');
    assert.equal(fetchCount, 2);

    // Concurrent unknown-kid requests during rotation also coalesce into 1 fetch.
    clearJwksCache();
    fetchCount = 0;
    activeKeys = [kp1.publicJwk];
    assert.equal((await verifyFirebaseIdToken(t1, { projectId: PROJECT_ID, fetchFn, nowMs: NOW_MS })).ok, true);
    assert.equal(fetchCount, 1);
    activeKeys = [kp1.publicJwk, kp2.publicJwk];
    const burst = await Promise.all([
        verifyFirebaseIdToken(t2, { projectId: PROJECT_ID, fetchFn, nowMs: NOW_MS + 61_000 }),
        verifyFirebaseIdToken(t2, { projectId: PROJECT_ID, fetchFn, nowMs: NOW_MS + 61_000 }),
        verifyFirebaseIdToken(t2, { projectId: PROJECT_ID, fetchFn, nowMs: NOW_MS + 61_000 })
    ]);
    assert.equal(fetchCount, 2);
    for (const r of burst) assert.equal(r.ok, true);
});

test('TOK-17. Missing and invalid auth_time rejected', async () => {
    clearJwksCache();
    const kp = await keyPairPromise;
    const mock = makeMockFetch([kp.publicJwk]);

    const cases = [
        undefined,
        null,
        0,
        -100,
        NOW_SEC - 59.5,
        String(NOW_SEC - 60),
        NOW_SEC + 10,     // future
        NOW_SEC - 30      // after iat (NOW_SEC - 60)
    ];

    for (const auth_time of cases) {
        const payload = basePayload();
        if (auth_time === undefined) delete payload.auth_time;
        else payload.auth_time = auth_time;
        const token = await signJwt({ alg: 'RS256', kid: kp.kid }, payload, kp.privateKey);
        const res = await verifyFirebaseIdToken(token, { projectId: PROJECT_ID, fetchFn: mock.fetchFn, nowMs: NOW_MS });
        assert.equal(res.ok, false, `expected auth_time=${String(auth_time)} to fail`);
        assert.match(res.error.message, /auth_time/i);
    }
});

test('TOK-18. Invalid iat/exp values & exp === nowSec boundary rejected', async () => {
    clearJwksCache();
    const kp = await keyPairPromise;
    const mock = makeMockFetch([kp.publicJwk]);

    const badPayloads = [
        { iat: 0 },
        { iat: -10 },
        { iat: NOW_SEC - 60.5 },
        { iat: String(NOW_SEC - 60) },
        { exp: 0 },
        { exp: -10 },
        { exp: NOW_SEC + 100.5 },
        { exp: String(NOW_SEC + 100) },
        { exp: NOW_SEC },                        // exact boundary expired
        { iat: NOW_SEC - 60, exp: NOW_SEC - 60 } // exp === iat (also expired)
    ];

    for (const overrides of badPayloads) {
        const token = await signJwt({ alg: 'RS256', kid: kp.kid }, basePayload(overrides), kp.privateKey);
        const res = await verifyFirebaseIdToken(token, { projectId: PROJECT_ID, fetchFn: mock.fetchFn, nowMs: NOW_MS });
        assert.equal(res.ok, false, `expected ${JSON.stringify(overrides)} to fail`);
    }

    // Future-valid exp <= iat case specifically checks lifetime error
    const equalFuture = await signJwt(
        { alg: 'RS256', kid: kp.kid },
        basePayload({ iat: NOW_SEC, exp: NOW_SEC + 10, auth_time: NOW_SEC }),
        kp.privateKey
    );
    assert.equal((await verifyFirebaseIdToken(equalFuture, { projectId: PROJECT_ID, fetchFn: mock.fetchFn, nowMs: NOW_MS })).ok, true);

    const reversed = await signJwt(
        { alg: 'RS256', kid: kp.kid },
        basePayload({ iat: NOW_SEC + 20, exp: NOW_SEC + 10, auth_time: NOW_SEC }),
        kp.privateKey
    );
    const revRes = await verifyFirebaseIdToken(reversed, { projectId: PROJECT_ID, fetchFn: mock.fetchFn, nowMs: NOW_MS, clockSkewSec: 30 });
    assert.equal(revRes.ok, false);
    assert.match(revRes.error.message, /lifetime/i);
});

test('TOK-19. Excessive token lifetime rejected', async () => {
    clearJwksCache();
    const kp = await keyPairPromise;
    const mock = makeMockFetch([kp.publicJwk]);

    // Exactly 3600s passes
    const exact = await signJwt(
        { alg: 'RS256', kid: kp.kid },
        basePayload({ iat: NOW_SEC - 10, exp: NOW_SEC + 3590, auth_time: NOW_SEC - 10 }),
        kp.privateKey
    );
    assert.equal((await verifyFirebaseIdToken(exact, { projectId: PROJECT_ID, fetchFn: mock.fetchFn, nowMs: NOW_MS })).ok, true);

    // 3601s fails with clockSkewSec=0
    const tooLong = await signJwt(
        { alg: 'RS256', kid: kp.kid },
        basePayload({ iat: NOW_SEC - 10, exp: NOW_SEC + 3591, auth_time: NOW_SEC - 10 }),
        kp.privateKey
    );
    const res = await verifyFirebaseIdToken(tooLong, { projectId: PROJECT_ID, fetchFn: mock.fetchFn, nowMs: NOW_MS });
    assert.equal(res.ok, false);
    assert.match(res.error.message, /lifetime/i);

    // 3600 + 5s passes with RECOMMENDED_CLOCK_SKEW_SEC, 3600 + 6s fails
    const skewOk = await signJwt(
        { alg: 'RS256', kid: kp.kid },
        basePayload({ iat: NOW_SEC - 10, exp: NOW_SEC - 10 + 3600 + RECOMMENDED_CLOCK_SKEW_SEC, auth_time: NOW_SEC - 10 }),
        kp.privateKey
    );
    assert.equal((await verifyFirebaseIdToken(skewOk, {
        projectId: PROJECT_ID,
        fetchFn: mock.fetchFn,
        nowMs: NOW_MS,
        clockSkewSec: RECOMMENDED_CLOCK_SKEW_SEC
    })).ok, true);

    const skewFail = await signJwt(
        { alg: 'RS256', kid: kp.kid },
        basePayload({ iat: NOW_SEC - 10, exp: NOW_SEC - 10 + 3600 + RECOMMENDED_CLOCK_SKEW_SEC + 1, auth_time: NOW_SEC - 10 }),
        kp.privateKey
    );
    const skewRes = await verifyFirebaseIdToken(skewFail, {
        projectId: PROJECT_ID,
        fetchFn: mock.fetchFn,
        nowMs: NOW_MS,
        clockSkewSec: RECOMMENDED_CLOCK_SKEW_SEC
    });
    assert.equal(skewRes.ok, false);
    assert.match(skewRes.error.message, /lifetime/i);
});

test('TOK-20. Leading/trailing whitespace and oversized sub rejected', async () => {
    clearJwksCache();
    const kp = await keyPairPromise;
    const mock = makeMockFetch([kp.publicJwk]);

    for (const sub of [' uid', 'uid ', ' uid ', '\tuid', 'uid\n', 'a'.repeat(129)]) {
        const token = await signJwt({ alg: 'RS256', kid: kp.kid }, basePayload({ sub }), kp.privateKey);
        const res = await verifyFirebaseIdToken(token, { projectId: PROJECT_ID, fetchFn: mock.fetchFn, nowMs: NOW_MS });
        assert.equal(res.ok, false, `expected sub=${JSON.stringify(sub)} to fail`);
        assert.match(res.error.message, /subject/i);
    }
});

test('TOK-21. Missing, blank, padded, or non-string projectId fails closed', async () => {
    clearJwksCache();
    const kp = await keyPairPromise;
    const mock = makeMockFetch([kp.publicJwk]);
    const token = await signJwt({ alg: 'RS256', kid: kp.kid }, basePayload(), kp.privateKey);

    for (const projectId of [undefined, null, '', '   ', ` ${PROJECT_ID}`, `${PROJECT_ID} `, 12345]) {
        const opts = { fetchFn: mock.fetchFn, nowMs: NOW_MS };
        if (projectId !== undefined) opts.projectId = projectId;
        const res = await verifyFirebaseIdToken(token, opts);
        assert.equal(res.ok, false);
        assert.match(res.error.message, /project id/i);
    }
    assert.equal(mock.getCount(), 0);
});

test('TOK-22. Cache expiry and no-cache / no-store / max-age=0 directives respected', async () => {
    clearJwksCache();
    const kp = await keyPairPromise;
    const token = await signJwt({ alg: 'RS256', kid: kp.kid }, basePayload(), kp.privateKey);

    // max-age=60 expires after 60s
    const ttlMock = makeMockFetch([kp.publicJwk], 'public, max-age=60');
    assert.equal((await verifyFirebaseIdToken(token, { projectId: PROJECT_ID, fetchFn: ttlMock.fetchFn, nowMs: NOW_MS })).ok, true);
    assert.equal((await verifyFirebaseIdToken(token, { projectId: PROJECT_ID, fetchFn: ttlMock.fetchFn, nowMs: NOW_MS + 59_000 })).ok, true);
    assert.equal(ttlMock.getCount(), 1);
    assert.equal((await verifyFirebaseIdToken(token, { projectId: PROJECT_ID, fetchFn: ttlMock.fetchFn, nowMs: NOW_MS + 60_000 })).ok, true);
    assert.equal(ttlMock.getCount(), 2);

    // no-store, no-cache, and max-age=0 must not keep cached response for subsequent request
    for (const directive of ['no-store', 'no-cache, max-age=3600', 'public, max-age=0']) {
        clearJwksCache();
        const dirMock = makeMockFetch([kp.publicJwk], directive);
        assert.equal((await verifyFirebaseIdToken(token, { projectId: PROJECT_ID, fetchFn: dirMock.fetchFn, nowMs: NOW_MS })).ok, true);
        assert.equal((await verifyFirebaseIdToken(token, { projectId: PROJECT_ID, fetchFn: dirMock.fetchFn, nowMs: NOW_MS + 1_000 })).ok, true);
        assert.equal(dirMock.getCount(), 2, `expected directive "${directive}" to prevent caching`);
    }
});

test('TOK-23. Clock-skew boundaries for exp, iat, and auth_time', async () => {
    clearJwksCache();
    const kp = await keyPairPromise;
    const mock = makeMockFetch([kp.publicJwk]);
    const skew = RECOMMENDED_CLOCK_SKEW_SEC;

    // exp = nowSec - (skew - 1) passes; exp = nowSec - skew fails (strict `<=`)
    const expWithin = await signJwt(
        { alg: 'RS256', kid: kp.kid },
        basePayload({ exp: NOW_SEC - (skew - 1), iat: NOW_SEC - 100, auth_time: NOW_SEC - 100 }),
        kp.privateKey
    );
    assert.equal((await verifyFirebaseIdToken(expWithin, { projectId: PROJECT_ID, fetchFn: mock.fetchFn, nowMs: NOW_MS, clockSkewSec: skew })).ok, true);

    const expBoundary = await signJwt(
        { alg: 'RS256', kid: kp.kid },
        basePayload({ exp: NOW_SEC - skew, iat: NOW_SEC - 100, auth_time: NOW_SEC - 100 }),
        kp.privateKey
    );
    assert.equal((await verifyFirebaseIdToken(expBoundary, { projectId: PROJECT_ID, fetchFn: mock.fetchFn, nowMs: NOW_MS, clockSkewSec: skew })).ok, false);

    // iat = nowSec + skew passes; iat = nowSec + skew + 1 fails
    const iatWithin = await signJwt(
        { alg: 'RS256', kid: kp.kid },
        basePayload({ iat: NOW_SEC + skew, exp: NOW_SEC + 3000, auth_time: NOW_SEC }),
        kp.privateKey
    );
    assert.equal((await verifyFirebaseIdToken(iatWithin, { projectId: PROJECT_ID, fetchFn: mock.fetchFn, nowMs: NOW_MS, clockSkewSec: skew })).ok, true);

    const iatOutside = await signJwt(
        { alg: 'RS256', kid: kp.kid },
        basePayload({ iat: NOW_SEC + skew + 1, exp: NOW_SEC + 3000, auth_time: NOW_SEC }),
        kp.privateKey
    );
    assert.equal((await verifyFirebaseIdToken(iatOutside, { projectId: PROJECT_ID, fetchFn: mock.fetchFn, nowMs: NOW_MS, clockSkewSec: skew })).ok, false);

    // auth_time slightly after iat passes within skew, fails 1s outside
    const authWithin = await signJwt(
        { alg: 'RS256', kid: kp.kid },
        basePayload({ iat: NOW_SEC - 60, auth_time: NOW_SEC - 60 + skew }),
        kp.privateKey
    );
    assert.equal((await verifyFirebaseIdToken(authWithin, { projectId: PROJECT_ID, fetchFn: mock.fetchFn, nowMs: NOW_MS, clockSkewSec: skew })).ok, true);

    const authOutside = await signJwt(
        { alg: 'RS256', kid: kp.kid },
        basePayload({ iat: NOW_SEC - 60, auth_time: NOW_SEC - 60 + skew + 1 }),
        kp.privateKey
    );
    assert.equal((await verifyFirebaseIdToken(authOutside, { projectId: PROJECT_ID, fetchFn: mock.fetchFn, nowMs: NOW_MS, clockSkewSec: skew })).ok, false);
});

test('TOK-24. Tampered payload rejected even with original valid signature', async () => {
    clearJwksCache();
    const kp = await keyPairPromise;
    const mock = makeMockFetch([kp.publicJwk]);
    const valid = await signJwt({ alg: 'RS256', kid: kp.kid }, basePayload(), kp.privateKey);
    const [h, , sig] = valid.split('.');
    const tamperedPayload = toBase64Url(JSON.stringify(basePayload({ sub: 'admin-impersonated' })));
    const res = await verifyFirebaseIdToken(`${h}.${tamperedPayload}.${sig}`, {
        projectId: PROJECT_ID,
        fetchFn: mock.fetchFn,
        nowMs: NOW_MS
    });
    assert.equal(res.ok, false);
    assert.match(res.error.message, /signature/i);
});

test('TOK-25. Non-RS256 alg, missing kid, non-object payload, and oversized token rejected', async () => {
    clearJwksCache();
    const kp = await keyPairPromise;
    const mock = makeMockFetch([kp.publicJwk]);

    const hs256 = `${toBase64Url(JSON.stringify({ alg: 'HS256', kid: kp.kid }))}.${toBase64Url(JSON.stringify(basePayload()))}.abc`;
    assert.equal((await verifyFirebaseIdToken(hs256, { projectId: PROJECT_ID, fetchFn: mock.fetchFn, nowMs: NOW_MS })).ok, false);

    const noKid = await signJwt({ alg: 'RS256' }, basePayload(), kp.privateKey);
    assert.equal((await verifyFirebaseIdToken(noKid, { projectId: PROJECT_ID, fetchFn: mock.fetchFn, nowMs: NOW_MS })).ok, false);

    const arrayPayload = `${toBase64Url(JSON.stringify({ alg: 'RS256', kid: kp.kid }))}.${toBase64Url('[]')}.abc`;
    assert.equal((await verifyFirebaseIdToken(arrayPayload, { projectId: PROJECT_ID, fetchFn: mock.fetchFn, nowMs: NOW_MS })).ok, false);

    const oversized = `a.${'b'.repeat(9000)}.c`;
    assert.equal((await verifyFirebaseIdToken(oversized, { projectId: PROJECT_ID, fetchFn: mock.fetchFn, nowMs: NOW_MS })).ok, false);
    assert.equal(mock.getCount(), 0);
});

test('TOK-26. clearJwksCache during in-flight fetch prevents stale cache pollution', async () => {
    clearJwksCache();
    const kp = await keyPairPromise;
    const kp2 = await rotatedKeyPairPromise;
    const t1 = await signJwt({ alg: 'RS256', kid: kp.kid }, basePayload(), kp.privateKey);
    const t2 = await signJwt({ alg: 'RS256', kid: kp2.kid }, basePayload(), kp2.privateKey);

    let call = 0;
    let releaseFirst;
    const firstGate = new Promise((resolve) => { releaseFirst = resolve; });
    const fetchFn = async () => {
        call += 1;
        if (call === 1) {
            await firstGate;
            return new Response(JSON.stringify({ keys: [kp.publicJwk] }), {
                status: 200,
                headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' }
            });
        }
        return new Response(JSON.stringify({ keys: [kp2.publicJwk] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' }
        });
    };

    const firstReq = verifyFirebaseIdToken(t1, { projectId: PROJECT_ID, fetchFn, nowMs: NOW_MS });
    await new Promise((r) => setTimeout(r, 10));
    clearJwksCache();

    // New request after clearJwksCache fetches fresh [kp2] and caches it.
    const secondReq = await verifyFirebaseIdToken(t2, { projectId: PROJECT_ID, fetchFn, nowMs: NOW_MS + 1000 });
    assert.equal(secondReq.ok, true);
    assert.equal(call, 2);

    // Completing the stale first fetch must NOT overwrite the newer cache with [kp1].
    releaseFirst();
    const firstRes = await firstReq;
    assert.equal(firstRes.ok, true);

    const cachedT2 = await verifyFirebaseIdToken(t2, { projectId: PROJECT_ID, fetchFn, nowMs: NOW_MS + 2000 });
    assert.equal(cachedT2.ok, true);
    assert.equal(call, 2);
});

test('TOK-27. HTTP 404 and malformed JSON JWKS responses fail closed & recover cleanly', async () => {
    clearJwksCache();
    const kp = await keyPairPromise;
    const token = await signJwt({ alg: 'RS256', kid: kp.kid }, basePayload(), kp.privateKey);

    const fail404 = await verifyFirebaseIdToken(token, {
        projectId: PROJECT_ID,
        nowMs: NOW_MS,
        fetchFn: async () => new Response('Not found: secret-backend-path', { status: 404 })
    });
    assert.equal(fail404.ok, false);
    assert.equal(fail404.error.status, 'UNAUTHENTICATED');
    assert.doesNotMatch(fail404.error.message, /secret-backend-path|404/i);

    const failBadJson = await verifyFirebaseIdToken(token, {
        projectId: PROJECT_ID,
        nowMs: NOW_MS,
        fetchFn: async () => new Response('{not valid json!!!', {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
        })
    });
    assert.equal(failBadJson.ok, false);
    assert.equal(failBadJson.error.status, 'UNAUTHENTICATED');
    assert.doesNotMatch(failBadJson.error.message, /not valid json|SyntaxError/i);

    // Confirm recovery after failed requests
    const mock = makeMockFetch([kp.publicJwk]);
    const recovered = await verifyFirebaseIdToken(token, {
        projectId: PROJECT_ID,
        nowMs: NOW_MS,
        fetchFn: mock.fetchFn
    });
    assert.equal(recovered.ok, true);
    assert.equal(mock.getCount(), 1);
});

test('TOK-28. Verifier never logs raw tokens or secrets on success or failure paths', async () => {
    clearJwksCache();
    const kp = await keyPairPromise;
    const wrongKp = await wrongKeyPairPromise;
    const valid = await signJwt({ alg: 'RS256', kid: kp.kid }, basePayload(), kp.privateKey);
    const badSig = await signJwt({ alg: 'RS256', kid: kp.kid }, basePayload(), wrongKp.privateKey);
    const mock = makeMockFetch([kp.publicJwk]);

    const logged = [];
    const origLog = console.log;
    const origWarn = console.warn;
    const origError = console.error;
    console.log = (...a) => logged.push(a.join(' '));
    console.warn = (...a) => logged.push(a.join(' '));
    console.error = (...a) => logged.push(a.join(' '));

    try {
        await verifyFirebaseIdToken(valid, { projectId: PROJECT_ID, fetchFn: mock.fetchFn, nowMs: NOW_MS });
        const rBad = await verifyFirebaseIdToken(badSig, { projectId: PROJECT_ID, fetchFn: mock.fetchFn, nowMs: NOW_MS });
        assert.equal(rBad.ok, false);
        assert.ok(!rBad.error.message.includes(badSig));
        const rMal = await verifyFirebaseIdToken('malformed.token.secretValue', { projectId: PROJECT_ID, fetchFn: mock.fetchFn, nowMs: NOW_MS });
        assert.equal(rMal.ok, false);
        assert.ok(!rMal.error.message.includes('secretValue'));
        clearJwksCache();
        const rErr = await verifyFirebaseIdToken(valid, {
            projectId: PROJECT_ID,
            nowMs: NOW_MS,
            fetchFn: async () => new Response('sensitive-upstream-body', { status: 500 })
        });
        assert.equal(rErr.ok, false);
        assert.ok(!rErr.error.message.includes('sensitive-upstream-body'));
    } finally {
        console.log = origLog;
        console.warn = origWarn;
        console.error = origError;
    }

    assert.equal(logged.length, 0, 'verifier must emit zero console logs');
});
