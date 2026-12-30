/* -------------------------------------------------------------
   SHOOTING SKY — Phase 2D Step 2: Economy Security Integration Tests
   Tests claimDailyReward, unlockSkin, unlockAbility, updateProfile
   against local `demo-shooting-sky` Auth + Firestore + Functions Emulators.
   Uses ONLY Node.js 22 built-ins (zero external test packages).
   ------------------------------------------------------------- */

import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { SKINS, ABILITIES, DAILY_REWARDS, getTodayKey, getYesterdayKey } from '../config/gameRules.js';

const PROJECT_ID = 'demo-shooting-sky';
const AUTH_BASE = 'http://127.0.0.1:9099';
const FS_BASE = `http://127.0.0.1:8080/v1/projects/${PROJECT_ID}/databases/(default)/documents`;
const FN_BASE = `http://127.0.0.1:5001/${PROJECT_ID}/us-central1`;
const CALL_TIMEOUT_MS = 40000;

function toFirestoreValue(v) {
    if (v === null || v === undefined) return { nullValue: null };
    if (typeof v === 'boolean') return { booleanValue: v };
    if (typeof v === 'number') {
        return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
    }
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
    for (const [k, val] of Object.entries(doc.fields)) {
        out[k] = fromFirestoreValue(val);
    }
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

async function createPlayer(tag = 'econ', overrides = {}) {
    const email = `${tag}-${randomUUID().slice(0, 8)}@emulator.local`;
    const res = await fetch(`${AUTH_BASE}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-api-key`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'TestPassword123!', returnSecureToken: true }),
        signal: AbortSignal.timeout(10000)
    });
    const body = await res.json();
    assert.equal(res.status, 200, `Auth signup failed: ${JSON.stringify(body)}`);
    const uid = body.localId;
    const idToken = body.idToken;
    await seedDoc(`users/${uid}`, {
        uid,
        displayName: `Eco_${tag}`,
        photoURL: '',
        friendId: `SS-${uid.slice(0, 6).toUpperCase()}`,
        bestScore: 0,
        totalCoins: 0,
        totalGems: 0,
        xp: 0,
        level: 1,
        selectedWorld: 'earth',
        unlockedWorlds: ['earth'],
        selectedSkin: 'cyan',
        unlockedSkins: ['cyan'],
        selectedAbility: 'dash',
        unlockedAbilities: ['dash'],
        ...overrides
    });
    return { uid, idToken };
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

/* ── 1. Unauthenticated requests rejected for all 4 callables ── */

test('ECON-1. Unauthenticated calls to all 4 economy callables return 401 UNAUTHENTICATED', async () => {
    for (const [fn, payload] of [
        ['claimDailyReward', {}],
        ['unlockSkin', { skinId: 'gold' }],
        ['unlockAbility', { abilityId: 'aegis' }],
        ['updateProfile', { displayName: 'Hacker' }]
    ]) {
        const res = await callFn(fn, payload, null);
        assert.equal(res.status, 401, `${fn} expected 401, got ${res.status}`);
        assert.equal(res.error?.status, 'UNAUTHENTICATED');
    }
});

/* ── 2–5. Daily Reward claims, concurrency, wraparound, legacy schema & spoofing ── */

test('ECON-2. Daily reward first claim, duplicate, 3x concurrent & spoofed reward ignored', async () => {
    const p = await createPlayer('dr1', { totalCoins: 10, totalGems: 1 });
    const [r1, r2, r3] = await Promise.all([
        callFn('claimDailyReward', { coins: 999999, gems: 999, reward: { coins: 99999 } }, p.idToken),
        callFn('claimDailyReward', {}, p.idToken),
        callFn('claimDailyReward', {}, p.idToken)
    ]);
    for (const r of [r1, r2, r3]) assert.equal(r.status, 200);
    assert.equal([r1, r2, r3].filter((r) => r.result.claimed === true).length, 1);
    assert.equal([r1, r2, r3].filter((r) => r.result.alreadyClaimed === true).length, 2);

    const dup = await callFn('claimDailyReward', {}, p.idToken);
    assert.equal(dup.result.claimed, false);
    assert.equal(dup.result.alreadyClaimed, true);

    const after = await getDoc(`users/${p.uid}`);
    assert.equal(after.totalCoins, 10 + DAILY_REWARDS[0].coins);
    assert.equal(after.totalGems, 1 + DAILY_REWARDS[0].gems);
    assert.equal(after.dailyRewardState.streakDay, 1);
    assert.equal(after.dailyRewardState.lastClaimDate, getTodayKey());
});

