/* -------------------------------------------------------------
   SHOOTING SKY — Cloudflare Worker Economy & Profile Handlers
   Implements:
     - POST /api/claimDailyReward
     - POST /api/unlockSkin
     - POST /api/unlockAbility
     - POST /api/updateProfile

   Reuses authoritative catalogs & rules from functions/config/gameRules.js
   and rate limits from worker/src/lib/rateLimitStore.js.
   Preserves exact Firestore schemas & transaction boundaries from
   functions/handlers/economy.js.
   ------------------------------------------------------------- */

import {
    SKINS,
    ABILITIES,
    WORLDS,
    getTodayKey,
    getYesterdayKey,
    normalizeDailyRewardStateServer
} from '../../../functions/config/gameRules.js';
import { serverTimestamp } from '../firestore/codec.js';
import { BackendError } from '../lib/errors.js';
import { enforceRateLimit } from '../lib/rateLimitStore.js';
import {
    requireAuthenticatedUser,
    readJsonObject,
    resolveFirestoreClient,
    runWithErrorBoundary
} from '../lib/requestContext.js';

const DISPLAY_NAME_RE = /^[A-Za-z0-9 _.-]{2,18}$/;

const PERMITTED_PROFILE_FIELDS = new Set([
    'displayName',
    'selectedWorld',
    'selectedSkin',
    'selectedAbility'
]);

const WORLD_UNLOCK_THRESHOLDS = Object.freeze({
    earth: Object.freeze({ unlockScore: 0,     unlockCoins: 0 }),
    moon:  Object.freeze({ unlockScore: 5000,  unlockCoins: 50 }),
    abyss: Object.freeze({ unlockScore: 10000, unlockCoins: 80 }),
    mars:  Object.freeze({ unlockScore: 15000, unlockCoins: 150 }),
    cyber: Object.freeze({ unlockScore: 30000, unlockCoins: 300 })
});

const LEADERBOARD_PATHS_FOR_RENAME = Object.freeze([
    (uid) => `leaderboard/${uid}`,
    (uid) => `leaderboard_challenge/${uid}`,
    (uid) => `leaderboard_time_attack/${uid}_60`,
    (uid) => `leaderboard_time_attack/${uid}_120`
]);

function _getNowMs(deps = {}) {
    return typeof deps.nowMs === 'function'
        ? deps.nowMs()
        : (Number.isFinite(deps.nowMs) ? deps.nowMs : Date.now());
}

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

/**
 * POST /api/claimDailyReward
 */
