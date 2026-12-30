/* -------------------------------------------------------------
   SHOOTING SKY — Phase 2D Step 3: Trusted Firestore Rules Tests
   Tests the REAL Firestore Rules Engine directly against
   `firestore.rules.trusted-backend` using real Auth Emulator
   ID tokens (ZERO external packages, strictly demo-shooting-sky).
   ------------------------------------------------------------- */

import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const PROJECT_ID = 'demo-shooting-sky';
const AUTH_BASE = 'http://127.0.0.1:9099';
const FS_BASE = `http://127.0.0.1:8080/v1/projects/${PROJECT_ID}/databases/(default)/documents`;
const TIMEOUT_MS = 20000;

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

function toFields(obj) {
    const fields = {};
    for (const [k, val] of Object.entries(obj)) {
        if (val !== undefined) fields[k] = toFirestoreValue(val);
    }
    return fields;
}

async function createAuthedUser(tag) {
    const email = `${tag}-${randomUUID().slice(0, 8)}@emulator.local`;
    const res = await fetch(`${AUTH_BASE}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-api-key`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'TestPassword123!', returnSecureToken: true }),
        signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    const body = await res.json();
    assert.equal(res.status, 200, `Auth signup failed: ${JSON.stringify(body)}`);
    return { uid: body.localId, idToken: body.idToken };
}

async function seedOwner(docPath, data) {
    const res = await fetch(`${FS_BASE}/${docPath}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
        body: JSON.stringify({ fields: toFields(data) }),
        signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    const text = await res.text();
    assert.equal(res.status, 200, `seedOwner(${docPath}) failed (${res.status}): ${text}`);
}

async function patchAsUser(docPath, patchObj, idToken) {
    const maskParams = Object.keys(patchObj)
        .map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`)
        .join('&');
    const res = await fetch(`${FS_BASE}/${docPath}?${maskParams}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ fields: toFields(patchObj) }),
        signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    const text = await res.text();
    return { status: res.status, text };
}

async function getAsUser(docPath, idToken) {
    const res = await fetch(`${FS_BASE}/${docPath}`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${idToken}` },
        signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    return { status: res.status, text: await res.text() };
}

test('RULES-1. Trusted backend rules enforce ability, skin, world ownership & lock progression fields', async () => {
    const u = await createAuthedUser('rules1');
    const other = await createAuthedUser('rulesOther');

    await seedOwner(`users/${u.uid}`, {
        uid: u.uid,
        displayName: 'RuleTester',
        photoURL: '',
        bestScore: 0,
        totalCoins: 50,
        totalGems: 2,
        xp: 100,
        totalGames: 1,
        highestStage: 1,
        totalSurvivalTime: 30,
        selectedSkin: 'cyan',
        unlockedSkins: ['cyan', 'gold'],
        selectedAbility: 'dash',
        unlockedAbilities: ['dash', 'aegis'],
        selectedWorld: 'earth',
        unlockedWorlds: ['earth', 'moon']
    });

    // 1. Owned ability ALLOWED
    const okAbil = await patchAsUser(`users/${u.uid}`, { selectedAbility: 'aegis' }, u.idToken);
    assert.equal(okAbil.status, 200, `Owned ability should be allowed: ${okAbil.text}`);

    // 2. Unowned ability DENIED
    const badAbil = await patchAsUser(`users/${u.uid}`, { selectedAbility: 'magnet_aura' }, u.idToken);
    assert.equal(badAbil.status, 403, `Unowned ability should be denied: ${badAbil.text}`);

    // 3. Owned skin ALLOWED
    const okSkin = await patchAsUser(`users/${u.uid}`, { selectedSkin: 'gold' }, u.idToken);
    assert.equal(okSkin.status, 200, `Owned skin should be allowed: ${okSkin.text}`);

    // 4. Unowned skin DENIED
    const badSkin = await patchAsUser(`users/${u.uid}`, { selectedSkin: 'violet' }, u.idToken);
    assert.equal(badSkin.status, 403, `Unowned skin should be denied: ${badSkin.text}`);

    // 5. Unlocked world ALLOWED
    const okWorld = await patchAsUser(`users/${u.uid}`, { selectedWorld: 'moon' }, u.idToken);
    assert.equal(okWorld.status, 200, `Unlocked world should be allowed: ${okWorld.text}`);

    // 6. Locked world DENIED
    const badWorld = await patchAsUser(`users/${u.uid}`, { selectedWorld: 'cyber' }, u.idToken);
    assert.equal(badWorld.status, 403, `Locked world should be denied: ${badWorld.text}`);

    // 7. Direct totalCoins modification DENIED
    const badCoins = await patchAsUser(`users/${u.uid}`, { totalCoins: 99999 }, u.idToken);
    assert.equal(badCoins.status, 403, `Direct totalCoins write should be denied: ${badCoins.text}`);

    // 8. Direct totalGems modification DENIED
    const badGems = await patchAsUser(`users/${u.uid}`, { totalGems: 999 }, u.idToken);
    assert.equal(badGems.status, 403, `Direct totalGems write should be denied: ${badGems.text}`);

    // 9. Direct xp modification DENIED
    const badXp = await patchAsUser(`users/${u.uid}`, { xp: 999999 }, u.idToken);
    assert.equal(badXp.status, 403, `Direct xp write should be denied: ${badXp.text}`);

    // 10. Direct admin / role modification DENIED
    const badAdmin = await patchAsUser(`users/${u.uid}`, { admin: true }, u.idToken);
    assert.equal(badAdmin.status, 403, `Direct admin write should be denied: ${badAdmin.text}`);
    const badRole = await patchAsUser(`users/${u.uid}`, { role: 'admin' }, u.idToken);
    assert.equal(badRole.status, 403, `Direct role write should be denied: ${badRole.text}`);

    // Legitimate profile update (displayName) ALLOWED
    const okName = await patchAsUser(`users/${u.uid}`, { displayName: 'CleanPilot' }, u.idToken);
    assert.equal(okName.status, 200, `Valid displayName update should be allowed: ${okName.text}`);

    // Owner read ALLOWED; other player read & write DENIED
    assert.equal((await getAsUser(`users/${u.uid}`, u.idToken)).status, 200);
    assert.equal((await getAsUser(`users/${u.uid}`, other.idToken)).status, 403);
    assert.equal((await patchAsUser(`users/${u.uid}`, { displayName: 'Hijacked' }, other.idToken)).status, 403);

    // Server-only collections DENIED to normal clients
    assert.equal((await getAsUser('gameSessions/any-session', u.idToken)).status, 403);
    assert.equal((await getAsUser(`rateLimits/${u.uid}_submitGameRun`, u.idToken)).status, 403);
});

