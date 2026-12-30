/* -------------------------------------------------------------
   SHOOTING SKY — Privacy & Account Data Management (Pure Module)
   Zero Firebase SDK imports so all isolation & export rules can
   be unit-tested directly in headless Chrome.
   ------------------------------------------------------------- */

export const CONFIRM_DELETE_PHRASE = 'DELETE';

export const PRIVATE_FIELDS_NEVER_PUBLIC = Object.freeze([
    'email',
    'emailVerified',
    'banned',
    'providerData',
    'lastIp',
    'dailyMissions',
    'weeklyMissions',
    'dailyRewardState',
    'unlockedSkins',
    'unlockedAbilities',
    'unlockedAchievements',
    'totalCoins',
    'totalGems',
    'currentStreak',
    'bestStreak',
    'lastPlayedDate'
]);

export const USER_DATA_INVENTORY = Object.freeze([
    { location: 'Firebase Auth', fields: 'uid, email, displayName, photoURL, providerData', visibility: 'private' },
    { location: 'users/{uid}', fields: 'profile, progression, coins, gems, missions, streaks, skins, settings', visibility: 'private (owner read)' },
    { location: 'users/{uid}/gameRuns/{runId}', fields: 'score, coins, survivalTime, mode, worldId, stage', visibility: 'private (owner read)' },
    { location: 'users/{uid}/gameStats/{gameId}', fields: 'per-mode/world attempts, bestScore, totalXP, totalCoins', visibility: 'private (owner read)' },
    { location: 'publicProfiles/{uid}', fields: 'uid, displayName, photoURL, friendId, currentLevel, best scores', visibility: 'public (authenticated read)' },
    { location: 'friendProfiles/{uid}', fields: 'legacy friend profile mirror', visibility: 'public (legacy)' },
    { location: 'leaderboard/{uid}', fields: 'displayName, bestScore, stageReached, photoURL', visibility: 'public read' },
    { location: 'leaderboard_time_attack/{uid}_{60|120}', fields: 'displayName, score, coins, status, duration', visibility: 'public read' },
    { location: 'leaderboard_challenge/{uid}', fields: 'displayName, coinsCollected, stage, score', visibility: 'public read' },
    { location: 'leaderboard_daily_seed/{date}_{uid}', fields: 'displayName, score, seedKey', visibility: 'public read' },
    { location: 'friendRequests/{requestId}', fields: 'senderUid, receiverUid, names, friendIds, status', visibility: 'participants only' },
    { location: 'friendships/{pairId}', fields: 'userA, userB, friend metadata', visibility: 'participants only' },
    { location: 'gameSessions/{runId}', fields: 'uid, mode, worldId, serverStartedAtMs, consumed', visibility: 'server-only' },
    { location: 'rateLimits/{uid}_{operation}', fields: 'uid, operation, count, windowStartMs', visibility: 'server-only' },
    { location: 'community/{eventId}/contributions/{uid}_{runId}', fields: 'uid, runId, coinsContributed', visibility: 'server-only (anonymized aggregate kept)' }
]);

/**
 * Verifies a Firestore path is strictly scoped to the target UID.
 * Prevents accidental cross-account deletion.
 */
export function assertScopedToUid(docPath, uid, metadata = {}) {
    if (typeof uid !== 'string' || !uid.trim()) {
        return { ok: false, reason: 'missing-uid' };
    }
    const cleanUid = uid.trim();
    const path = String(docPath || '');

    // Direct UID-keyed docs
    if (
        path === `users/${cleanUid}` ||
        path === `publicProfiles/${cleanUid}` ||
        path === `friendProfiles/${cleanUid}` ||
        path === `leaderboard/${cleanUid}` ||
        path === `leaderboard_challenge/${cleanUid}`
    ) {
        return { ok: true };
    }

    // Owner subcollections
    if (path.startsWith(`users/${cleanUid}/gameRuns/`) || path.startsWith(`users/${cleanUid}/gameStats/`)) {
        return { ok: true };
    }

    // Time Attack mode-suffixed leaderboard doc IDs: {uid}_60 or {uid}_120
    if (path === `leaderboard_time_attack/${cleanUid}_60` || path === `leaderboard_time_attack/${cleanUid}_120`) {
        return { ok: true };
    }

    // Daily Seed leaderboard doc IDs: {YYYY-MM-DD}_{uid}
    if (path.startsWith('leaderboard_daily_seed/') && path.endsWith(`_${cleanUid}`)) {
        return { ok: true };
    }

    // Rate limit docs: {uid}_{operation}
    if (path.startsWith(`rateLimits/${cleanUid}_`)) {
        return { ok: true };
    }

    // Participant-scoped social records (verified via explicit metadata UIDs)
    if (path.startsWith('friendRequests/')) {
        if (metadata.senderUid === cleanUid || metadata.receiverUid === cleanUid) {
            return { ok: true };
        }
        return { ok: false, reason: 'request-belongs-to-other-users' };
    }

    if (path.startsWith('friendships/')) {
        if (metadata.userA === cleanUid || metadata.userB === cleanUid || metadata.ownerUid === cleanUid) {
            return { ok: true };
        }
        return { ok: false, reason: 'friendship-belongs-to-other-users' };
    }

    // Session docs strictly owned by uid
    if (path.startsWith('gameSessions/') && metadata.uid === cleanUid) {
        return { ok: true };
    }

    // Friend ID reservation index strictly owned by uid
    if (path.startsWith('friendCodes/') && metadata.uid === cleanUid) {
        return { ok: true };
    }

    // Per-run community contribution ledger docs strictly owned by uid
    // (Aggregate community/{eventId} totals are NEVER deleted.)
    if (/^community\/[^/]+\/contributions\/[^/]+$/.test(path) && metadata.uid === cleanUid) {
        return { ok: true };
    }

    return { ok: false, reason: 'path-not-owned-by-uid' };
}

