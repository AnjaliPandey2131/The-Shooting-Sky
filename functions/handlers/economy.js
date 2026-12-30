/* -------------------------------------------------------------
   SHOOTING SKY — Trusted Economy & Profile Cloud Functions
   Cloud Functions v2 (onCall) using Firebase Admin SDK.
   Authoritative server-side costs, rewards, UTC date checks,
   ownership validation, and atomic Firestore transactions.
   ------------------------------------------------------------- */

import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import {
    SKINS,
    ABILITIES,
    WORLDS,
    getTodayKey,
    getYesterdayKey,
    normalizeDailyRewardStateServer
} from '../config/gameRules.js';
import { getCallableOptions, inspectAppCheckSignal } from '../lib/appCheckConfig.js';
import { enforceRateLimit } from '../lib/rateLimitStore.js';

function _requireAuth(request, operation) {
    const signal = inspectAppCheckSignal(request, operation);
    if (!signal.verified) {
        console.info('[AppCheck:monitor]', JSON.stringify(signal));
    }
    if (!request.auth?.uid) {
        throw new HttpsError('unauthenticated', 'Sign in required.');
    }
    return request.auth.uid;
}

const DISPLAY_NAME_RE = /^[A-Za-z0-9 _.-]{2,18}$/;

const WORLD_UNLOCK_THRESHOLDS = Object.freeze({
    earth: Object.freeze({ unlockScore: 0,     unlockCoins: 0 }),
    moon:  Object.freeze({ unlockScore: 5000,  unlockCoins: 50 }),
    abyss: Object.freeze({ unlockScore: 10000, unlockCoins: 80 }),
    mars:  Object.freeze({ unlockScore: 15000, unlockCoins: 150 }),
    cyber: Object.freeze({ unlockScore: 30000, unlockCoins: 300 })
});

function _isWorldUnlockedServer(worldId, userData = {}) {
    if (worldId === 'earth') return true;
    const t = WORLD_UNLOCK_THRESHOLDS[worldId];
    if (!t) return false;
    if (Array.isArray(userData.unlockedWorlds) && userData.unlockedWorlds.includes(worldId)) return true;
    const bestScore = Math.max(0, Number(userData.bestScore || 0));
    const totalCoins = Math.max(0, Number(userData.totalCoins || 0));
    return bestScore >= t.unlockScore || totalCoins >= t.unlockCoins;
}

function _pickCanonicalDailyRewardState(userData = {}) {
    const a = userData.dailyRewardState;
    const b = userData.dailyReward;
    if (a && b) {
        const dateA = typeof a.lastClaimDate === 'string' ? a.lastClaimDate : '';
        const dateB = typeof b.lastClaimDate === 'string' ? b.lastClaimDate : '';
        return dateA >= dateB ? a : b;
    }
    return a || b || null;
}

const LEADERBOARD_REFS_FOR_RENAME = Object.freeze([
    (db, uid) => db.collection('leaderboard').doc(uid),
    (db, uid) => db.collection('leaderboard_challenge').doc(uid),
    (db, uid) => db.collection('leaderboard_time_attack').doc(`${uid}_60`),
    (db, uid) => db.collection('leaderboard_time_attack').doc(`${uid}_120`)
]);

export const claimDailyReward = onCall(getCallableOptions({ maxInstances: 10 }), async (request) => {
    const uid = _requireAuth(request, 'claimDailyReward');
    const db = getFirestore();
    await enforceRateLimit(db, uid, 'claimDailyReward');

    const userRef = db.collection('users').doc(uid);
    const now = new Date();
    const today = getTodayKey(now);
    const yesterday = getYesterdayKey(now);

    return db.runTransaction(async (tx) => {
        const snap = await tx.get(userRef);
        if (!snap.exists) {
            throw new HttpsError('not-found', 'Player profile not found.');
        }
        const data = snap.data();
        const existingState = _pickCanonicalDailyRewardState(data);
        const state = normalizeDailyRewardStateServer(existingState, today, yesterday);
        if (state.claimedToday) {
            return {
                claimed: false,
                alreadyClaimed: true,
                streakDay: state.streakDay,
                reward: state.reward,
                dailyRewardState: {
                    streakDay: state.streakDay,
                    lastClaimDate: state.lastClaimDate
                }
            };
        }

        const nextCoins = Math.max(0, (data.totalCoins || 0)) + state.reward.coins;
        const nextGems = Math.max(0, (data.totalGems || 0)) + state.reward.gems;
        const nextDailyRewardState = {
            streakDay: state.nextDay,
            lastClaimDate: today
        };

        tx.update(userRef, {
            totalCoins: nextCoins,
            totalGems: nextGems,
            dailyRewardState: nextDailyRewardState,
            updatedAt: FieldValue.serverTimestamp()
        });

        return {
            claimed: true,
            alreadyClaimed: false,
            streakDay: state.nextDay,
            reward: state.reward,
            totalCoins: nextCoins,
            totalGems: nextGems,
            dailyRewardState: nextDailyRewardState
        };
    });
});