test('RULES-2. Social collections block direct client writes and restrict reads to participants', async () => {
    const a = await createAuthedUser('socA');
    const b = await createAuthedUser('socB');
    const c = await createAuthedUser('socC');

    const reqId = `${a.uid}_${b.uid}`;
    const frId = [a.uid, b.uid].sort().join('_');

    await seedOwner(`friendRequests/${reqId}`, {
        requestId: reqId,
        senderUid: a.uid,
        receiverUid: b.uid,
        status: 'pending'
    });
    await seedOwner(`friendships/${frId}`, {
        friendshipId: frId,
        users: [a.uid, b.uid],
        userA: [a.uid, b.uid].sort()[0],
        userB: [a.uid, b.uid].sort()[1],
        status: 'accepted'
    });

    // Helper for POST/DELETE
    const delAsUser = async (docPath, idToken) => {
        const res = await fetch(`${FS_BASE}/${docPath}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${idToken}` },
            signal: AbortSignal.timeout(TIMEOUT_MS)
        });
        return { status: res.status };
    };

    // 26. Direct client create of friendRequests DENIED
    const createReq = await patchAsUser(`friendRequests/${c.uid}_${b.uid}`, {
        requestId: `${c.uid}_${b.uid}`,
        senderUid: c.uid,
        receiverUid: b.uid,
        status: 'pending'
    }, c.idToken);
    assert.equal(createReq.status, 403);

    // 27. Direct client update & delete of friendRequests DENIED
    assert.equal((await patchAsUser(`friendRequests/${reqId}`, { status: 'accepted' }, b.idToken)).status, 403);
    assert.equal((await delAsUser(`friendRequests/${reqId}`, a.idToken)).status, 403);

    // 28. Direct client create, update & delete of friendships DENIED
    const newFrId = [b.uid, c.uid].sort().join('_');
    assert.equal((await patchAsUser(`friendships/${newFrId}`, {
        friendshipId: newFrId,
        users: [b.uid, c.uid],
        status: 'accepted'
    }, b.idToken)).status, 403);
    assert.equal((await patchAsUser(`friendships/${frId}`, { status: 'blocked' }, a.idToken)).status, 403);
    assert.equal((await delAsUser(`friendships/${frId}`, a.idToken)).status, 403);

    // 29. Participant reads ALLOWED
    assert.equal((await getAsUser(`friendRequests/${reqId}`, a.idToken)).status, 200);
    assert.equal((await getAsUser(`friendRequests/${reqId}`, b.idToken)).status, 200);
    assert.equal((await getAsUser(`friendships/${frId}`, a.idToken)).status, 200);
    assert.equal((await getAsUser(`friendships/${frId}`, b.idToken)).status, 200);

    // 30. Unauthorized third-party reads DENIED
    assert.equal((await getAsUser(`friendRequests/${reqId}`, c.idToken)).status, 403);
    assert.equal((await getAsUser(`friendships/${frId}`, c.idToken)).status, 403);

    // Server-only friendCodes uniqueness index DENIED for both read & write
    await seedOwner('friendCodes/SS-TEST99', { uid: a.uid, friendId: 'SS-TEST99' });
    assert.equal((await getAsUser('friendCodes/SS-TEST99', a.idToken)).status, 403);
    assert.equal((await patchAsUser('friendCodes/SS-HACK99', { uid: c.uid, friendId: 'SS-HACK99' }, c.idToken)).status, 403);
});