export async function handleClaimDailyReward(request, env, _ctx, deps = {}) {
    return runWithErrorBoundary(async () => {
        const { uid } = await requireAuthenticatedUser(request, env, deps);
        const firestore = resolveFirestoreClient(env, deps);
        const nowMs = _getNowMs(deps);

        // Separate rate-limit transaction matching functions/handlers/economy.js
        await enforceRateLimit(firestore, uid, 'claimDailyReward', { nowMs });

        const userPath = `users/${uid}`;
        const nowDate = new Date(nowMs);
        const today = getTodayKey(nowDate);
        const yesterday = getYesterdayKey(nowDate);

        const result = await firestore.runTransaction(async (tx) => {
            const snap = await tx.get(userPath);
            if (!snap.exists) {
                throw new BackendError('not-found', 'Player profile not found.', {
                    publicMessage: 'Player profile not found.'
                });
            }
            const data = snap.data || {};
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

            const nextCoins = Math.max(0, Number(data.totalCoins || 0)) + state.reward.coins;
            const nextGems = Math.max(0, Number(data.totalGems || 0)) + state.reward.gems;
            const nextDailyRewardState = {
                streakDay: state.nextDay,
                lastClaimDate: today
            };

            tx.update(userPath, {
                totalCoins: nextCoins,
                totalGems: nextGems,
                dailyRewardState: nextDailyRewardState,
                updatedAt: serverTimestamp()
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

        return { status: 200, body: { ok: true, ...result } };
    });
}

/**
 * POST /api/unlockSkin
 * Strictly uses server-authoritative SKINS[skinId].cost; ignores any client price/balance.
 */
export async function handleUnlockSkin(request, env, _ctx, deps = {}) {
    return runWithErrorBoundary(async () => {
        const { uid } = await requireAuthenticatedUser(request, env, deps);
        const raw = await readJsonObject(request);
        const skinId = typeof raw.skinId === 'string' ? raw.skinId.trim() : '';
        const skin = SKINS[skinId];
        if (!skin) {
            throw new BackendError('invalid-argument', 'Unknown skinId.', {
                publicMessage: 'Unknown skin.'
            });
        }

        const firestore = resolveFirestoreClient(env, deps);
        const nowMs = _getNowMs(deps);
        await enforceRateLimit(firestore, uid, 'unlockSkin', { nowMs });

        const userPath = `users/${uid}`;
        const result = await firestore.runTransaction(async (tx) => {
            const snap = await tx.get(userPath);
            if (!snap.exists) {
                throw new BackendError('not-found', 'Player profile not found.', {
                    publicMessage: 'Player profile not found.'
                });
            }
            const data = snap.data || {};
            const unlocked = Array.isArray(data.unlockedSkins)
                ? [...new Set(['cyan', ...data.unlockedSkins])]
                : ['cyan'];
            const currentCoins = Math.max(0, Number(data.totalCoins || 0));

            if (unlocked.includes(skinId)) {
                tx.update(userPath, { selectedSkin: skinId, updatedAt: serverTimestamp() });
                return { alreadyUnlocked: true, skinId, unlockedSkins: unlocked, totalCoins: currentCoins };
            }

            if (currentCoins < skin.cost) {
                throw new BackendError('failed-precondition', 'Not enough coins to unlock this skin.', {
                    publicMessage: 'Not enough coins to unlock this skin.'
                });
            }

            const nextCoins = currentCoins - skin.cost;
            unlocked.push(skinId);
            tx.update(userPath, {
                totalCoins: nextCoins,
                unlockedSkins: unlocked,
                selectedSkin: skinId,
                updatedAt: serverTimestamp()
            });

            return { alreadyUnlocked: false, skinId, unlockedSkins: unlocked, totalCoins: nextCoins };
        });

        return { status: 200, body: { ok: true, ...result } };
    });
}

/**
 * POST /api/unlockAbility
 * Strictly uses server-authoritative ABILITIES[abilityId].cost; ignores any client price/balance.
 */
export async function handleUnlockAbility(request, env, _ctx, deps = {}) {
    return runWithErrorBoundary(async () => {
        const { uid } = await requireAuthenticatedUser(request, env, deps);
        const raw = await readJsonObject(request);
        const abilityId = typeof raw.abilityId === 'string' ? raw.abilityId.trim() : '';
        const ability = ABILITIES[abilityId];
        if (!ability) {
            throw new BackendError('invalid-argument', 'Unknown abilityId.', {
                publicMessage: 'Unknown ability.'
            });
        }

        const firestore = resolveFirestoreClient(env, deps);
        const nowMs = _getNowMs(deps);
        await enforceRateLimit(firestore, uid, 'unlockAbility', { nowMs });

        const userPath = `users/${uid}`;
        const result = await firestore.runTransaction(async (tx) => {
            const snap = await tx.get(userPath);
            if (!snap.exists) {
                throw new BackendError('not-found', 'Player profile not found.', {
                    publicMessage: 'Player profile not found.'
                });
            }
            const data = snap.data || {};
            const unlocked = Array.isArray(data.unlockedAbilities)
                ? [...new Set(['dash', ...data.unlockedAbilities])]
                : ['dash'];
            const currentCoins = Math.max(0, Number(data.totalCoins || 0));

            if (unlocked.includes(abilityId)) {
                tx.update(userPath, { selectedAbility: abilityId, updatedAt: serverTimestamp() });
                return { alreadyUnlocked: true, abilityId, unlockedAbilities: unlocked, totalCoins: currentCoins };
            }

            if (currentCoins < ability.cost) {
                throw new BackendError('failed-precondition', 'Not enough coins to unlock this ability.', {
                    publicMessage: 'Not enough coins to unlock this ability.'
                });
            }

            const nextCoins = currentCoins - ability.cost;
            unlocked.push(abilityId);
            tx.update(userPath, {
                totalCoins: nextCoins,
                unlockedAbilities: unlocked,
                selectedAbility: abilityId,
                updatedAt: serverTimestamp()
            });

            return { alreadyUnlocked: false, abilityId, unlockedAbilities: unlocked, totalCoins: nextCoins };
        });

        return { status: 200, body: { ok: true, ...result } };
    });
}

/**
 * POST /api/updateProfile
 * Strictly accepts ONLY displayName, selectedWorld, selectedSkin, selectedAbility.
 * Explicitly rejects any attempt to modify protected/unknown fields.
 */
export async function handleUpdateProfile(request, env, _ctx, deps = {}) {
    return runWithErrorBoundary(async () => {
        const { uid } = await requireAuthenticatedUser(request, env, deps);
        const raw = await readJsonObject(request);

        const disallowedKeys = Object.keys(raw).filter((k) => !PERMITTED_PROFILE_FIELDS.has(k));
        if (disallowedKeys.length > 0) {
            throw new BackendError('invalid-argument', 'Attempted to modify protected or disallowed profile field.', {
                publicMessage: 'One or more supplied profile fields are not allowed.'
            });
        }

        const firestore = resolveFirestoreClient(env, deps);
        const nowMs = _getNowMs(deps);
        await enforceRateLimit(firestore, uid, 'updateProfile', { nowMs });

        const userPath = `users/${uid}`;
        const pubPath = `publicProfiles/${uid}`;
        const shouldCheckName = raw.displayName !== undefined;
        const lbPaths = shouldCheckName ? LEADERBOARD_PATHS_FOR_RENAME.map((fn) => fn(uid)) : [];

        const result = await firestore.runTransaction(async (tx) => {
            // Read all required documents before queueing any writes.
            const [snap, ...lbSnaps] = await Promise.all([
                tx.get(userPath),
                ...lbPaths.map((p) => tx.get(p))
            ]);
            if (!snap.exists) {
                throw new BackendError('not-found', 'Player profile not found.', {
                    publicMessage: 'Player profile not found.'
                });
            }

            const data = snap.data || {};
            const userUpdates = {};
            const pubUpdates = {};
            const responseUpdated = {};

            if (raw.displayName !== undefined) {
                const cleanName = String(raw.displayName || '').trim().replace(/\s+/g, ' ');
                if (!DISPLAY_NAME_RE.test(cleanName)) {
                    throw new BackendError(
                        'invalid-argument',
                        'Display name must be 2–18 characters (letters, numbers, spaces, _, ., -).',
                        { publicMessage: 'Display name must be 2–18 characters (letters, numbers, spaces, _, ., -).' }
                    );
                }
                userUpdates.displayName = cleanName;
                pubUpdates.displayName = cleanName;
                responseUpdated.displayName = cleanName;
            }

            if (raw.selectedWorld !== undefined) {
                const worldId = String(raw.selectedWorld || '').trim();
                if (!WORLDS[worldId]) {
                    throw new BackendError('invalid-argument', 'Invalid selectedWorld.', {
                        publicMessage: 'Invalid world selection.'
                    });
                }
                if (!_isWorldUnlockedServer(worldId, data)) {
                    throw new BackendError('permission-denied', 'World is not unlocked.', {
                        publicMessage: 'World is not unlocked.'
                    });
                }
                userUpdates.selectedWorld = worldId;
                responseUpdated.selectedWorld = worldId;
            }

            if (raw.selectedSkin !== undefined) {
                const skinId = String(raw.selectedSkin || '').trim();
                const unlockedSkins = Array.isArray(data.unlockedSkins) ? ['cyan', ...data.unlockedSkins] : ['cyan'];
                if (!SKINS[skinId] || !unlockedSkins.includes(skinId)) {
                    throw new BackendError('permission-denied', 'Skin is not unlocked.', {
                        publicMessage: 'Skin is not unlocked.'
                    });
                }
                userUpdates.selectedSkin = skinId;
                responseUpdated.selectedSkin = skinId;
            }

            if (raw.selectedAbility !== undefined) {
                const abilityId = String(raw.selectedAbility || '').trim();
                const unlockedAbilities = Array.isArray(data.unlockedAbilities) ? ['dash', ...data.unlockedAbilities] : ['dash'];
                if (!ABILITIES[abilityId] || !unlockedAbilities.includes(abilityId)) {
                    throw new BackendError('permission-denied', 'Ability is not unlocked.', {
                        publicMessage: 'Ability is not unlocked.'
                    });
                }
                userUpdates.selectedAbility = abilityId;
                responseUpdated.selectedAbility = abilityId;
            }

            if (Object.keys(responseUpdated).length === 0) {
                throw new BackendError('invalid-argument', 'No valid profile fields supplied.', {
                    publicMessage: 'No valid profile fields supplied.'
                });
            }

            userUpdates.updatedAt = serverTimestamp();
            tx.update(userPath, userUpdates);

            if (Object.keys(pubUpdates).length > 0) {
                pubUpdates.updatedAt = serverTimestamp();
                tx.set(pubPath, pubUpdates, { merge: true });
                // Sync displayName ONLY on leaderboard docs that already exist (never create or alter scores).
                lbSnaps.forEach((lbSnap, idx) => {
                    if (lbSnap.exists) {
                        tx.update(lbPaths[idx], { displayName: pubUpdates.displayName });
                    }
                });
            }

            return { updated: responseUpdated };
        });

        return { status: 200, body: { ok: true, ...result } };
    });
}
