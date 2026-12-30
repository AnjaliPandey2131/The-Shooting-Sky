/* -------------------------------------------------------------
   SHOOTING SKY — Phase 2E Step 2: Social Security Integration Tests
   Tests sendFriendRequest, acceptFriendRequest, declineFriendRequest,
   cancelFriendRequest, removeFriend + Friend ID generation integrity
   strictly against local `demo-shooting-sky` emulators.
   ------------------------------------------------------------- */

import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { generateFriendCode, normalizeFriendCode } from '../../js/social.js';
import { isValidFriendCode, getPairId } from '../lib/socialGuard.js';
import { getTodayKey } from '../config/gameRules.js';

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

async function createPlayer(tag, userOverrides = {}) {
    const email = `${tag}-${randomUUID().slice(0, 8)}@emulator.local`;
    const res = await fetch(`${AUTH_BASE}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-api-key`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'TestPassword123!', returnSecureToken: true }),
        signal: AbortSignal.timeout(CALL_TIMEOUT_MS)
    });
    const body = await res.json();
    assert.equal(res.status, 200, `Auth signup failed: ${JSON.stringify(body)}`);
    const uid = body.localId;
    const idToken = body.idToken;
    const friendId = generateFriendCode(uid, `Pilot_${tag}`);
    await seedDoc(`users/${uid}`, {
        uid,
        displayName: `Pilot_${tag}`,
        friendId,
        banned: false,
        ...userOverrides
    });
    await seedDoc(`publicProfiles/${uid}`, {
        uid,
        displayName: `Pilot_${tag}`,
        photoURL: '',
        friendId,
        currentLevel: 1
    });
    return { uid, idToken, friendId };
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

/* ── 1–5. Auth, self-request, nonexistent & banned users ── */

test('SOC-1. Unauthenticated calls rejected (401 UNAUTHENTICATED) for all 5 social callables', async () => {
    for (const [fn, payload] of [
        ['sendFriendRequest', { receiverUid: 'abc' }],
        ['acceptFriendRequest', { requestId: 'a_b' }],
        ['declineFriendRequest', { requestId: 'a_b' }],
        ['cancelFriendRequest', { requestId: 'a_b' }],
        ['removeFriend', { partnerUid: 'abc' }]
    ]) {
        const res = await callFn(fn, payload, null);
        assert.equal(res.status, 401, `${fn} expected 401, got ${res.status}`);
        assert.equal(res.error?.status, 'UNAUTHENTICATED');
    }
});

test('SOC-2. Rejects self-request, nonexistent receiver, banned receiver, and banned sender', async () => {
    const a = await createPlayer('soc2A');
    const bannedRecv = await createPlayer('soc2BanRecv', { banned: true });
    const bannedSender = await createPlayer('soc2BanSend', { banned: true });

    // Self-request
    assert.equal((await callFn('sendFriendRequest', { receiverUid: a.uid }, a.idToken)).status, 400);
    // Nonexistent receiver
    assert.equal((await callFn('sendFriendRequest', { receiverUid: 'does-not-exist-uid' }, a.idToken)).status, 404);
    // Banned receiver (no private status leaked)
    const br = await callFn('sendFriendRequest', { receiverUid: bannedRecv.uid }, a.idToken);
    assert.equal(br.error?.status, 'FAILED_PRECONDITION');
    assert.equal(/ban/i.test(br.error?.message || ''), false);
    // Banned sender
    const bs = await callFn('sendFriendRequest', { receiverUid: a.uid }, bannedSender.idToken);
    assert.equal(bs.status, 403);
    assert.equal(bs.error?.status, 'PERMISSION_DENIED');
});

/* ── 6–12. Request integrity, cooldown, daily cap, forged senderUid ── */