test('ECON-3. Daily reward progression, missed-day reset, Day 7 wrap & legacy dailyReward compatibility', async () => {
    const today = getTodayKey();
    const yesterday = getYesterdayKey();

    // Consecutive day (Day 2 -> Day 3: +15 coins +1 gem)
    const pConsec = await createPlayer('drConsec', {
        dailyRewardState: { streakDay: 2, lastClaimDate: yesterday }
    });
    const r3 = await callFn('claimDailyReward', {}, pConsec.idToken);
    assert.equal(r3.result.streakDay, 3);
    assert.equal(r3.result.reward.coins, DAILY_REWARDS[2].coins);
    assert.equal(r3.result.reward.gems, DAILY_REWARDS[2].gems);

    // Missed day resets to Day 1
    const pMiss = await createPlayer('drMiss', {
        dailyRewardState: { streakDay: 5, lastClaimDate: '2020-01-01' }
    });
    const rMiss = await callFn('claimDailyReward', {}, pMiss.idToken);
    assert.equal(rMiss.result.streakDay, 1);

    // Day 7 yesterday wraps to Day 1
    const pWrap = await createPlayer('drWrap', {
        dailyRewardState: { streakDay: 7, lastClaimDate: yesterday }
    });
    const rWrap = await callFn('claimDailyReward', {}, pWrap.idToken);
    assert.equal(rWrap.result.streakDay, 1);

    // Legacy `dailyReward` field claimed today blocks double-claim!
    const pLegacy = await createPlayer('drLegacy', {
        dailyReward: { streakDay: 4, lastClaimDate: today }
    });
    const rLegacy = await callFn('claimDailyReward', {}, pLegacy.idToken);
    assert.equal(rLegacy.result.claimed, false);
    assert.equal(rLegacy.result.alreadyClaimed, true);
    assert.equal((await getDoc(`users/${pLegacy.uid}`)).totalCoins, 0);

    // Both fields present: newer `dailyRewardState` wins and prevents double-claim
    const pBoth = await createPlayer('drBoth', {
        dailyRewardState: { streakDay: 3, lastClaimDate: today },
        dailyReward: { streakDay: 1, lastClaimDate: yesterday }
    });
    const rBoth = await callFn('claimDailyReward', {}, pBoth.idToken);
    assert.equal(rBoth.result.claimed, false);
    assert.equal(rBoth.result.alreadyClaimed, true);
});

/* ── 6–11. Skin & Ability Unlocks (server cost, concurrency, idempotency, invalid IDs) ── */

test('ECON-4. unlockSkin enforces server cost, concurrency, idempotency, insufficient balance & unknown ID', async () => {
    const p = await createPlayer('skin1', { totalCoins: 60 });

    // Unknown skin
    const bad = await callFn('unlockSkin', { skinId: 'rainbow_god' }, p.idToken);
    assert.equal(bad.status, 400);

    // 3x concurrent unlock of `gold` (cost 50), ignoring spoofed cost: 0
    const [u1, u2, u3] = await Promise.all([
        callFn('unlockSkin', { skinId: 'gold', cost: 0 }, p.idToken),
        callFn('unlockSkin', { skinId: 'gold', cost: 0 }, p.idToken),
        callFn('unlockSkin', { skinId: 'gold', cost: 0 }, p.idToken)
    ]);
    for (const u of [u1, u2, u3]) assert.equal(u.status, 200);
    assert.equal([u1, u2, u3].filter((u) => u.result.alreadyUnlocked === false).length, 1);

    const after = await getDoc(`users/${p.uid}`);
    assert.equal(after.totalCoins, 60 - SKINS.gold.cost);
    assert.ok(after.unlockedSkins.includes('gold'));
    assert.equal(after.selectedSkin, 'gold');

    // Already-owned is idempotent (no second deduction)
    const again = await callFn('unlockSkin', { skinId: 'gold' }, p.idToken);
    assert.equal(again.result.alreadyUnlocked, true);
    assert.equal((await getDoc(`users/${p.uid}`)).totalCoins, 10);

    // Insufficient balance for `crimson` (cost 120)
    const poor = await callFn('unlockSkin', { skinId: 'crimson' }, p.idToken);
    assert.equal(poor.error?.status, 'FAILED_PRECONDITION');
    assert.equal((await getDoc(`users/${p.uid}`)).totalCoins, 10);
});

test('ECON-5. unlockAbility enforces server cost, concurrency, idempotency, insufficient balance & unknown ID', async () => {
    const p = await createPlayer('abil1', { totalCoins: 110 });

    const bad = await callFn('unlockAbility', { abilityId: 'invincible' }, p.idToken);
    assert.equal(bad.status, 400);

    const [a1, a2, a3] = await Promise.all([
        callFn('unlockAbility', { abilityId: 'aegis', cost: 0 }, p.idToken),
        callFn('unlockAbility', { abilityId: 'aegis', cost: 0 }, p.idToken),
        callFn('unlockAbility', { abilityId: 'aegis', cost: 0 }, p.idToken)
    ]);
    for (const a of [a1, a2, a3]) assert.equal(a.status, 200);
    assert.equal([a1, a2, a3].filter((a) => a.result.alreadyUnlocked === false).length, 1);

    const after = await getDoc(`users/${p.uid}`);
    assert.equal(after.totalCoins, 110 - ABILITIES.aegis.cost);
    assert.ok(after.unlockedAbilities.includes('aegis'));

    const poor = await callFn('unlockAbility', { abilityId: 'magnet_aura' }, p.idToken);
    assert.equal(poor.error?.status, 'FAILED_PRECONDITION');
    assert.equal((await getDoc(`users/${p.uid}`)).totalCoins, 10);
});