export const unlockSkin = onCall(getCallableOptions({ maxInstances: 10 }), async (request) => {
    const uid = _requireAuth(request, 'unlockSkin');
    const skinId = typeof request.data?.skinId === 'string' ? request.data.skinId.trim() : '';
    const skin = SKINS[skinId];
    if (!skin) {
        throw new HttpsError('invalid-argument', 'Unknown skinId.');
    }

    const db = getFirestore();
    await enforceRateLimit(db, uid, 'unlockSkin');
    const userRef = db.collection('users').doc(uid);

    return db.runTransaction(async (tx) => {
        const snap = await tx.get(userRef);
        if (!snap.exists) {
            throw new HttpsError('not-found', 'Player profile not found.');
        }
        const data = snap.data();
        const unlocked = Array.isArray(data.unlockedSkins) ? [...new Set(['cyan', ...data.unlockedSkins])] : ['cyan'];
        const currentCoins = Math.max(0, data.totalCoins || 0);

        if (unlocked.includes(skinId)) {
            tx.update(userRef, { selectedSkin: skinId, updatedAt: FieldValue.serverTimestamp() });
            return { ok: true, alreadyUnlocked: true, skinId, unlockedSkins: unlocked, totalCoins: currentCoins };
        }

        // Server-authoritative cost only (ignores any client-provided cost)
        if (currentCoins < skin.cost) {
            throw new HttpsError('failed-precondition', 'Not enough coins to unlock this skin.');
        }

        const nextCoins = currentCoins - skin.cost;
        unlocked.push(skinId);
        tx.update(userRef, {
            totalCoins: nextCoins,
            unlockedSkins: unlocked,
            selectedSkin: skinId,
            updatedAt: FieldValue.serverTimestamp()
        });

        return { ok: true, alreadyUnlocked: false, skinId, unlockedSkins: unlocked, totalCoins: nextCoins };
    });
});

export const unlockAbility = onCall(getCallableOptions({ maxInstances: 10 }), async (request) => {
    const uid = _requireAuth(request, 'unlockAbility');
    const abilityId = typeof request.data?.abilityId === 'string' ? request.data.abilityId.trim() : '';
    const ability = ABILITIES[abilityId];
    if (!ability) {
        throw new HttpsError('invalid-argument', 'Unknown abilityId.');
    }

    const db = getFirestore();
    await enforceRateLimit(db, uid, 'unlockAbility');
    const userRef = db.collection('users').doc(uid);

    return db.runTransaction(async (tx) => {
        const snap = await tx.get(userRef);
        if (!snap.exists) {
            throw new HttpsError('not-found', 'Player profile not found.');
        }
        const data = snap.data();
        const unlocked = Array.isArray(data.unlockedAbilities) ? [...new Set(['dash', ...data.unlockedAbilities])] : ['dash'];
        const currentCoins = Math.max(0, data.totalCoins || 0);

        if (unlocked.includes(abilityId)) {
            tx.update(userRef, { selectedAbility: abilityId, updatedAt: FieldValue.serverTimestamp() });
            return { ok: true, alreadyUnlocked: true, abilityId, unlockedAbilities: unlocked, totalCoins: currentCoins };
        }

        // Server-authoritative cost only (ignores any client-provided cost)
        if (currentCoins < ability.cost) {
            throw new HttpsError('failed-precondition', 'Not enough coins to unlock this ability.');
        }

        const nextCoins = currentCoins - ability.cost;
        unlocked.push(abilityId);
        tx.update(userRef, {
            totalCoins: nextCoins,
            unlockedAbilities: unlocked,
            selectedAbility: abilityId,
            updatedAt: FieldValue.serverTimestamp()
        });

        return { ok: true, alreadyUnlocked: false, abilityId, unlockedAbilities: unlocked, totalCoins: nextCoins };
    });
});

