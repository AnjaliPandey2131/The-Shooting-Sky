/* -------------------------------------------------------------
   SHOOTING STARS - Firestore Database Module
   User profile management and game-run persistence.
   All reads/writes are scoped to request.auth.uid — matches
   the security rules in firestore.rules.
   ------------------------------------------------------------- */

import {
    doc,
    getDoc,
    setDoc,
    updateDoc,
    deleteDoc,
    addDoc,
    collection,
    serverTimestamp,
    runTransaction,
    query,
    orderBy,
    limit,
    getDocs,
    startAfter,
    increment,
    where
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

import { db, functions } from './firebase.js';
import { auth, FIREBASE_ENV } from './firebase.js';

/**
 * Flip to `true` ONLY AFTER deploying the trusted Cloudflare Worker backend
 * (and setting `WORKER_API_BASE_URLS` below), plus publishing
 * `firestore.rules.trusted-backend`.
 */
export const USE_TRUSTED_BACKEND = false;

/**
 * Cloudflare Worker API origins per Firebase environment.
 * Populate with real deployed HTTPS origins during provisioning (Phase 5).
 * Do NOT invent placeholder domains or cross-route staging/production traffic.
 *
 * For local Wrangler development (`localhost` / `127.0.0.1` ONLY):
 *   append `?workerApi=http://127.0.0.1:8787` (loopback-only override).
 */
export const WORKER_API_BASE_URLS = Object.freeze({
    staging: '',
    production: ''
});

function _isLoopbackHost(hostname) {
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
}

function _normalizeWorkerOrigin(rawUrl, { requireLoopback = false } = {}) {
    if (typeof rawUrl !== 'string') return '';
    const trimmed = rawUrl.trim().replace(/\/+$/, '');
    if (!trimmed) return '';
    let parsed;
    try {
        parsed = new URL(trimmed);
    } catch {
        return '';
    }
    const isLoopback = _isLoopbackHost(parsed.hostname);
    if (requireLoopback) {
        if (!isLoopback || (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')) return '';
    } else {
        if (parsed.protocol !== 'https:') return '';
    }
    if (parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== '/') {
        return '';
    }
    return parsed.origin;
}

export function resolveWorkerApiBaseUrl(
    envName = FIREBASE_ENV,
    loc = (typeof window !== 'undefined' ? window.location : null)
) {
    const safeEnv = envName === 'staging' ? 'staging' : 'production';

    // Allow explicit loopback-only override strictly when running locally.
    if (loc && _isLoopbackHost(loc.hostname)) {
        let override = null;
        try {
            const params = new URLSearchParams(loc.search || '');
            override = params.get('workerApi');
        } catch {
            override = null;
        }
        if (override !== null && override !== '') {
            const normalizedOverride = _normalizeWorkerOrigin(override, { requireLoopback: true });
            if (!normalizedOverride) {
                const err = new Error('Invalid local workerApi override. Use a loopback origin such as http://127.0.0.1:8787.');
                err.code = 'invalid-argument';
                throw err;
            }
            return normalizedOverride;
        }
    }

    const configured = WORKER_API_BASE_URLS[safeEnv];
    const normalized = _normalizeWorkerOrigin(configured, { requireLoopback: false });
    if (!normalized) {
        const err = new Error(`Trusted Worker API origin is not configured for the "${safeEnv}" environment.`);
        err.code = 'failed-precondition';
        throw err;
    }
    return normalized;
}

export const WORKER_API_BASE_URL = (() => {
    try {
        return resolveWorkerApiBaseUrl(FIREBASE_ENV);
    } catch {
        return '';
    }
})();

const WORKER_HTTP_STATUS_TO_CODE = Object.freeze({
    400: 'invalid-argument',
    401: 'unauthenticated',
    403: 'permission-denied',
    404: 'not-found',
    409: 'aborted',
    412: 'failed-precondition',
    429: 'resource-exhausted',
    503: 'unavailable',
    504: 'deadline-exceeded'
});

function _createWorkerError(code, message, httpStatus = 0, apiStatus = '') {
    const err = new Error(message || 'Unable to reach trusted game server.');
    err.code = code || 'internal';
    if (httpStatus) err.status = httpStatus;
    if (apiStatus) err.apiStatus = apiStatus;
    return err;
}

function _mapWorkerErrorMessage(code, httpStatus, serverMessage) {
    if (code === 'unauthenticated' || httpStatus === 401) {
        return 'Your session expired. Please sign in again to continue.';
    }
    if (code === 'resource-exhausted' || httpStatus === 429) {
        return serverMessage || 'Too many requests. Please wait a moment and try again.';
    }
    if (code === 'already-exists') {
        return serverMessage || 'This record already exists.';
    }
    if (code === 'permission-denied' || httpStatus === 403) {
        return serverMessage || 'Permission denied.';
    }
    if (code === 'invalid-argument' || httpStatus === 400) {
        return serverMessage || 'Invalid request.';
    }
    if (code === 'not-found' || httpStatus === 404) {
        return serverMessage || 'Requested resource not found.';
    }
    if (code === 'aborted' || httpStatus === 409) {
        return serverMessage || 'Request conflicted with a concurrent update. Please retry.';
    }
    if (code === 'failed-precondition' || httpStatus === 412) {
        return serverMessage || 'Request precondition failed.';
    }
    return serverMessage || 'Trusted game server error. Please try again shortly.';
}

async function _callWorkerApi(endpointPath, payload = {}) {
    const baseUrl = resolveWorkerApiBaseUrl(FIREBASE_ENV);
    const currentUser = auth?.currentUser;
    if (!currentUser || typeof currentUser.getIdToken !== 'function') {
        throw _createWorkerError('unauthenticated', 'Please sign in to continue.', 401, 'UNAUTHENTICATED');
    }

    let idToken;
    try {
        idToken = await currentUser.getIdToken();
    } catch {
        throw _createWorkerError(
            'unauthenticated',
            'Your session expired. Please sign in again to continue.',
            401,
            'UNAUTHENTICATED'
        );
    }
    if (!idToken || typeof idToken !== 'string') {
        throw _createWorkerError(
            'unauthenticated',
            'Your session expired. Please sign in again to continue.',
            401,
            'UNAUTHENTICATED'
        );
    }

    let response;
    try {
        response = await fetch(`${baseUrl}${endpointPath}`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${idToken}`
            },
            body: JSON.stringify(payload ?? {})
        });
    } catch {
        throw _createWorkerError(
            'unavailable',
            'Unable to reach trusted game server. Please check your connection and try again.',
            0,
            'UNAVAILABLE'
        );
    }

    let data = null;
    try {
        const text = await response.text();
        data = text ? JSON.parse(text) : null;
    } catch {
        data = null;
    }

    if (!response.ok || (data && data.ok === false)) {
        const errObj = data && typeof data === 'object' ? data.error : null;
        const rawCode = typeof errObj?.code === 'string' && errObj.code ? errObj.code : '';
        const code = rawCode || WORKER_HTTP_STATUS_TO_CODE[response.status] || 'internal';
        const apiStatus = typeof errObj?.status === 'string' ? errObj.status : '';
        const serverMsg = typeof errObj?.message === 'string' ? errObj.message : '';
        throw _createWorkerError(
            code,
            _mapWorkerErrorMessage(code, response.status, serverMsg),
            response.status,
            apiStatus
        );
    }

    if (!data || typeof data !== 'object') {
        throw _createWorkerError(
            'internal',
            'Received an invalid response from the trusted game server.',
            response.status,
            'INTERNAL'
        );
    }

    return data;
}

/**
 * Starts a server-signed game session and returns { ok, runId, mode, worldId, seedKey, rulesetVersion }.
 * Throws explicitly on unauthenticated / network / server errors.
 */
export async function startTrustedGameSession(mode = 'classic', worldId = 'earth') {
    return _callWorkerApi('/api/startGameSession', { mode, worldId });
}

/**
 * Submits a finished run to the trusted Cloudflare Worker backend.
 * Throws explicit typed errors — callers MUST NOT mark rewards saved on error.
 */
export async function submitGameRunViaBackend(runData = {}) {
    try {
        return await _callWorkerApi('/api/submitGameRun', runData);
    } catch (err) {
        const code = err?.code || 'internal';
        const friendly = new Error(
            code === 'unauthenticated'
                ? 'Your session expired. Please sign in again to save results.'
                : code === 'invalid-argument'
                    ? `Run rejected by server validation: ${err.message}`
                    : code === 'already-exists'
                        ? 'This run was already recorded.'
                        : (err?.message || 'Unable to reach trusted game server.')
        );
        friendly.code = code;
        if (err?.status) friendly.status = err.status;
        if (err?.apiStatus) friendly.apiStatus = err.apiStatus;
        throw friendly;
    }
}

/* ── Feature-Flagged Trusted Backend Wrappers (Economy & Social) ───────────
   Only invoked when `USE_TRUSTED_BACKEND === true` (never falls back to
   client-direct Firestore writes on error). */
export async function claimDailyRewardViaBackend() {
    return _callWorkerApi('/api/claimDailyReward', {});
}

export async function unlockSkinViaBackend(skinId) {
    return _callWorkerApi('/api/unlockSkin', { skinId });
}

export async function unlockAbilityViaBackend(abilityId) {
    return _callWorkerApi('/api/unlockAbility', { abilityId });
}

export async function updateProfileViaBackend(updates = {}) {
    return _callWorkerApi('/api/updateProfile', updates);
}

export async function sendFriendRequestViaBackend(receiverUid) {
    return _callWorkerApi('/api/sendFriendRequest', { receiverUid });
}

export async function acceptFriendRequestViaBackend(requestId) {
    return _callWorkerApi('/api/acceptFriendRequest', { requestId });
}

export async function declineFriendRequestViaBackend(requestId) {
    return _callWorkerApi('/api/declineFriendRequest', { requestId });
}

export async function cancelFriendRequestViaBackend(requestId) {
    return _callWorkerApi('/api/cancelFriendRequest', { requestId });
}

export async function removeFriendViaBackend(partnerUid) {
    return _callWorkerApi('/api/removeFriend', { partnerUid });
}

export async function assignFriendIdViaBackend() {
    return _callWorkerApi('/api/assignFriendId', {});
}

export async function lookupFriendByCodeViaBackend(friendId) {
    return _callWorkerApi('/api/lookupFriendByCode', { friendId });
}
import { computeUnlockedWorlds } from './worlds.js';
import { createFreshDailyMissions, evaluateDailyMissions, evaluateWeeklyMissions, getIsoWeekKey, SEASONAL_EVENT } from './missions.js';
import { calculateRunXp, getLevelFromXp } from './progression.js';
import { evaluateAchievements } from './achievements.js';
import { normalizeDailyRewardState } from './rewards.js';
import { generateFriendCode, normalizeFriendCode, getFriendRequestId, getFriendshipId } from './social.js';
import { resolveGameConfig, CURRENT_RULESET_VERSION } from './gameRegistry.js';
import { validateAndNormalizeRunResult } from './scoring.js';

// ── Date helpers (local YYYY-MM-DD) ───────────────────────────────────────────
function _formatLocalDate(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function _getTodayAndYesterday() {
    const now = new Date();
    const today = _formatLocalDate(now);
    const yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    const yesterday = _formatLocalDate(yest);
    return { today, yesterday };
}

// ── Helpers ───────────────────────────────────────────────────────────────────
const userRef        = uid => doc(db, 'users', uid);
const runsRef        = uid => collection(db, 'users', uid, 'gameRuns');
const gameStatsRef   = (uid, gameId) => doc(db, 'users', uid, 'gameStats', gameId);
const gameStatsCol   = uid => collection(db, 'users', uid, 'gameStats');
const _lbCollectionName = (modeKey = 'classic') => {
    if (modeKey === 'time_attack' || modeKey === 'time_attack_60' || modeKey === 'time_attack_120') {
        return 'leaderboard_time_attack';
    }
    if (modeKey === 'challenge') {
        return 'leaderboard_challenge';
    }
    return 'leaderboard';
};
const leaderboardRef = (uid, modeKey = 'classic') => doc(db, _lbCollectionName(modeKey), uid);
const leaderboardCol = (modeKey = 'classic') => collection(db, _lbCollectionName(modeKey));
const friendProfileRef = uid => doc(db, 'friendProfiles', uid);
const friendProfilesCol = () => collection(db, 'friendProfiles');
const publicProfileRef = uid => doc(db, 'publicProfiles', uid);
const publicProfilesCol = () => collection(db, 'publicProfiles');
const friendRequestRef = requestId => doc(db, 'friendRequests', requestId);
const friendRequestsCol = () => collection(db, 'friendRequests');
const friendshipRef = friendshipId => doc(db, 'friendships', friendshipId);
const friendshipsCol = () => collection(db, 'friendships');
const dailySeedRef = (seedKey, uid) => doc(db, 'leaderboard_daily_seed', `${seedKey}_${uid}`);
const dailySeedCol = () => collection(db, 'leaderboard_daily_seed');
const communityRef = () => doc(db, 'community', 'cosmic_surge_s1');

// ── Create / update user profile on login ────────────────────────────────────
/**
 * Creates the user document if it doesn't exist, or updates login timestamp.
 * Safe to call repeatedly — will not overwrite statistics.
 */
export async function createOrUpdateUser(firebaseUser) {
    const ref  = userRef(firebaseUser.uid);
    const snap = await getDoc(ref);

    if (!snap.exists()) {
        // First time — seed empty profile with permanent unique Friend ID
        const friendId = USE_TRUSTED_BACKEND ? '' : generateFriendCode(firebaseUser.uid, firebaseUser.displayName);
        await setDoc(ref, {
            uid:               firebaseUser.uid,
            displayName:       firebaseUser.displayName || 'Space Traveller',
            email:             firebaseUser.email || '',
            photoURL:          firebaseUser.photoURL || '',
            friendId,
            createdAt:         serverTimestamp(),
            lastLoginAt:       serverTimestamp(),
            bestScore:         0,
            previousScore:     0,
            totalGames:        0,
            totalCoins:        0,
            totalGems:         0,
            highestStage:      0,
            totalSurvivalTime: 0,
            lastPlayedAt:      null,
            localScoreMigrated: false,
            currentStreak:     0,
            bestStreak:        0,
            lastPlayedDate:    '',
            selectedWorld:     'earth',
            unlockedWorlds:    ['earth'],
            selectedSkin:      'cyan',
            unlockedSkins:     ['cyan'],
            dailyMissions:     createFreshDailyMissions(_formatLocalDate(new Date()))
        });
        if (USE_TRUSTED_BACKEND) {
            try {
                await assignFriendIdViaBackend();
            } catch (err) {
                console.warn('[DB] assignFriendId deferred (retry on next login):', err?.message || err);
            }
        }
    } else {
        // Subsequent logins — preserve saved custom displayName & assign permanent friendId if missing
        const existing = snap.data();
        const updates = {
            displayName: existing.displayName || firebaseUser.displayName || 'Space Traveller',
            email:       firebaseUser.email       || existing.email,
            photoURL:    firebaseUser.photoURL    || existing.photoURL,
            lastLoginAt: serverTimestamp()
        };
        if (!existing.friendId && !USE_TRUSTED_BACKEND) {
            updates.friendId = generateFriendCode(firebaseUser.uid, existing.displayName || firebaseUser.displayName);
        }
        await updateDoc(ref, updates);
        if (!existing.friendId && USE_TRUSTED_BACKEND) {
            try {
                await assignFriendIdViaBackend();
            } catch (err) {
                console.warn('[DB] assignFriendId deferred (retry on next login):', err?.message || err);
            }
        }
    }
}

// ── Load user profile ─────────────────────────────────────────────────────────
export async function loadUserProfile(uid) {
    const snap = await getDoc(userRef(uid));
    return snap.exists() ? snap.data() : null;
}

// ── Migrate local high score (runs once per account) ─────────────────────────
/**
 * Reads the local high score from localStorage (if any) and writes it to
 * Firestore only if it beats the existing cloud bestScore.
 * Sets localScoreMigrated = true afterwards to prevent double-import.
 */
export async function migrateLocalScore(uid, storageKey) {
    try {
        const snap = await getDoc(userRef(uid));
        if (!snap.exists()) return;

        const profile = snap.data();
        if (profile.localScoreMigrated) return; // already done

        const localScore = parseInt(localStorage.getItem(storageKey) || '0', 10) || 0;
        if (localScore <= 0) {
            await updateDoc(userRef(uid), { localScoreMigrated: true });
            return;
        }

        // Only import if the local score beats the cloud record
        await runTransaction(db, async tx => {
            const txSnap = await tx.get(userRef(uid));
            const data   = txSnap.data();
            const updates = { localScoreMigrated: true };
            if (localScore > (data.bestScore || 0)) {
                updates.bestScore = localScore;
            }
            tx.update(userRef(uid), updates);
        });

        console.log(`[DB] Local score ${localScore} migration complete.`);
        const updatedSnap = await getDoc(userRef(uid));
        if (updatedSnap.exists()) {
            const p = updatedSnap.data();
            if ((p.bestScore || 0) > 0) {
                await syncLeaderboardEntry(uid, p.displayName, p.bestScore, p.highestStage || 1);
            }
        }
    } catch (err) {
        console.warn('[DB] Local score migration failed (non-fatal):', err.message);
    }
}

// ── Sync public leaderboard entry ─────────────────────────────────────────────
/**
 * Writes/updates leaderboard/{uid} with non-sensitive public fields only
 * (never email). Keeps users/{uid} private.
 */
export async function syncLeaderboardEntry(uid, displayName, bestScore, highestStage, modeKey = 'classic', bestCoins = null) {
    try {
        const payload = {
            uid,
            displayName:  displayName || 'Space Traveller',
            bestScore:    Math.floor(bestScore || 0),
            highestStage: Math.max(1, Math.floor(highestStage || 1)),
            updatedAt:    serverTimestamp()
        };
        if (modeKey === 'challenge') {
            payload.bestCoins = Math.max(0, Math.floor(bestCoins || 0));
            payload.rankingMetric = 'coins';
            // Replace document cleanly so legacy/stray fields never fail hasOnly() rule checks
            await setDoc(leaderboardRef(uid, modeKey), payload);
            return;
        }
        await setDoc(leaderboardRef(uid, modeKey), payload, { merge: true });
    } catch (err) {
        console.warn('[DB] Leaderboard sync failed (non-fatal):', err.message);
    }
}

/**
 * Writes/updates a mode-separated Time Attack leaderboard entry inside
 * leaderboard_time_attack/{uid}_{120|60} so Moderate (120s) and Hard (60s)
 * rankings never mix and each player has at most one best record per mode.
 */
export async function syncTimeAttackEntry(uid, modeId, data = {}) {
    if (modeId !== 'time_attack_120' && modeId !== 'time_attack_60') return;
    try {
        const suffix = modeId === 'time_attack_60' ? '60' : '120';
        const ref = doc(db, 'leaderboard_time_attack', `${uid}_${suffix}`);
        await setDoc(ref, {
            uid,
            displayName:      data.displayName || 'Space Traveller',
            photoURL:         typeof data.photoURL === 'string' ? data.photoURL : '',
            bestScore:        Math.max(0, Math.floor(data.bestScore || 0)),
            coinsCollected:   Math.max(0, Math.floor(data.coinsCollected || 0)),
            completionStatus: data.completionStatus === 'completed' ? 'completed' : 'failed',
            highestStage:     Math.max(1, Math.min(6, Math.floor(data.highestStage || 1))),
            modeId,
            updatedAt:        serverTimestamp()
        }, { merge: true });
    } catch (err) {
        console.warn('[DB] Time Attack leaderboard sync failed (non-fatal):', err.message);
    }
}

/**
 * Fetches Top N players for a specific Time Attack tier ONLY:
 * 'time_attack_120' (Moderate 120s) or 'time_attack_60' (Hard 60s).
 * Sorted by bestScore descending (tie-breaker: coinsCollected descending).
 */
export async function fetchTimeAttackLeaderboard(modeId = 'time_attack_120', topN = 20) {
    const validMode = modeId === 'time_attack_60' ? 'time_attack_60' : 'time_attack_120';
    const byUid = new Map();
    const consider = (entry) => {
        if (!entry || !entry.uid) return;
        const prev = byUid.get(entry.uid);
        if (
            !prev ||
            (entry.bestScore || 0) > (prev.bestScore || 0) ||
            ((entry.bestScore || 0) === (prev.bestScore || 0) && (entry.coinsCollected || 0) > (prev.coinsCollected || 0))
        ) {
            byUid.set(entry.uid, entry);
        }
    };

    try {
        const q = query(
            leaderboardCol('time_attack'),
            where('modeId', '==', validMode),
            limit(Math.max(topN, 60))
        );
        const snap = await getDocs(q);
        snap.docs.forEach(d => consider({ id: d.id, ...d.data() }));
    } catch (err) {
        console.warn('[DB] leaderboard_time_attack read skipped:', err.message);
    }

    // Also merge from publicProfiles so live rankings update even if firestore.rules lag behind
    try {
        const pSnap = await getDocs(query(publicProfilesCol(), limit(100)));
        const is60 = validMode === 'time_attack_60';
        pSnap.docs.forEach(d => {
            const p = d.data();
            const best = is60 ? p.ta60BestScore : p.ta120BestScore;
            if (typeof best === 'number' && best > 0) {
                consider({
                    id: d.id,
                    uid: p.uid || d.id,
                    displayName: p.displayName || 'Space Traveller',
                    photoURL: p.photoURL || '',
                    bestScore: best,
                    coinsCollected: (is60 ? p.ta60Coins : p.ta120Coins) || 0,
                    completionStatus: (is60 ? p.ta60Status : p.ta120Status) || 'failed',
                    highestStage: (is60 ? p.ta60Stage : p.ta120Stage) || 1,
                    modeId: validMode
                });
            }
        });
    } catch (err) {
        console.warn('[DB] publicProfiles TA merge skipped:', err.message);
    }

    const rows = Array.from(byUid.values());
    rows.sort((a, b) => {
        if ((b.bestScore || 0) !== (a.bestScore || 0)) {
            return (b.bestScore || 0) - (a.bestScore || 0);
        }
        if ((b.coinsCollected || 0) !== (a.coinsCollected || 0)) {
            return (b.coinsCollected || 0) - (a.coinsCollected || 0);
        }
        return (b.highestStage || 1) - (a.highestStage || 1);
    });
    return rows.slice(0, topN);
}

// ── Fetch Top 20 Global Leaderboard (per mode) ────────────────────────────────
/**
 * Fetches Top 20 players for a given mode.
 * - 'classic' / 'time_attack': ordered by bestScore descending
 * - 'challenge': ranked primarily by bestCoins descending (tie-breaker: highestStage, then bestScore).
 *   Backward-compatible: legacy score-only entries without rankingMetric === 'coins'
 *   are kept at the bottom and never misinterpreted as coin totals.
 * modeKey: 'classic' | 'time_attack' | 'challenge'
 */
export async function fetchLeaderboard(topN = 20, modeKey = 'classic') {
    if (modeKey === 'challenge') {
        const byUid = new Map();
        const consider = (entry) => {
            if (!entry || !entry.uid || typeof entry.bestCoins !== 'number') return;
            const prev = byUid.get(entry.uid);
            if (
                !prev ||
                (entry.bestCoins || 0) > (prev.bestCoins || 0) ||
                ((entry.bestCoins || 0) === (prev.bestCoins || 0) && (entry.highestStage || 1) > (prev.highestStage || 1)) ||
                ((entry.bestCoins || 0) === (prev.bestCoins || 0) && (entry.highestStage || 1) === (prev.highestStage || 1) && (entry.bestScore || 0) > (prev.bestScore || 0))
            ) {
                byUid.set(entry.uid, entry);
            }
        };

        try {
            const q = query(leaderboardCol('challenge'), limit(Math.max(topN, 60)));
            const snap = await getDocs(q);
            snap.docs.forEach(d => {
                const row = d.data();
                if (row.rankingMetric === 'coins' && typeof row.bestCoins === 'number') {
                    consider({ id: d.id, ...row });
                }
            });
        } catch (err) {
            console.warn('[DB] leaderboard_challenge read skipped:', err.message);
        }

        // Also merge from publicProfiles so coin-based Challenge rankings work immediately
        try {
            const pSnap = await getDocs(query(publicProfilesCol(), limit(100)));
            pSnap.docs.forEach(d => {
                const p = d.data();
                if (typeof p.challengeBestCoins === 'number') {
                    consider({
                        id: d.id,
                        uid: p.uid || d.id,
                        displayName: p.displayName || 'Space Traveller',
                        photoURL: p.photoURL || '',
                        bestCoins: p.challengeBestCoins,
                        highestStage: p.challengeBestStage || 1,
                        bestScore: p.challengeBestScore || 0,
                        rankingMetric: 'coins'
                    });
                }
            });
        } catch (err) {
            console.warn('[DB] publicProfiles challenge merge skipped:', err.message);
        }

        const rows = Array.from(byUid.values());
        rows.sort((a, b) => {
            if ((b.bestCoins || 0) !== (a.bestCoins || 0)) {
                return (b.bestCoins || 0) - (a.bestCoins || 0);
            }
            if ((b.highestStage || 1) !== (a.highestStage || 1)) {
                return (b.highestStage || 1) - (a.highestStage || 1);
            }
            return (b.bestScore || 0) - (a.bestScore || 0);
        });
        return rows.slice(0, topN);
    }
    const q = query(
        leaderboardCol(modeKey),
        orderBy('bestScore', 'desc'),
        limit(topN)
    );
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

export async function fetchXpLeaderboard(limitCount = 20) {
    const q = query(
        publicProfilesCol(),
        orderBy('totalXP', 'desc'),
        limit(limitCount)
    );
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

// ── Save a completed game run ─────────────────────────────────────────────────
/**
 * Saves the game result atomically.
 * - Writes one document to users/{uid}/gameRuns/{runId}
 * - Atomically updates the summary statistics on the user document
 * Returns { runId, isNewBest } or throws on error.
 *
 * @param {string} uid
 * @param {{ score, coinsCollected, highestStageReached, highestStageName,
 *           survivalTime, stageWiseCoinAnalytics, gameStatus }} runData
 */
export async function saveGameRun(uid, runData) {
    if (USE_TRUSTED_BACKEND) {
        return submitGameRunViaBackend(runData);
    }
    const {
        runId: providedRunId   = null,
        score                  = 0,
        coinsCollected         = 0,
        gemsCollected          = 0,
        netGemsDelta           = 0,
        highestStageReached    = 1,
        highestStageName       = 'CALM SKY',
        survivalTime           = 0,
        stageWiseCoinAnalytics = [],
        gameStatus             = 'completed',
        mode                   = 'classic',
        seedKey                = null,
        worldId                = 'earth',
        maxCombo               = 0,
        nearMissCount          = 0,
        bossesDefeated         = 0,
        collectedArtifactId    = null,
        worldCompleted         = false,
        recordsToLeaderboard   = true,
        energyRemaining        = 0,
        bonusXp                = 0,
        startedAtMs            = null
    } = runData;

    const regCfg = resolveGameConfig(worldId, mode);
    const validated = validateAndNormalizeRunResult(regCfg, {
        score,
        coinsCollected,
        gemsCollected,
        netGemsDelta,
        energyRemaining,
        survivalTime,
        gameStatus,
        nearMissCount,
        maxCombo,
        bossesDefeated,
        bonusXp
    });

    const roundedScore     = validated.score;
    const roundedTime      = validated.durationPlayed;
    const roundedCoins     = validated.coinsCollected;
    const roundedGems      = validated.gemsCollected;
    const roundedGemDelta  = validated.netGemsDelta;
    const roundedCombo     = validated.maxCombo;
    const roundedNearMiss  = validated.nearMissCount;
    const roundedBosses    = validated.bossesDefeated;
    const xpEarned         = validated.xpEarned;

    // Pre-generate or reuse unique runId so creation is atomic & idempotent INSIDE the transaction
    const runDocRef = providedRunId ? doc(runsRef(uid), providedRunId) : doc(runsRef(uid));
    const runId = runDocRef.id;
    const gsRef = gameStatsRef(uid, regCfg.gameId);

    let isNewBest = false;
    let alreadySaved = false;
    let bonusCoinsEarned = 0;
    let nextMissionsState = null;
    let leveledUp = false;
    let newLevel = 1;
    let newlyUnlockedAchievements = [];

    // Atomically write gameRuns/{runId}, gameStats/{gameId}, AND update summary statistics
    // If live firestore.rules haven't been republished with the new optional mode-best fields
    // yet, retry once without those 4 optional fields so player runs, coins, XP & history never fail.
    let leaderProfile = null;
    const _runSaveTx = async (omitNewModeFields = false) => {
        await runTransaction(db, async tx => {
        const [existingRunSnap, txSnap, gsSnap] = await Promise.all([
            tx.get(runDocRef),
            tx.get(userRef(uid)),
            tx.get(gsRef)
        ]);
        if (existingRunSnap.exists()) {
            alreadySaved = true;
            return;
        }
        if (!txSnap.exists()) return;

        const data = txSnap.data();
        const newBest = recordsToLeaderboard ? roundedScore > (data.bestScore || 0) : false;
        isNewBest     = newBest;

        const { today, yesterday } = _getTodayAndYesterday();
        const missionEval = evaluateDailyMissions(
            data.dailyMissions,
            today,
            { coinsCollected: roundedCoins, survivalTime: roundedTime }
        );
        nextMissionsState = missionEval.nextMissionsState;
        const weeklyEval = evaluateWeeklyMissions(
            data.weeklyMissions,
            getIsoWeekKey(),
            { coinsCollected: roundedCoins, nearMissCount: roundedNearMiss }
        );

        const nextBestScore    = newBest ? roundedScore : (data.bestScore || 0);
        const baseTotalCoins   = (data.totalCoins || 0) + roundedCoins + missionEval.bonusCoinsEarned + weeklyEval.bonusCoinsEarned;
        const baseTotalGems    = Math.max(0, (data.totalGems || 0) + roundedGemDelta + weeklyEval.bonusGemsEarned);
        const nextHighestStage = highestStageReached > (data.highestStage || 0)
            ? highestStageReached
            : (data.highestStage || 1);

        // ── Daily Streak calculation ──
        let nextStreak = data.currentStreak || 0;
        if (data.lastPlayedDate === today) {
            nextStreak = Math.max(1, nextStreak);
        } else if (data.lastPlayedDate === yesterday) {
            nextStreak = nextStreak + 1;
        } else {
            nextStreak = 1;
        }
        const nextBestStreak = Math.max(data.bestStreak || 0, nextStreak);

        // ── XP & Level ──
        const prevLevel = getLevelFromXp(data.xp || 0).level;
        const nextXp = (data.xp || 0) + xpEarned;
        newLevel = getLevelFromXp(nextXp).level;
        leveledUp = newLevel > prevLevel;

        // ── Achievements ──
        const nextNearMissTotal = (data.totalNearMisses || 0) + roundedNearMiss;
        const nextBestCombo = Math.max(data.bestCombo || 0, roundedCombo);
        const nextBossTotal = (data.bossesDefeated || 0) + roundedBosses;
        const achEval = evaluateAchievements(
            data.unlockedAchievements,
            {
                totalGames: (data.totalGames || 0) + 1,
                bestScore: nextBestScore,
                totalCoins: baseTotalCoins,
                bestCombo: nextBestCombo,
                totalNearMisses: nextNearMissTotal,
                bossesDefeated: nextBossTotal,
                bestStreak: nextBestStreak
            },
            {
                score: roundedScore,
                survivalTime: roundedTime,
                maxCombo: roundedCombo,
                bossesDefeated: roundedBosses,
                worldId,
                mode
            }
        );
        newlyUnlockedAchievements = achEval.newlyUnlocked;

        const nextTotalCoins = baseTotalCoins + achEval.bonusCoins;
        const nextTotalGems  = baseTotalGems + achEval.bonusGems;
        bonusCoinsEarned = missionEval.bonusCoinsEarned + weeklyEval.bonusCoinsEarned + achEval.bonusCoins;

        const nextUnlockedWorlds = computeUnlockedWorlds(nextBestScore, nextTotalCoins, data.unlockedWorlds);
        const nextArtifacts = new Set(Array.isArray(data.collectedArtifacts) ? data.collectedArtifacts : []);
        if (collectedArtifactId) nextArtifacts.add(worldId);
        const nextCompletedWorlds = new Set(Array.isArray(data.completedWorlds) ? data.completedWorlds : []);
        if (worldCompleted) nextCompletedWorlds.add(worldId);

        const isCompleted = validated.completionStatus === 'completed';
        const updates = {
            previousScore:        roundedScore,
            totalGames:           (data.totalGames     || 0) + 1,
            totalCompletions:     (data.totalCompletions || 0) + (isCompleted ? 1 : 0),
            totalCoins:           nextTotalCoins,
            totalGems:            nextTotalGems,
            totalSurvivalTime:    (data.totalSurvivalTime || 0) + roundedTime,
            lastPlayedAt:         serverTimestamp(),
            currentStreak:        nextStreak,
            bestStreak:           nextBestStreak,
            lastPlayedDate:       today,
            unlockedWorlds:       nextUnlockedWorlds,
            dailyMissions:        nextMissionsState,
            weeklyMissions:       weeklyEval.nextWeeklyState,
            xp:                   nextXp,
            level:                newLevel,
            unlockedAchievements: achEval.unlockedAchievements,
            collectedArtifacts:   Array.from(nextArtifacts),
            completedWorlds:      Array.from(nextCompletedWorlds),
            totalNearMisses:      nextNearMissTotal,
            bestCombo:            nextBestCombo,
            bossesDefeated:       nextBossTotal
        };

        if (newBest) {
            updates.bestScore = roundedScore;
        }
        if (highestStageReached > (data.highestStage || 0)) {
            updates.highestStage = highestStageReached;
        }

        // Mode-specific leaderboard bests (Time Attack & Challenge never mix with Classic)
        const isTimeAttack = mode === 'time_attack_60' || mode === 'time_attack_120';
        const isChallenge  = mode === 'challenge';
        const isDailySeed  = mode === 'daily_seed' && Boolean(seedKey);
        let modeLbKey = 'classic';
        let modeBest  = nextBestScore;
        let modeBestCoins = null;
        let modeBestStage = nextHighestStage;
        let shouldSyncModeLb = true;
        if (isTimeAttack) {
            modeLbKey = 'time_attack';
            const prevTA = data.bestTimeAttackScore || 0;
            if (roundedScore > prevTA) updates.bestTimeAttackScore = roundedScore;
            const tierField = mode === 'time_attack_60' ? 'bestTimeAttack60Score' : 'bestTimeAttack120Score';
            const prevTierBest = data[tierField] || 0;
            if (roundedScore >= prevTierBest) {
                modeBest = roundedScore;
                updates[tierField] = roundedScore;
                shouldSyncModeLb = true;
            } else {
                modeBest = prevTierBest;
                shouldSyncModeLb = false;
            }
        } else if (isChallenge) {
            modeLbKey = 'challenge';
            const prevChScore = data.bestChallengeScore || 0;
            const hasPrevCoinRecord = typeof data.bestChallengeCoins === 'number';
            const prevChCoins = hasPrevCoinRecord ? data.bestChallengeCoins : -1;
            const prevChStage = data.bestChallengeStage || 0;
            const runStage = Math.max(1, highestStageReached);
            // Primary rank: COINS collected; Tie-breaker: Challenge stage progression, then score
            const isBetterChallengeRun =
                !hasPrevCoinRecord ||
                roundedCoins > prevChCoins ||
                (roundedCoins === prevChCoins && runStage > prevChStage) ||
                (roundedCoins === prevChCoins && runStage === prevChStage && roundedScore > prevChScore);

            if (isBetterChallengeRun) {
                modeBestCoins = roundedCoins;
                modeBestStage = runStage;
                modeBest = roundedScore;
                updates.bestChallengeCoins = roundedCoins;
                updates.bestChallengeStage = runStage;
            } else {
                modeBestCoins = prevChCoins;
                modeBestStage = Math.max(1, prevChStage);
                modeBest = prevChScore;
                shouldSyncModeLb = false;
            }
            if (roundedScore > prevChScore) updates.bestChallengeScore = roundedScore;
        } else if (isDailySeed) {
            const prevSeedBest = data.bestDailySeedDate === seedKey ? (data.bestDailySeedScore || 0) : 0;
            modeBest = roundedScore > prevSeedBest ? roundedScore : prevSeedBest;
            updates.bestDailySeedDate = seedKey;
            updates.bestDailySeedScore = modeBest;
        }

        tx.set(runDocRef, {
            runId,
            userId:              uid,
            gameId:              regCfg.gameId,
            worldId:             regCfg.worldId,
            gameMode:            regCfg.gameMode,
            difficulty:          regCfg.difficulty,
            score:               roundedScore,
            coinsCollected:      roundedCoins,
            gemsCollected:       roundedGems,
            xpEarned,
            energyRemaining:     validated.energyRemaining,
            durationPlayed:      roundedTime,
            completionStatus:    validated.completionStatus,
            performanceRating:   validated.performanceRating,
            rulesetVersion:      regCfg.rulesetVersion || CURRENT_RULESET_VERSION,
            startedAt:           startedAtMs ? new Date(startedAtMs) : serverTimestamp(),
            completedAt:         serverTimestamp(),
            createdAt:           serverTimestamp(),
            highestStageReached,
            highestStageName,
            survivalTime:        roundedTime,
            stageWiseCoinAnalytics,
            gameStatus:          validated.completionStatus,
            mode,
            maxCombo:            roundedCombo,
            nearMissCount:       roundedNearMiss,
            bossesDefeated:      roundedBosses,
            playedAt:            serverTimestamp()
        });

        // Update game-wise statistics: users/{uid}/gameStats/{gameId}
        const prevGs = gsSnap.exists() ? gsSnap.data() : {};
        const rankOrder = { C: 1, B: 2, A: 3, S: 4 };
        const prevBestRating = prevGs.bestPerformanceRating || 'C';
        const nextBestRating = (rankOrder[validated.performanceRating] || 1) >= (rankOrder[prevBestRating] || 1)
            ? validated.performanceRating
            : prevBestRating;
        const prevBestTime = prevGs.bestCompletionTime || 0;
        const nextBestTime = isCompleted
            ? (prevBestTime === 0 ? roundedTime : Math.min(prevBestTime, roundedTime))
            : prevBestTime;

        tx.set(gsRef, {
            gameId:                regCfg.gameId,
            worldId:               regCfg.worldId,
            gameMode:              regCfg.gameMode,
            difficulty:            regCfg.difficulty,
            totalAttempts:         (prevGs.totalAttempts || 0) + 1,
            totalCompletions:      (prevGs.totalCompletions || 0) + (isCompleted ? 1 : 0),
            totalFailures:         (prevGs.totalFailures || 0) + (isCompleted ? 0 : 1),
            bestScore:             Math.max(prevGs.bestScore || 0, roundedScore),
            totalScore:            (prevGs.totalScore || 0) + roundedScore,
            highestXP:             Math.max(prevGs.highestXP || 0, xpEarned),
            totalCoinsCollected:   (prevGs.totalCoinsCollected || 0) + roundedCoins,
            bestCompletionTime:    nextBestTime,
            bestPerformanceRating: nextBestRating,
            lastPlayedAt:          serverTimestamp()
        }, { merge: true });

        if (omitNewModeFields) {
            delete updates.bestChallengeCoins;
            delete updates.bestChallengeStage;
            delete updates.bestTimeAttack120Score;
            delete updates.bestTimeAttack60Score;
        }
        tx.update(userRef(uid), updates);

        if (recordsToLeaderboard || isTimeAttack || isChallenge || isDailySeed) {
            leaderProfile = {
                displayName:      data.displayName || 'Space Traveller',
                photoURL:         typeof data.photoURL === 'string' ? data.photoURL : '',
                bestScore:        modeBest,
                bestCoins:        modeBestCoins,
                coinsCollected:   roundedCoins,
                completionStatus: validated.completionStatus,
                highestStage:     isChallenge ? modeBestStage : ((isTimeAttack || isDailySeed) ? Math.max(1, highestStageReached) : nextHighestStage),
                modeKey:          modeLbKey,
                taModeId:         isTimeAttack ? mode : null,
                shouldSyncLb:     (isChallenge || isTimeAttack) ? shouldSyncModeLb : true,
                isDailySeed,
                seedKey,
                classicBest:      nextBestScore,
                classicStage:     nextHighestStage,
                level:            newLevel
            };
        }
        });
    };

    try {
        await _runSaveTx(false);
    } catch (txErr) {
        const isPermDenied = txErr?.code === 'permission-denied'
            || /missing or insufficient permissions/i.test(txErr?.message || '');
        if (!isPermDenied) throw txErr;
        console.warn('[DB] Primary save rejected by Firestore rules; retrying without new optional mode fields. Publish updated firestore.rules in Firebase Console to enable full coin/tier tracking.');
        await _runSaveTx(true);
    }

    // Sync public leaderboard entry (non-sensitive fields only)
    if (leaderProfile) {
        if (leaderProfile.isDailySeed) {
            await syncDailySeedEntry(
                uid,
                leaderProfile.displayName,
                leaderProfile.bestScore,
                leaderProfile.highestStage,
                leaderProfile.seedKey
            );
        } else if (leaderProfile.taModeId) {
            if (leaderProfile.shouldSyncLb !== false) {
                await syncTimeAttackEntry(uid, leaderProfile.taModeId, {
                    displayName:      leaderProfile.displayName,
                    photoURL:         leaderProfile.photoURL,
                    bestScore:        leaderProfile.bestScore,
                    coinsCollected:   leaderProfile.coinsCollected,
                    completionStatus: leaderProfile.completionStatus,
                    highestStage:     leaderProfile.highestStage
                });
            }
        } else if (leaderProfile.shouldSyncLb !== false) {
            await syncLeaderboardEntry(
                uid,
                leaderProfile.displayName,
                leaderProfile.bestScore,
                leaderProfile.highestStage,
                leaderProfile.modeKey,
                leaderProfile.bestCoins
            );
        }
        await syncFriendProfile(uid, {
            displayName: leaderProfile.displayName,
            bestScore: leaderProfile.classicBest,
            highestStage: leaderProfile.classicStage,
            level: leaderProfile.level
        });
    }

    // Also sync publicProfiles/{uid} with latest gameScores[gameId] for comparable Friends Leaderboard
    try {
        const latestProfileSnap = await getDoc(userRef(uid));
        if (latestProfileSnap.exists()) {
            await syncPublicProfile(uid, latestProfileSnap.data(), {
                gameId: regCfg.gameId,
                mode,
                score: roundedScore,
                coinsCollected: roundedCoins,
                highestStage: highestStageReached,
                completionStatus: validated.completionStatus,
                xpEarned,
                performanceRating: validated.performanceRating
            });
        }
    } catch (e) {
        console.warn('[DB] publicProfiles post-run sync skipped:', e.message);
    }

    // Contribute bounded coins to Global Community Challenge (non-fatal)
    await contributeToCommunityGoal(roundedCoins, runId, uid);

    return {
        runId,
        alreadySaved,
        gameId: regCfg.gameId,
        performanceRating: validated.performanceRating,
        isNewBest,
        bonusCoinsEarned,
        nextMissionsState,
        xpEarned,
        leveledUp,
        newLevel,
        newlyUnlockedAchievements
    };
}

// ── Fetch Game-Wise Stats (users/{uid}/gameStats) ─────────────────────────────
export async function fetchGameStats(uid, gameId = null) {
    if (gameId) {
        const snap = await getDoc(gameStatsRef(uid, gameId));
        return snap.exists() ? snap.data() : null;
    }
    const snap = await getDocs(gameStatsCol(uid));
    return snap.docs.map(d => d.data());
}

export async function fetchFilteredGameRuns(uid, gameId, maxRows = 12) {
    const q = query(
        runsRef(uid),
        where('gameId', '==', gameId),
        orderBy('playedAt', 'desc'),
        limit(maxRows)
    );
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

// ── Claim 7-Day Daily Reward (idempotent per local YYYY-MM-DD) ────────────────
export async function claimDailyReward(uid) {
    if (USE_TRUSTED_BACKEND) {
        const res = await claimDailyRewardViaBackend();
        if (res?.alreadyClaimed || !res?.claimed) {
            throw new Error('Already claimed today');
        }
        return {
            claimedDay: res.streakDay,
            reward: res.reward,
            totalCoins: res.totalCoins,
            totalGems: res.totalGems,
            dailyRewardState: res.dailyRewardState
        };
    }
    return runTransaction(db, async tx => {
        const snap = await tx.get(userRef(uid));
        if (!snap.exists()) throw new Error('Profile not found');

        const data = snap.data();
        const { today, yesterday } = _getTodayAndYesterday();
        const state = normalizeDailyRewardState(data.dailyRewardState, today, yesterday);

        if (state.claimedToday) {
            throw new Error('Already claimed today');
        }

        const nextTotalCoins = (data.totalCoins || 0) + state.reward.coins;
        const nextTotalGems  = (data.totalGems || 0) + state.reward.gems;
        const nextRewardState = {
            streakDay: state.nextDay,
            lastClaimDate: today
        };

        tx.update(userRef(uid), {
            totalCoins: nextTotalCoins,
            totalGems: nextTotalGems,
            dailyRewardState: nextRewardState
        });

        return {
            claimedDay: state.nextDay,
            reward: state.reward,
            totalCoins: nextTotalCoins,
            totalGems: nextTotalGems,
            dailyRewardState: nextRewardState
        };
    });
}

// ── Unlock & equip Character Ability (Armory) ─────────────────────────────────
export async function unlockAndEquipAbility(uid, abilityId, cost) {
    if (USE_TRUSTED_BACKEND) {
        const res = await unlockAbilityViaBackend(abilityId);
        return {
            totalCoins: res.totalCoins,
            unlockedAbilities: res.unlockedAbilities,
            selectedAbility: res.abilityId
        };
    }
    return runTransaction(db, async tx => {
        const snap = await tx.get(userRef(uid));
        if (!snap.exists()) throw new Error('Profile not found');

        const data = snap.data();
        const unlocked = new Set(Array.isArray(data.unlockedAbilities) ? data.unlockedAbilities : ['dash']);
        let totalCoins = data.totalCoins || 0;

        if (!unlocked.has(abilityId)) {
            if (totalCoins < cost) throw new Error('Not enough coins');
            totalCoins -= cost;
            unlocked.add(abilityId);
        }

        const nextUnlocked = Array.from(unlocked);
        tx.update(userRef(uid), {
            totalCoins,
            unlockedAbilities: nextUnlocked,
            selectedAbility: abilityId
        });

        return { totalCoins, unlockedAbilities: nextUnlocked, selectedAbility: abilityId };
    });
}

export async function equipAbility(uid, abilityId) {
    if (USE_TRUSTED_BACKEND) {
        return updateProfileViaBackend({ selectedAbility: abilityId });
    }
    await updateDoc(userRef(uid), { selectedAbility: abilityId });
}

// ── Phase 3 & Friends System: Public Profiles, Requests, Friendships ────────
export async function syncPublicProfile(uid, profile = {}, latestGameScore = null) {
    try {
        const friendId = profile.friendId || generateFriendCode(uid, profile.displayName);
        const pubRef = publicProfileRef(uid);
        const existingSnap = await getDoc(pubRef);
        const existing = existingSnap.exists() ? existingSnap.data() : {};
        const prevScores = (existing.gameScores && typeof existing.gameScores === 'object') ? { ...existing.gameScores } : {};

        if (latestGameScore?.gameId) {
            const cur = prevScores[latestGameScore.gameId];
            if (!cur || latestGameScore.score >= (cur.score || 0)) {
                prevScores[latestGameScore.gameId] = {
                    score: latestGameScore.score,
                    xpEarned: latestGameScore.xpEarned || 0,
                    performanceRating: latestGameScore.performanceRating || 'C',
                    updatedAt: Date.now()
                };
            }
        }

        const updatePayload = {
            uid,
            displayName: (profile.displayName || 'Space Traveller').slice(0, 32),
            photoURL: profile.photoURL || '',
            friendId,
            currentLevel: Math.max(1, Math.floor(profile.level || getLevelFromXp(profile.xp || 0).level || 1)),
            totalXP: Math.max(0, Math.floor(profile.xp || 0)),
            totalGames: Math.max(0, Math.floor(profile.totalGames || 0)),
            totalCompletions: Math.max(0, Math.floor(profile.totalCompletions || 0)),
            favouriteWorld: profile.selectedWorld || 'earth',
            bestClassicScore: Math.max(0, Math.floor(profile.bestScore || 0)),
            bestTimeAttackScore: Math.max(0, Math.floor(profile.bestTimeAttackScore || 0)),
            achievements: Array.isArray(profile.unlockedAchievements) ? profile.unlockedAchievements : [],
            gameScores: prevScores,
            lastActiveAt: serverTimestamp(),
            updatedAt: serverTimestamp()
        };

        // Store Challenge coin-based & Time Attack 120s/60s separate bests on publicProfiles
        // (already allowed by live firestore.rules, no email stored)
        if (latestGameScore?.mode === 'challenge') {
            const runCoins = Math.max(0, Math.floor(latestGameScore.coinsCollected || 0));
            const runStage = Math.max(1, Math.floor(latestGameScore.highestStage || 1));
            const runScore = Math.max(0, Math.floor(latestGameScore.score || 0));
            const hasPrev = typeof existing.challengeBestCoins === 'number';
            const prevCoins = hasPrev ? existing.challengeBestCoins : -1;
            const prevStage = existing.challengeBestStage || 0;
            const prevScore = existing.challengeBestScore || 0;
            if (
                !hasPrev ||
                runCoins > prevCoins ||
                (runCoins === prevCoins && runStage > prevStage) ||
                (runCoins === prevCoins && runStage === prevStage && runScore > prevScore)
            ) {
                updatePayload.challengeBestCoins = runCoins;
                updatePayload.challengeBestStage = runStage;
                updatePayload.challengeBestScore = runScore;
            }
        } else if (latestGameScore?.mode === 'time_attack_120') {
            const runScore = Math.max(0, Math.floor(latestGameScore.score || 0));
            if (runScore >= (existing.ta120BestScore || 0)) {
                updatePayload.ta120BestScore = runScore;
                updatePayload.ta120Coins = Math.max(0, Math.floor(latestGameScore.coinsCollected || 0));
                updatePayload.ta120Status = latestGameScore.completionStatus === 'completed' ? 'completed' : 'failed';
                updatePayload.ta120Stage = Math.max(1, Math.floor(latestGameScore.highestStage || 1));
            }
        } else if (latestGameScore?.mode === 'time_attack_60') {
            const runScore = Math.max(0, Math.floor(latestGameScore.score || 0));
            if (runScore >= (existing.ta60BestScore || 0)) {
                updatePayload.ta60BestScore = runScore;
                updatePayload.ta60Coins = Math.max(0, Math.floor(latestGameScore.coinsCollected || 0));
                updatePayload.ta60Status = latestGameScore.completionStatus === 'completed' ? 'completed' : 'failed';
                updatePayload.ta60Stage = Math.max(1, Math.floor(latestGameScore.highestStage || 1));
            }
        }

        await setDoc(pubRef, updatePayload, { merge: true });
    } catch (err) {
        console.warn('[DB] syncPublicProfile failed (non-fatal):', err.message);
    }
}

// In-memory client-side spam throttle (complements server/rules checks)
const _friendLookupTimestamps = [];
const _friendRequestTimestamps = [];

function _enforceRateWindow(arr, maxCount, windowMs, msg) {
    const now = Date.now();
    while (arr.length && (now - arr[0]) > windowMs) arr.shift();
    if (arr.length >= maxCount) throw new Error(msg);
    arr.push(now);
}

export async function findPlayerByFriendId(rawFriendId) {
    if (USE_TRUSTED_BACKEND) {
        return lookupFriendByCodeViaBackend(rawFriendId);
    }
    const code = normalizeFriendCode(rawFriendId);
    if (!code || code.length < 5 || !/^SS-[A-Z0-9]{4,10}$/.test(code)) {
        throw new Error('Invalid Friend ID. Example: SS-ANJALI82');
    }
    _enforceRateWindow(_friendLookupTimestamps, 10, 60_000, 'Too many searches. Please wait a moment.');

    const q = query(publicProfilesCol(), where('friendId', '==', code), limit(1));
    const snap = await getDocs(q);
    if (!snap.empty) {
        return snap.docs[0].data();
    }

    // Legacy fallback in case target hasn't opened dashboard since update
    const qLegacy = query(friendProfilesCol(), where('friendCode', '==', code), limit(1));
    const legacySnap = await getDocs(qLegacy);
    if (!legacySnap.empty) {
        const d = legacySnap.docs[0].data();
        return {
            uid: d.uid,
            displayName: d.displayName,
            photoURL: '',
            friendId: d.friendCode,
            currentLevel: d.level || 1,
            bestClassicScore: d.bestScore || 0
        };
    }

    throw new Error('No player found with this Friend ID.');
}

export async function sendFriendRequest(senderProfile, receiverPublic) {
    if (USE_TRUSTED_BACKEND) {
        return sendFriendRequestViaBackend(receiverPublic?.uid);
    }
    const senderUid = senderProfile.uid;
    const receiverUid = receiverPublic.uid;
    if (!senderUid || !receiverUid) throw new Error('Invalid player account.');
    if (senderUid === receiverUid) throw new Error('You cannot send a friend request to yourself.');
    _enforceRateWindow(_friendRequestTimestamps, 10, 60 * 60_000, 'Friend request limit reached. Please try again later.');

    // Check if already friends
    const fId = getFriendshipId(senderUid, receiverUid);
    const fSnap = await getDoc(friendshipRef(fId));
    if (fSnap.exists()) {
        throw new Error('You are already friends with this player.');
    }

    // Check if request already sent (or recently declined)
    const reqId = getFriendRequestId(senderUid, receiverUid);
    const reqSnap = await getDoc(friendRequestRef(reqId));
    if (reqSnap.exists()) {
        const rd = reqSnap.data();
        if (rd.status === 'pending') {
            throw new Error('Request already pending.');
        }
        if (rd.status === 'declined') {
            const updMs = rd.updatedAt?.toMillis?.() || 0;
            if (updMs && (Date.now() - updMs) < 24 * 60 * 60 * 1000) {
                throw new Error('Please wait 24 hours before re-sending a declined request.');
            }
        }
    }

    // Check if reverse request was already received from them
    const revId = getFriendRequestId(receiverUid, senderUid);
    const revSnap = await getDoc(friendRequestRef(revId));
    if (revSnap.exists() && revSnap.data().status === 'pending') {
        throw new Error('This player already sent you a request! Check Received Requests.');
    }

    await setDoc(friendRequestRef(reqId), {
        requestId: reqId,
        senderUid,
        receiverUid,
        senderName: (senderProfile.displayName || 'Space Traveller').slice(0, 32),
        senderPhoto: senderProfile.photoURL || '',
        senderFriendId: senderProfile.friendId || generateFriendCode(senderUid, senderProfile.displayName),
        receiverName: (receiverPublic.displayName || 'Space Traveller').slice(0, 32),
        receiverPhoto: receiverPublic.photoURL || '',
        receiverFriendId: receiverPublic.friendId || '',
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
    });
}

export async function fetchFriendRequests(uid) {
    const [recvSnap, sentSnap] = await Promise.all([
        getDocs(query(friendRequestsCol(), where('receiverUid', '==', uid))),
        getDocs(query(friendRequestsCol(), where('senderUid', '==', uid)))
    ]);
    const received = recvSnap.docs.map(d => d.data()).filter(r => r.status === 'pending');
    const sent = sentSnap.docs.map(d => d.data());
    return { received, sent };
}

export async function acceptFriendRequest(req, actorUid = null) {
    if (USE_TRUSTED_BACKEND) {
        return acceptFriendRequestViaBackend(req?.requestId);
    }
    if (!req?.requestId || !req?.senderUid || !req?.receiverUid) {
        throw new Error('Invalid friend request.');
    }
    if (actorUid && actorUid !== req.receiverUid) {
        throw new Error('Only the intended receiver can accept this request.');
    }
    const friendshipId = getFriendshipId(req.senderUid, req.receiverUid);
    const [userA, userB] = [String(req.senderUid), String(req.receiverUid)].sort();
    const reqRef = friendRequestRef(req.requestId);
    const fRef = friendshipRef(friendshipId);

    // Atomic transaction guarantees request status and friendship record never drift
    await runTransaction(db, async (tx) => {
        const reqSnap = await tx.get(reqRef);
        if (!reqSnap.exists()) throw new Error('Friend request no longer exists.');
        const rd = reqSnap.data();
        if (rd.status !== 'pending') throw new Error('This friend request is no longer pending.');
        if (actorUid && rd.receiverUid !== actorUid) {
            throw new Error('Only the intended receiver can accept this request.');
        }
        tx.update(reqRef, {
            status: 'accepted',
            updatedAt: serverTimestamp()
        });
        tx.set(fRef, {
            friendshipId,
            userA,
            userB,
            users: [userA, userB],
            requestId: req.requestId,
            status: 'accepted',
            createdAt: serverTimestamp()
        });
    });
}

export async function declineFriendRequest(requestId) {
    if (USE_TRUSTED_BACKEND) {
        return declineFriendRequestViaBackend(requestId);
    }
    await updateDoc(friendRequestRef(requestId), {
        status: 'declined',
        updatedAt: serverTimestamp()
    });
}

export async function cancelFriendRequest(requestId) {
    if (USE_TRUSTED_BACKEND) {
        return cancelFriendRequestViaBackend(requestId);
    }
    await deleteDoc(friendRequestRef(requestId));
}

export async function fetchMyFriends(uid) {
    const snap = await getDocs(query(friendshipsCol(), where('users', 'array-contains', uid)));
    const friendUids = snap.docs
        .map(d => d.data())
        .filter(f => f.status === 'accepted')
        .map(f => (f.userA === uid ? f.userB : f.userA));

    if (!friendUids.length) return [];
    const profileDocs = await Promise.all(friendUids.map(id => getDoc(publicProfileRef(id))));
    return profileDocs.filter(d => d.exists()).map(d => d.data());
}

export async function removeFriend(uid, partnerUid) {
    if (USE_TRUSTED_BACKEND) {
        return removeFriendViaBackend(partnerUid);
    }
    const fId = getFriendshipId(uid, partnerUid);
    await deleteDoc(friendshipRef(fId));
}

export async function fetchComparableFriendsLeaderboard(uid, gameId) {
    const friends = await fetchMyFriends(uid);
    const selfSnap = await getDoc(publicProfileRef(uid));
    const allProfiles = [...friends];
    if (selfSnap.exists()) allProfiles.push(selfSnap.data());

    const rows = [];
    for (const p of allProfiles) {
        const rec = p.gameScores?.[gameId];
        if (!rec) continue;
        rows.push({
            uid: p.uid,
            displayName: p.displayName || 'Space Traveller',
            photoURL: p.photoURL || '',
            friendId: p.friendId || '',
            score: rec.score || 0,
            xpEarned: rec.xpEarned || 0,
            performanceRating: rec.performanceRating || 'C',
            isSelf: p.uid === uid
        });
    }
    rows.sort((a, b) => b.score - a.score);
    return rows;
}

export async function syncFriendProfile(uid, { displayName, bestScore, highestStage, level }) {
    try {
        const friendCode = generateFriendCode(uid);
        await setDoc(friendProfileRef(uid), {
            uid,
            displayName: (displayName || 'Space Traveller').slice(0, 32),
            friendCode,
            bestScore: Math.max(0, Math.floor(bestScore || 0)),
            highestStage: Math.max(1, Math.min(5, Math.floor(highestStage || 1))),
            level: Math.max(1, Math.floor(level || 1)),
            updatedAt: serverTimestamp()
        }, { merge: true });
    } catch (err) {
        console.warn('[DB] syncFriendProfile failed (non-fatal):', err.message);
    }
}

export async function addFriendByCode(uid, rawCode) {
    const code = normalizeFriendCode(rawCode);
    if (!code || code.length < 5) throw new Error('Enter a valid Friend Code (e.g. SS-ABC123)');

    const q = query(friendProfilesCol(), where('friendCode', '==', code), limit(1));
    const snap = await getDocs(q);
    if (snap.empty) {
        throw new Error('No player found with that Friend Code.');
    }

    const target = snap.docs[0].data();
    if (target.uid === uid) {
        throw new Error('You cannot add yourself as a friend.');
    }

    await runTransaction(db, async tx => {
        const uSnap = await tx.get(userRef(uid));
        if (!uSnap.exists()) throw new Error('Profile not found');
        const current = Array.isArray(uSnap.data().friends) ? uSnap.data().friends : [];
        if (current.includes(target.uid)) return;
        if (current.length >= 50) throw new Error('Friend list limit (50) reached.');
        tx.update(userRef(uid), { friends: [...current, target.uid] });
    });

    return target;
}

export async function fetchFriendsLeaderboard(uid, friendUids = []) {
    const ids = Array.from(new Set([uid, ...(Array.isArray(friendUids) ? friendUids : [])])).filter(Boolean);
    const docs = await Promise.all(ids.map(id => getDoc(friendProfileRef(id))));
    const list = docs.filter(d => d.exists()).map(d => d.data());
    list.sort((a, b) => (b.bestScore || 0) - (a.bestScore || 0));
    return list;
}

export async function syncDailySeedEntry(uid, displayName, bestScore, highestStage, seedKey) {
    try {
        await setDoc(dailySeedRef(seedKey, uid), {
            uid,
            displayName: (displayName || 'Space Traveller').slice(0, 32),
            bestScore: Math.max(0, Math.floor(bestScore || 0)),
            highestStage: Math.max(1, Math.min(5, Math.floor(highestStage || 1))),
            seedKey,
            updatedAt: serverTimestamp()
        }, { merge: true });
    } catch (err) {
        console.warn('[DB] Daily Seed sync failed (non-fatal):', err.message);
    }
}

export async function fetchDailySeedLeaderboard(seedKey, topN = 20) {
    const q = query(
        dailySeedCol(),
        where('seedKey', '==', seedKey),
        orderBy('bestScore', 'desc'),
        limit(topN)
    );
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

export async function fetchCommunityGoal() {
    try {
        const snap = await getDoc(communityRef());
        if (!snap.exists()) {
            return { totalCoins: 0, totalRuns: 0, targetCoins: 25000 };
        }
        const d = snap.data();
        return {
            totalCoins: d.totalCoins || 0,
            totalRuns: d.totalRuns || 0,
            targetCoins: 25000
        };
    } catch (err) {
        console.warn('[DB] Community goal fetch failed:', err.message);
        return { totalCoins: 0, totalRuns: 0, targetCoins: 25000 };
    }
}

export async function contributeToCommunityGoal(coinsEarned, runId = null, uid = null) {
    const bounded = Math.max(0, Math.min(500, Math.floor(coinsEarned || 0)));
    try {
        await runTransaction(db, async (tx) => {
            const cRef = communityRef();
            const contribRef = (runId && uid)
                ? doc(db, 'community', 'cosmic_surge_s1', 'contributions', `${uid}_${runId}`)
                : null;
            const [snap, contribSnap] = await Promise.all([
                tx.get(cRef),
                contribRef ? tx.get(contribRef) : Promise.resolve(null)
            ]);
            if (contribSnap && contribSnap.exists()) return; // duplicate run guard
            if (contribRef) {
                tx.set(contribRef, { uid, runId, coinsContributed: bounded, createdAt: serverTimestamp() });
            }
            if (!snap.exists()) {
                tx.set(cRef, { totalCoins: bounded, totalRuns: 1, updatedAt: serverTimestamp() });
            } else {
                tx.update(cRef, {
                    totalCoins: (snap.data().totalCoins || 0) + bounded,
                    totalRuns: (snap.data().totalRuns || 0) + 1,
                    updatedAt: serverTimestamp()
                });
            }
        });
    } catch (err) {
        console.warn('[DB] Community contribution skipped:', err.message);
    }
}

// ── Save selected world ───────────────────────────────────────────────────────
export async function saveSelectedWorld(uid, worldId) {
    if (USE_TRUSTED_BACKEND) {
        return updateProfileViaBackend({ selectedWorld: worldId });
    }
    try {
        await updateDoc(userRef(uid), { selectedWorld: worldId });
    } catch (err) {
        console.warn('[DB] Failed to save selectedWorld (non-fatal):', err.message);
    }
}

// ── Unlock & equip Stickman skin (Armory) ─────────────────────────────────────
export async function unlockAndEquipSkin(uid, skinId, cost) {
    if (USE_TRUSTED_BACKEND) {
        const res = await unlockSkinViaBackend(skinId);
        return {
            totalCoins: res.totalCoins,
            unlockedSkins: res.unlockedSkins,
            selectedSkin: res.skinId
        };
    }
    return runTransaction(db, async tx => {
        const snap = await tx.get(userRef(uid));
        if (!snap.exists()) throw new Error('Profile not found');

        const data = snap.data();
        const unlocked = new Set(Array.isArray(data.unlockedSkins) ? data.unlockedSkins : ['cyan']);
        let totalCoins = data.totalCoins || 0;

        if (!unlocked.has(skinId)) {
            if (totalCoins < cost) {
                throw new Error('Not enough coins');
            }
            totalCoins -= cost;
            unlocked.add(skinId);
        }

        const nextUnlocked = Array.from(unlocked);
        tx.update(userRef(uid), {
            totalCoins,
            unlockedSkins: nextUnlocked,
            selectedSkin: skinId
        });

        return { totalCoins, unlockedSkins: nextUnlocked, selectedSkin: skinId };
    });
}

export async function equipSkin(uid, skinId) {
    if (USE_TRUSTED_BACKEND) {
        return updateProfileViaBackend({ selectedSkin: skinId });
    }
    await updateDoc(userRef(uid), { selectedSkin: skinId });
}

// ── Update custom Gamer Tag / Display Name ────────────────────────────────────
export async function updatePlayerDisplayName(uid, newName) {
    if (USE_TRUSTED_BACKEND) {
        return updateProfileViaBackend({ displayName: newName });
    }
    await updateDoc(userRef(uid), { displayName: newName });
    for (const modeKey of ['classic', 'time_attack', 'challenge']) {
        const ref = leaderboardRef(uid, modeKey);
        const lbSnap = await getDoc(ref);
        if (lbSnap.exists()) {
            await updateDoc(ref, {
                displayName: newName,
                updatedAt: serverTimestamp()
            });
        }
    }
}

// ── Fetch recent game runs ────────────────────────────────────────────────────
/**
 * Returns the most recent `pageSize` game runs for `uid`, sorted newest first.
 * Pass `afterDoc` to paginate (get the next page).
 */
export async function fetchRecentRuns(uid, pageSize = 10, afterDoc = null) {
    let q = query(
        runsRef(uid),
        orderBy('playedAt', 'desc'),
        limit(pageSize)
    );

    if (afterDoc) {
        q = query(
            runsRef(uid),
            orderBy('playedAt', 'desc'),
            startAfter(afterDoc),
            limit(pageSize)
        );
    }

    const snap  = await getDocs(q);
    const runs  = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    const last  = snap.docs[snap.docs.length - 1] || null;
    const hasMore = snap.docs.length === pageSize;

    return { runs, lastDoc: last, hasMore };
}