test('SOC-3. Duplicate, reverse pending, existing friend, 24h declined cooldown & daily cap enforced', async () => {
    const a = await createPlayer('soc3A');
    const b = await createPlayer('soc3B');
    const c = await createPlayer('soc3C');

    // A -> B succeeds (forged senderUid in payload ignored; uses auth uid)
    const sent = await callFn('sendFriendRequest', { receiverUid: b.uid, senderUid: c.uid }, a.idToken);
    assert.equal(sent.status, 200);
    const reqId = `${a.uid}_${b.uid}`;
    assert.equal(sent.result.requestId, reqId);
    const reqDoc = await getDoc(`friendRequests/${reqId}`);
    assert.equal(reqDoc.senderUid, a.uid);

    // Duplicate pending rejected
    assert.equal((await callFn('sendFriendRequest', { receiverUid: b.uid }, a.idToken)).error?.status, 'ALREADY_EXISTS');

    // Reverse pending B -> A rejected
    assert.equal((await callFn('sendFriendRequest', { receiverUid: a.uid }, b.idToken)).error?.status, 'ALREADY_EXISTS');

    // B declines; A re-sending within 24h rejected
    assert.equal((await callFn('declineFriendRequest', { requestId: reqId }, b.idToken)).status, 200);
    assert.equal((await callFn('sendFriendRequest', { receiverUid: b.uid }, a.idToken)).error?.status, 'FAILED_PRECONDITION');

    // Daily cap of 20 enforced
    const today = getTodayKey();
    await seedDoc(`rateLimits/${c.uid}_friendReq_${today}`, {
        uid: c.uid,
        operation: 'friendReqDaily',
        day: today,
        count: 20
    });
    const cap = await callFn('sendFriendRequest', { receiverUid: b.uid }, c.idToken);
    assert.equal(cap.status, 429);
    assert.equal(cap.error?.status, 'RESOURCE_EXHAUSTED');
});

/* ── 13–22. Operation permissions, canonical status, concurrency & isolation ── */

test('SOC-4. Permissions, 3x concurrent accept/remove, canonical status accepted & unrelated intact', async () => {
    const a = await createPlayer('soc4A');
    const b = await createPlayer('soc4B');
    const c = await createPlayer('soc4C');
    const reqId = `${a.uid}_${b.uid}`;
    const frId = getPairId(a.uid, b.uid);
    const unrelatedId = getPairId(b.uid, c.uid);

    // Seed unrelated friendship B-C
    await seedDoc(`friendships/${unrelatedId}`, {
        friendshipId: unrelatedId,
        users: [b.uid, c.uid].sort(),
        status: 'accepted'
    });

    assert.equal((await callFn('sendFriendRequest', { receiverUid: b.uid }, a.idToken)).status, 200);

    // Sender & third party cannot accept or decline; receiver & third party cannot cancel
    assert.equal((await callFn('acceptFriendRequest', { requestId: reqId }, a.idToken)).status, 403);
    assert.equal((await callFn('acceptFriendRequest', { requestId: reqId }, c.idToken)).status, 403);
    assert.equal((await callFn('declineFriendRequest', { requestId: reqId }, a.idToken)).status, 403);
    assert.equal((await callFn('cancelFriendRequest', { requestId: reqId }, b.idToken)).status, 403);
    assert.equal((await callFn('cancelFriendRequest', { requestId: reqId }, c.idToken)).status, 403);

    // 3x concurrent accept by B -> exactly 1 succeeds, others get FAILED_PRECONDITION
    const [acc1, acc2, acc3] = await Promise.all([
        callFn('acceptFriendRequest', { requestId: reqId }, b.idToken),
        callFn('acceptFriendRequest', { requestId: reqId }, b.idToken),
        callFn('acceptFriendRequest', { requestId: reqId }, b.idToken)
    ]);
    assert.equal([acc1, acc2, acc3].filter((r) => r.status === 200).length, 1);
    assert.equal([acc1, acc2, acc3].filter((r) => r.error?.status === 'FAILED_PRECONDITION').length, 2);

    // Verify canonical status === 'accepted' & deterministic ID
    const frDoc = await getDoc(`friendships/${frId}`);
    assert.ok(frDoc);
    assert.equal(frDoc.status, 'accepted');
    assert.equal(frDoc.friendshipId, frId);

    // Cannot request existing friend again
    assert.equal((await callFn('sendFriendRequest', { receiverUid: b.uid }, a.idToken)).error?.status, 'ALREADY_EXISTS');

    // Non-participant C cannot remove A-B
    // Note: removeFriend derives pairId from actorUid + partnerUid, so C->A targets C_A (404), leaving A_B intact
    assert.equal((await callFn('removeFriend', { partnerUid: a.uid }, c.idToken)).status, 404);
    assert.ok(await getDoc(`friendships/${frId}`));

    // 3x concurrent removal by A -> exactly 1 succeeds, others get NOT_FOUND
    const [rem1, rem2, rem3] = await Promise.all([
        callFn('removeFriend', { partnerUid: b.uid }, a.idToken),
        callFn('removeFriend', { partnerUid: b.uid }, a.idToken),
        callFn('removeFriend', { partnerUid: b.uid }, a.idToken)
    ]);
    assert.equal([rem1, rem2, rem3].filter((r) => r.status === 200).length, 1);
    assert.equal([rem1, rem2, rem3].filter((r) => r.status === 404).length, 2);
    assert.equal(await getDoc(`friendships/${frId}`), null);

    // Unrelated friendship B-C untouched!
    assert.ok(await getDoc(`friendships/${unrelatedId}`));
});