export const updateProfile = onCall(getCallableOptions({ maxInstances: 10 }), async (request) => {
    const uid = _requireAuth(request, 'updateProfile');
    const raw = request.data || {};
    const db = getFirestore();
    await enforceRateLimit(db, uid, 'updateProfile');

    const userRef = db.collection('users').doc(uid);
    const pubRef = db.collection('publicProfiles').doc(uid);

    return db.runTransaction(async (tx) => {
        // Firestore transactions require all reads before any writes.
        const shouldCheckName = raw.displayName !== undefined;
        const lbRefs = shouldCheckName ? LEADERBOARD_REFS_FOR_RENAME.map((fn) => fn(db, uid)) : [];
        const [snap, ...lbSnaps] = await Promise.all([
            tx.get(userRef),
            ...lbRefs.map((ref) => tx.get(ref))
        ]);
        if (!snap.exists) {
            throw new HttpsError('not-found', 'Player profile not found.');
        }
        const data = snap.data();
        const userUpdates = {};
        const pubUpdates = {};
        const responseUpdated = {};

        if (raw.displayName !== undefined) {
            const cleanName = String(raw.displayName || '').trim().replace(/\s+/g, ' ');
            if (!DISPLAY_NAME_RE.test(cleanName)) {
                throw new HttpsError(
                    'invalid-argument',
                    'Display name must be 2–18 characters (letters, numbers, spaces, _, ., -).'
                );
            }
            userUpdates.displayName = cleanName;
            pubUpdates.displayName = cleanName;
            responseUpdated.displayName = cleanName;
        }

        if (raw.selectedWorld !== undefined) {
            const worldId = String(raw.selectedWorld || '').trim();
            if (!WORLDS[worldId]) {
                throw new HttpsError('invalid-argument', 'Invalid selectedWorld.');
            }
            if (!_isWorldUnlockedServer(worldId, data)) {
                throw new HttpsError('permission-denied', 'World is not unlocked.');
            }
            userUpdates.selectedWorld = worldId;
            responseUpdated.selectedWorld = worldId;
        }

        if (raw.selectedSkin !== undefined) {
            const skinId = String(raw.selectedSkin || '').trim();
            const unlockedSkins = Array.isArray(data.unlockedSkins) ? ['cyan', ...data.unlockedSkins] : ['cyan'];
            if (!SKINS[skinId] || !unlockedSkins.includes(skinId)) {
                throw new HttpsError('permission-denied', 'Skin is not unlocked.');
            }
            userUpdates.selectedSkin = skinId;
            responseUpdated.selectedSkin = skinId;
        }

        if (raw.selectedAbility !== undefined) {
            const abilityId = String(raw.selectedAbility || '').trim();
            const unlockedAbilities = Array.isArray(data.unlockedAbilities) ? ['dash', ...data.unlockedAbilities] : ['dash'];
            if (!ABILITIES[abilityId] || !unlockedAbilities.includes(abilityId)) {
                throw new HttpsError('permission-denied', 'Ability is not unlocked.');
            }
            userUpdates.selectedAbility = abilityId;
            responseUpdated.selectedAbility = abilityId;
        }

        if (Object.keys(responseUpdated).length === 0) {
            throw new HttpsError('invalid-argument', 'No valid profile fields supplied.');
        }

        userUpdates.updatedAt = FieldValue.serverTimestamp();
        tx.update(userRef, userUpdates);

        if (Object.keys(pubUpdates).length > 0) {
            pubUpdates.updatedAt = FieldValue.serverTimestamp();
            tx.set(pubRef, pubUpdates, { merge: true });
            // Sync displayName ONLY on leaderboard docs that already exist (never create or alter scores).
            lbSnaps.forEach((lbSnap, idx) => {
                if (lbSnap.exists) {
                    tx.update(lbRefs[idx], { displayName: pubUpdates.displayName });
                }
            });
        }

        return { ok: true, updated: responseUpdated };
    });
});