/* ── 12–15. updateProfile: world ownership, XSS names, leaderboard sync & clean response ── */

test('ECON-6. updateProfile enforces world ownership, name validation, LB sync without score change & clean JSON', async () => {
    const p = await createPlayer('prof1', {
        displayName: 'OldName',
        bestScore: 100,
        totalCoins: 5,
        unlockedWorlds: ['earth', 'moon']
    });
    // Seed existing leaderboard entries for classic & challenge (leave TA_60 & TA_120 missing!)
    await seedDoc(`leaderboard/${p.uid}`, { uid: p.uid, displayName: 'OldName', bestScore: 1234, highestStage: 2 });
    await seedDoc(`leaderboard_challenge/${p.uid}`, { uid: p.uid, displayName: 'OldName', bestCoins: 42, bestScore: 900, highestStage: 3, rankingMetric: 'coins' });

    // Earth allowed; unlocked moon allowed; locked cyber rejected; unknown rejected
    assert.equal((await callFn('updateProfile', { selectedWorld: 'earth' }, p.idToken)).status, 200);
    assert.equal((await callFn('updateProfile', { selectedWorld: 'moon' }, p.idToken)).status, 200);
    const locked = await callFn('updateProfile', { selectedWorld: 'cyber', unlockedWorlds: ['cyber'] }, p.idToken);
    assert.equal(locked.status, 403);
    assert.equal(locked.error?.status, 'PERMISSION_DENIED');
    assert.equal((await callFn('updateProfile', { selectedWorld: 'neptune' }, p.idToken)).status, 400);

    // Unowned skin/ability rejected
    assert.equal((await callFn('updateProfile', { selectedSkin: 'violet' }, p.idToken)).status, 403);
    assert.equal((await callFn('updateProfile', { selectedAbility: 'magnet_aura' }, p.idToken)).status, 403);

    // Malicious / invalid display names rejected
    for (const badName of ['<script>alert(1)</script>', 'a', 'way_too_long_display_name_123', 'Bad@Name!']) {
        const res = await callFn('updateProfile', { displayName: badName }, p.idToken);
        assert.equal(res.status, 400, `Expected 400 for name ${badName}`);
    }

    // Valid rename syncs users, publicProfiles, and EXISTING leaderboards ONLY
    const rename = await callFn('updateProfile', { displayName: 'Nova_Pilot' }, p.idToken);
    assert.equal(rename.status, 200);
    // Clean JSON response (no FieldValue sentinel)
    assert.deepEqual(rename.result, { ok: true, updated: { displayName: 'Nova_Pilot' } });
    assert.equal('updatedAt' in rename.result.updated, false);

    assert.equal((await getDoc(`users/${p.uid}`)).displayName, 'Nova_Pilot');
    assert.equal((await getDoc(`publicProfiles/${p.uid}`)).displayName, 'Nova_Pilot');

    const lbClassic = await getDoc(`leaderboard/${p.uid}`);
    assert.equal(lbClassic.displayName, 'Nova_Pilot');
    assert.equal(lbClassic.bestScore, 1234);

    const lbChallenge = await getDoc(`leaderboard_challenge/${p.uid}`);
    assert.equal(lbChallenge.displayName, 'Nova_Pilot');
    assert.equal(lbChallenge.bestCoins, 42);
    assert.equal(lbChallenge.bestScore, 900);

    // Missing TA leaderboards were NOT created
    assert.equal(await getDoc(`leaderboard_time_attack/${p.uid}_60`), null);
    assert.equal(await getDoc(`leaderboard_time_attack/${p.uid}_120`), null);
});

/* ── 16. Rate limits for all 4 economy callables ── */

test('ECON-7. Rate limits enforced for all 4 economy callables', async () => {
    const cases = [
        ['claimDailyReward', {}, 6],
        ['unlockSkin', { skinId: 'cyan' }, 15],
        ['unlockAbility', { abilityId: 'dash' }, 15],
        ['updateProfile', { selectedWorld: 'earth' }, 15]
    ];
    for (const [fn, payload, max] of cases) {
        const p = await createPlayer(`rl_${fn}`);
        for (let i = 1; i <= max; i++) {
            const res = await callFn(fn, payload, p.idToken);
            assert.equal(res.status, 200, `${fn} req ${i}/${max} failed: ${res.status}`);
        }
        const blocked = await callFn(fn, payload, p.idToken);
        assert.equal(blocked.status, 429, `${fn} req ${max + 1} expected 429, got ${blocked.status}`);
        assert.equal(blocked.error?.status, 'RESOURCE_EXHAUSTED');
    }
});