test('SOC-5. Sender can cancel pending request', async () => {
    const a = await createPlayer('soc5A');
    const b = await createPlayer('soc5B');
    const sent = await callFn('sendFriendRequest', { receiverUid: b.uid }, a.idToken);
    assert.equal(sent.status, 200);
    const cancel = await callFn('cancelFriendRequest', { requestId: sent.result.requestId }, a.idToken);
    assert.equal(cancel.status, 200);
    assert.equal(await getDoc(`friendRequests/${sent.result.requestId}`), null);
});

/* ── 23–25. Rate limits for all 5 social callables ── */

test('SOC-6. Rate limits enforced for all 5 social callables (send: 10, others: 20)', async () => {
    const cases = [
        ['sendFriendRequest', (i) => ({ receiverUid: `missing-${i}` }), 10, 404],
        ['acceptFriendRequest', (i) => ({ requestId: `missing-${i}` }), 20, 404],
        ['declineFriendRequest', (i) => ({ requestId: `missing-${i}` }), 20, 404],
        ['cancelFriendRequest', (i) => ({ requestId: `missing-${i}` }), 20, 404],
        ['removeFriend', (i) => ({ partnerUid: `missing-${i}` }), 20, 404]
    ];
    for (const [fn, buildPayload, max, expectedStatus] of cases) {
        const p = await createPlayer(`rl_${fn}`);
        for (let i = 1; i <= max; i++) {
            const res = await callFn(fn, buildPayload(i), p.idToken);
            assert.equal(res.status, expectedStatus, `${fn} req ${i}/${max} expected ${expectedStatus}, got ${res.status}`);
        }
        const blocked = await callFn(fn, buildPayload(999), p.idToken);
        assert.equal(blocked.status, 429, `${fn} req ${max + 1} expected 429, got ${blocked.status}`);
        assert.equal(blocked.error?.status, 'RESOURCE_EXHAUSTED');
    }
});

/* ── 31–35. Friend ID format, collision resistance & legacy compatibility ── */

test('SOC-7. Friend IDs match SS- format, resist collisions, and stay backward-compatible', () => {
    // New generated IDs use 4-char base36 suffix
    const codes = new Set();
    for (let i = 0; i < 50; i++) {
        const code = generateFriendCode(`uid-test-player-${i}`, 'Rahul');
        assert.equal(isValidFriendCode(code), true, `Invalid code generated: ${code}`);
        assert.equal(code.startsWith('SS-'), true);
        codes.add(code);
    }
    assert.equal(codes.size, 50, 'Expected 50 unique Friend IDs for 50 distinct UIDs with same name');

    // Legacy 2-digit IDs remain valid & normalizable
    assert.equal(isValidFriendCode(normalizeFriendCode('ss-anjali82')), true);
    assert.equal(isValidFriendCode(normalizeFriendCode('ANJALI82')), true);
});