/**
 * Builds a deterministic, UID-scoped deletion manifest.
 * Any record not owned by `uid` is placed in `rejected` and never queued.
 */
export function buildDeletionPlan(uid, refs = {}) {
    if (typeof uid !== 'string' || !uid.trim()) {
        return { ok: false, code: 'unauthenticated', message: 'Valid UID required.' };
    }
    const cleanUid = uid.trim();
    const deletePaths = [];
    const rejected = [];

    const consider = (path, meta) => {
        const check = assertScopedToUid(path, cleanUid, meta);
        if (check.ok) deletePaths.push(path);
        else rejected.push({ path, reason: check.reason });
    };

    (refs.gameRunIds || []).forEach((id) => consider(`users/${cleanUid}/gameRuns/${id}`));
    (refs.gameStatIds || []).forEach((id) => consider(`users/${cleanUid}/gameStats/${id}`));
    (refs.dailySeedDocIds || []).forEach((id) => consider(`leaderboard_daily_seed/${id}`));
    (refs.rateLimitDocIds || []).forEach((id) => consider(`rateLimits/${id}`));
    (refs.friendRequests || []).forEach((r) => consider(`friendRequests/${r.id}`, r));
    (refs.friendships || []).forEach((f) => consider(`friendships/${f.id}`, f));
    (refs.gameSessions || []).forEach((s) => consider(`gameSessions/${s.id}`, s));
    (refs.friendCodes || []).forEach((fc) => consider(`friendCodes/${fc.id}`, fc));
    (refs.communityContributions || []).forEach((c) => {
        const eventId = c.eventId || 'cosmic_surge_s1';
        consider(`community/${eventId}/contributions/${c.id}`, c);
    });

    consider(`leaderboard/${cleanUid}`);
    consider(`leaderboard_challenge/${cleanUid}`);
    consider(`leaderboard_time_attack/${cleanUid}_60`);
    consider(`leaderboard_time_attack/${cleanUid}_120`);
    consider(`publicProfiles/${cleanUid}`);
    consider(`friendProfiles/${cleanUid}`);
    consider(`users/${cleanUid}`);

    return {
        ok: true,
        uid: cleanUid,
        deletePaths,
        rejected,
        deleteAuthAccount: true,
        // Community aggregate totals remain intact without personal identifiers
        preserveAnonymizedCommunityTotals: true
    };
}

/**
 * Produces a portable JSON export for the requesting user only,
 * stripping internal tokens/admin flags.
 */
export function sanitizeUserDataExport(uid, userProfile = {}, related = {}) {
    const cleanProfile = { ...userProfile };
    delete cleanProfile.fcmToken;
    delete cleanProfile.internalFlags;

    return {
        schemaVersion: '1.0',
        exportedAt: new Date().toISOString(),
        uid: String(uid),
        profile: cleanProfile,
        gameRuns: Array.isArray(related.gameRuns) ? related.gameRuns : [],
        gameStats: Array.isArray(related.gameStats) ? related.gameStats : [],
        friendCodes: Array.isArray(related.friendCodes) ? related.friendCodes : [],
        friends: Array.isArray(related.friends) ? related.friends : [],
        friendRequests: {
            sent: Array.isArray(related.sentRequests) ? related.sentRequests : [],
            received: Array.isArray(related.receivedRequests) ? related.receivedRequests : []
        }
    };
}