async function setAdminClaimEmulator(uid) {
    const res = await fetch(`${AUTH_BASE}/identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts:update`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
        body: JSON.stringify({ localId: uid, customAttributes: JSON.stringify({ admin: true, role: 'admin' }) }),
        signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    assert.equal(res.status, 200, `setAdminClaimEmulator failed: ${await res.text()}`);
}

async function refreshTokenEmulator(email, password = 'TestPassword123!') {
    const res = await fetch(`${AUTH_BASE}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, returnSecureToken: true }),
        signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    const body = await res.json();
    assert.equal(res.status, 200, `signInWithPassword failed: ${JSON.stringify(body)}`);
    return body.idToken;
}

test('RULES-3. Admin logs, community, contributions & leaderboards strictly protected under trusted rules', async () => {
    const player = await createAuthedUser('r3player');
    const adminEmail = `r3admin-${randomUUID().slice(0, 8)}@emulator.local`;
    const signRes = await fetch(`${AUTH_BASE}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-api-key`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: adminEmail, password: 'TestPassword123!', returnSecureToken: true }),
        signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    const adminBody = await signRes.json();
    assert.equal(signRes.status, 200);
    await setAdminClaimEmulator(adminBody.localId);
    const adminToken = await refreshTokenEmulator(adminEmail);

    await seedOwner('adminLogs/log1', { adminUid: adminBody.localId, action: 'test', target: 'x', result: 'success' });
    await seedOwner('community/cosmic_surge_s1', { totalCoins: 100, totalRuns: 2 });
    await seedOwner('community/cosmic_surge_s1/contributions/c1', { uid: player.uid, runId: 'run-123456', coinsContributed: 10 });
    await seedOwner(`leaderboard/${player.uid}`, { uid: player.uid, displayName: 'Player', bestScore: 500, highestStage: 1 });

    // Admin logs: admin read ALLOWED, player read DENIED, writes DENIED for BOTH
    assert.equal((await getAsUser('adminLogs/log1', adminToken)).status, 200);
    assert.equal((await getAsUser('adminLogs/log1', player.idToken)).status, 403);
    assert.equal((await patchAsUser('adminLogs/log2', { action: 'fake' }, player.idToken)).status, 403);
    assert.equal((await patchAsUser('adminLogs/log2', { action: 'fake' }, adminToken)).status, 403);

    // Community: authed read ALLOWED, direct write DENIED; contributions read & write DENIED
    assert.equal((await getAsUser('community/cosmic_surge_s1', player.idToken)).status, 200);
    assert.equal((await patchAsUser('community/cosmic_surge_s1', { totalCoins: 999999 }, player.idToken)).status, 403);
    assert.equal((await getAsUser('community/cosmic_surge_s1/contributions/c1', player.idToken)).status, 403);
    assert.equal((await patchAsUser('community/cosmic_surge_s1/contributions/c2', { coinsContributed: 500 }, player.idToken)).status, 403);

    // Leaderboards: authed read ALLOWED, direct client write DENIED
    assert.equal((await getAsUser(`leaderboard/${player.uid}`, player.idToken)).status, 200);
    assert.equal((await patchAsUser(`leaderboard/${player.uid}`, { bestScore: 999999 }, player.idToken)).status, 403);
});