test('SOC-8. assignFriendId preserves valid legacy IDs, guarantees atomic uniqueness & rate limits', async () => {
    // 1. Unauthenticated rejected
    assert.equal((await callFn('assignFriendId', {}, null)).status, 401);

    // 2. Existing legacy Friend ID preserved and reserved in friendCodes
    const leg = await createPlayer('soc8Leg');
    await seedDoc(`users/${leg.uid}`, { uid: leg.uid, displayName: 'LegacyOne', friendId: 'SS-ANJA82', banned: false });
    await seedDoc(`publicProfiles/${leg.uid}`, { uid: leg.uid, displayName: 'LegacyOne', photoURL: '', friendId: 'SS-ANJA82', currentLevel: 1 });
    const legRes = await callFn('assignFriendId', {}, leg.idToken);
    assert.equal(legRes.status, 200);
    assert.equal(legRes.result.friendId, 'SS-ANJA82');
    assert.equal(legRes.result.preserved, true);
    assert.equal((await getDoc('friendCodes/SS-ANJA82')).uid, leg.uid);

    // 3. New player with no friendId gets unique ID (3x concurrent returns exact same code!)
    const fresh = await createPlayer('soc8Fresh');
    await seedDoc(`users/${fresh.uid}`, { uid: fresh.uid, displayName: 'Nova', friendId: '', banned: false });
    await seedDoc(`publicProfiles/${fresh.uid}`, { uid: fresh.uid, displayName: 'Nova', photoURL: '', friendId: '', currentLevel: 1 });
    const [c1, c2, c3] = await Promise.all([
        callFn('assignFriendId', {}, fresh.idToken),
        callFn('assignFriendId', {}, fresh.idToken),
        callFn('assignFriendId', {}, fresh.idToken)
    ]);
    for (const r of [c1, c2, c3]) assert.equal(r.status, 200);
    const assigned = c1.result.friendId;
    assert.equal(isValidFriendCode(assigned), true);
    assert.equal(c2.result.friendId, assigned);
    assert.equal(c3.result.friendId, assigned);
    assert.equal((await getDoc(`friendCodes/${assigned}`)).uid, fresh.uid);

    // 4. Colliding legacy user cannot steal leg's reserved SS-ANJA82 -> gets fresh unique code
    const thief = await createPlayer('soc8Thief');
    await seedDoc(`users/${thief.uid}`, { uid: thief.uid, displayName: 'CopyCat', friendId: 'SS-ANJA82', banned: false });
    const thiefRes = await callFn('assignFriendId', {}, thief.idToken);
    assert.equal(thiefRes.status, 200);
    assert.notEqual(thiefRes.result.friendId, 'SS-ANJA82');
    assert.equal((await getDoc('friendCodes/SS-ANJA82')).uid, leg.uid);
    assert.equal((await getDoc(`friendCodes/${thiefRes.result.friendId}`)).uid, thief.uid);

    // 5. Rate limit: 10 req/min -> 11th returns 429
    const rl = await createPlayer('soc8RL');
    for (let i = 1; i <= 10; i++) {
        assert.equal((await callFn('assignFriendId', {}, rl.idToken)).status, 200);
    }
    assert.equal((await callFn('assignFriendId', {}, rl.idToken)).status, 429);
});

test('SOC-9. lookupFriendByCode enforces auth, privacy minimization, legacy fallback & 10/min rate limit', async () => {
    const caller = await createPlayer('soc9Caller');
    const target = await createPlayer('soc9Target');
    const banned = await createPlayer('soc9Banned', { banned: true });

    // Seed private email/admin/role fields on target users doc to prove they are NEVER leaked
    await seedDoc(`users/${target.uid}`, {
        uid: target.uid,
        displayName: 'Pilot_soc9Target',
        friendId: target.friendId,
        email: 'private@example.com',
        admin: false,
        role: 'player',
        banned: false
    });

    // Unauthenticated rejected
    assert.equal((await callFn('lookupFriendByCode', { friendId: target.friendId }, null)).status, 401);
    // Invalid format rejected
    assert.equal((await callFn('lookupFriendByCode', { friendId: 'BAD' }, caller.idToken)).status, 400);

    // Valid lookup returns ONLY minimal public fields
    const ok = await callFn('lookupFriendByCode', { friendId: target.friendId.toLowerCase() }, caller.idToken);
    assert.equal(ok.status, 200);
    assert.deepEqual(Object.keys(ok.result).sort(), ['bestClassicScore', 'currentLevel', 'displayName', 'friendId', 'photoURL', 'uid']);
    assert.equal(ok.result.uid, target.uid);
    assert.equal('email' in ok.result, false);
    assert.equal('banned' in ok.result, false);
    assert.equal('admin' in ok.result, false);

    // Missing & banned return identical generic 404 (no enumeration)
    const missing = await callFn('lookupFriendByCode', { friendId: 'SS-NOPE9999' }, caller.idToken);
    const banRes = await callFn('lookupFriendByCode', { friendId: banned.friendId }, caller.idToken);
    assert.equal(missing.status, 404);
    assert.equal(banRes.status, 404);
    assert.equal(missing.error?.message, banRes.error?.message);

    // Legacy friendProfiles fallback works
    await seedDoc('friendProfiles/legacy-uid-99', {
        uid: 'legacy-uid-99',
        displayName: 'OldSchool',
        friendCode: 'SS-OLD99',
        level: 4,
        bestScore: 5500
    });
    const leg = await callFn('lookupFriendByCode', { friendId: 'ss-old99' }, caller.idToken);
    assert.equal(leg.status, 200);
    assert.equal(leg.result.uid, 'legacy-uid-99');
    assert.equal(leg.result.bestClassicScore, 5500);

    // Rate limit: 10 req/min (4 valid-format lookups above reached enforceRateLimit; 7 more hits 429 on 11th)
    let rlHit = null;
    for (let i = 0; i < 7; i++) {
        rlHit = await callFn('lookupFriendByCode', { friendId: 'SS-NOPE9999' }, caller.idToken);
    }
    assert.equal(rlHit.status, 429);
    assert.equal(rlHit.error?.status, 'RESOURCE_EXHAUSTED');
});
