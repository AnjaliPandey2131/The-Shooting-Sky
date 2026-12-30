/* -------------------------------------------------------------
   SHOOTING SKY — Cloudflare Worker Game Session & Run Handlers
   Implements:
     - POST /api/startGameSession
     - POST /api/submitGameRun

   Directly reuses existing pure business logic from functions/:
     - config/gameRules.js
     - lib/validators.js
     - lib/rewards.js
     - lib/leaderboards.js
     - lib/communityGuard.js
     - lib/rateLimit.js (via worker/src/lib/rateLimitStore.js)

   Preserves exact Firestore document structures, anti-replay guards,
   and separate rate-limit transaction boundary from functions/handlers/runs.js.
   ------------------------------------------------------------- */

import {
    CURRENT_RULESET_VERSION,
    WORLDS,
    MODES,
    getTodayKey,
    getYesterdayKey,
    getIsoWeekKey
} from '../../../functions/config/gameRules.js';
import { validateRunSubmission } from '../../../functions/lib/validators.js';
import {
    calculateTrustedRunXp,
    computePerformanceRating,
    getLevelFromXp,
    evaluateDailyMissionsServer,
    evaluateWeeklyMissionsServer,
    evaluateAchievementsServer
} from '../../../functions/lib/rewards.js';
import { getLeaderboardTarget, computeLeaderboardUpdate } from '../../../functions/lib/leaderboards.js';
import { COMMUNITY_EVENT_ID, evaluateCommunityContribution } from '../../../functions/lib/communityGuard.js';
import { serverTimestamp } from '../firestore/codec.js';
import { BackendError } from '../lib/errors.js';
import { enforceRateLimit } from '../lib/rateLimitStore.js';
import {
    requireAuthenticatedUser,
    readJsonObject,
    resolveFirestoreClient,
    runWithErrorBoundary
} from '../lib/requestContext.js';

function _generateRunId(deps = {}) {
    if (typeof deps.generateRunId === 'function') {
        const custom = deps.generateRunId();
        if (typeof custom === 'string' && custom.trim().length >= 8) return custom.trim();
    }
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    // CSPRNG fallback for non-UUID runtimes
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function _getNowMs(deps = {}) {
    return typeof deps.nowMs === 'function'
        ? deps.nowMs()
        : (Number.isFinite(deps.nowMs) ? deps.nowMs : Date.now());
}

/**
 * POST /api/startGameSession
 * Authenticates player, validates mode/world, applies rate limit in its own
 * transaction, generates a stable CSPRNG runId, and atomically creates
 * `gameSessions/{runId}` (exists: false precondition).
 */
export async function handleStartGameSession(request, env, _ctx, deps = {}) {
    return runWithErrorBoundary(async () => {
        const { uid } = await requireAuthenticatedUser(request, env, deps);
        const raw = await readJsonObject(request);

        const mode = typeof raw.mode === 'string' && raw.mode.trim() ? raw.mode.trim() : 'classic';
        const worldId = typeof raw.worldId === 'string' && raw.worldId.trim() ? raw.worldId.trim() : 'earth';

        if (!MODES[mode] || !WORLDS[worldId]) {
            throw new BackendError('invalid-argument', 'Invalid mode or worldId.', {
                publicMessage: 'Invalid game mode or world.'
            });
        }

        const firestore = resolveFirestoreClient(env, deps);
        const nowMs = _getNowMs(deps);

        // Separate rate-limit transaction (matches functions/handlers/runs.js boundary).
        await enforceRateLimit(firestore, uid, 'startGameSession', { nowMs });

        // Generate stable CSPRNG runId strictly outside any write/retry callback.
        const runId = _generateRunId(deps);
        const seedKey = mode === 'daily_seed' ? getTodayKey(new Date(nowMs)) : null;

        await firestore.createDocument(`gameSessions/${runId}`, {
            runId,
            uid,
            mode,
            worldId,
            seedKey,
            rulesetVersion: CURRENT_RULESET_VERSION,
            serverStartedAtMs: nowMs,
            serverStartedAt: serverTimestamp(),
            consumed: false
        });

        return {
            status: 200,
            body: {
                ok: true,
                runId,
                mode,
                worldId,
                seedKey,
                rulesetVersion: CURRENT_RULESET_VERSION
            }
        };
    });
}

/**
 * POST /api/submitGameRun
 * Authenticates player, applies rate limit in its own transaction, then executes
 * ONE atomic transaction verifying session ownership/expiry/replay state,
 * validating score/duration/coins/gems/seedKey, computing trusted rewards,
 * updating leaderboard/profile/publicProfile/gameStats/community, and marking
 * the session consumed.
 */
export async function handleSubmitGameRun(request, env, _ctx, deps = {}) {
    return runWithErrorBoundary(async () => {
        const { uid } = await requireAuthenticatedUser(request, env, deps);
        const raw = await readJsonObject(request);

        const runId = typeof raw.runId === 'string' ? raw.runId.trim() : '';
        if (!runId || runId.length < 8 || runId.length > 80 || !/^[a-zA-Z0-9_-]+$/.test(runId)) {
            throw new BackendError('invalid-argument', 'Invalid or missing runId.', {
                publicMessage: 'Invalid game session identifier.'
            });
        }

        const firestore = resolveFirestoreClient(env, deps);
        const nowMs = _getNowMs(deps);

        // Separate rate-limit transaction (matches functions/handlers/runs.js boundary).
        await enforceRateLimit(firestore, uid, 'submitGameRun', { nowMs });

        // Stable document paths built strictly outside the transaction retry callback.
        const sessionPath = `gameSessions/${runId}`;
        const userPath = `users/${uid}`;
        const runPath = `users/${uid}/gameRuns/${runId}`;
        const pubPath = `publicProfiles/${uid}`;
        const communityPath = `community/${COMMUNITY_EVENT_ID}`;
        const contribPath = `community/${COMMUNITY_EVENT_ID}/contributions/${uid}_${runId}`;

        const nowDate = new Date(nowMs);
        const today = getTodayKey(nowDate);
        const yesterday = getYesterdayKey(nowDate);
        const weekKey = getIsoWeekKey(nowDate);

        const result = await firestore.runTransaction(async (tx) => {
            const [sessionSnap, existingRunSnap, userSnap, pubSnap] = await Promise.all([
                tx.get(sessionPath),
                tx.get(runPath),
                tx.get(userPath),
                tx.get(pubPath)
            ]);

            // Duplicate / replay protection (idempotent success if already saved)
            if (existingRunSnap.exists) {
                return { runId, alreadySaved: true, isNewBest: false };
            }
            if (!sessionSnap.exists) {
                throw new BackendError('failed-precondition', 'No valid game session found for this runId.', {
                    publicMessage: 'No valid game session found.'
                });
            }
            const session = sessionSnap.data || {};
            if (session.uid !== uid) {
                throw new BackendError('permission-denied', 'Run session belongs to another player.', {
                    publicMessage: 'Permission denied.'
                });
            }
            if (session.consumed === true) {
                return { runId, alreadySaved: true, isNewBest: false };
            }
            if (!userSnap.exists) {
                throw new BackendError('not-found', 'Player profile not found.', {
                    publicMessage: 'Player profile not found.'
                });
            }

            // Strict server-side mode-specific validation & anti-cheat checks
            const check = validateRunSubmission({ ...raw, runId }, session, nowMs);
            if (!check.ok) {
                const publicMsg = check.code === 'already-exists'
                    ? 'Game session has already been used.'
                    : check.code === 'failed-precondition'
                        ? (check.errors[0] || 'Game session is no longer valid.')
                        : (check.errors[0] || 'Invalid game result payload.');
                throw new BackendError(check.code, check.errors.join(' '), {
                    publicMessage: publicMsg
                });
            }

            const run = check.normalized;
            const gsPath = `users/${uid}/gameStats/${run.gameId}`;
            const lbTarget = getLeaderboardTarget(run.mode, uid, run.seedKey);
            const lbPath = lbTarget ? `${lbTarget.collection}/${lbTarget.docId}` : null;

            const [gsSnap, lbSnap, contribSnap, communitySnap] = await Promise.all([
                tx.get(gsPath),
                lbPath ? tx.get(lbPath) : Promise.resolve(null),
                tx.get(contribPath),
                tx.get(communityPath)
            ]);

            const data = userSnap.data || {};
            const xpEarned = calculateTrustedRunXp(run);
            const performanceRating = computePerformanceRating(run);

            const daily = evaluateDailyMissionsServer(data.dailyMissions, today, run);
            const weekly = evaluateWeeklyMissionsServer(data.weeklyMissions, weekKey, run);

            const totalGames = (data.totalGames || 0) + 1;
            const isCompleted = run.completionStatus === 'completed';
            const totalCompletions = (data.totalCompletions || 0) + (isCompleted ? 1 : 0);
            const nextBestScore = run.mode === 'classic'
                ? Math.max(data.bestScore || 0, run.score)
                : (data.bestScore || 0);
            const isNewBest = run.mode === 'classic' && run.score > (data.bestScore || 0);

            let currentStreak = data.currentStreak || 0;
            if (data.lastPlayedDate === today) currentStreak = Math.max(1, currentStreak);
            else if (data.lastPlayedDate === yesterday) currentStreak += 1;
            else currentStreak = 1;
            const bestStreak = Math.max(data.bestStreak || 0, currentStreak);

            const nextNearMissTotal = (data.totalNearMisses || 0) + run.nearMissCount;
            const nextBestCombo = Math.max(data.bestCombo || 0, run.maxCombo);
            const nextBossTotal = (data.bossesDefeated || 0) + run.bossesDefeated;
            const prevCoins = Math.max(0, data.totalCoins || 0);
            const prevGems = Math.max(0, data.totalGems || 0);

            const ach = evaluateAchievementsServer(
                data.unlockedAchievements,
                {
                    totalGames,
                    bestScore: nextBestScore,
                    totalCoins: prevCoins + run.coinsCollected + daily.bonusCoinsEarned + weekly.bonusCoinsEarned,
                    bestCombo: nextBestCombo,
                    totalNearMisses: nextNearMissTotal,
                    bossesDefeated: nextBossTotal,
                    bestStreak
                },
                run
            );

            const bonusCoinsEarned = daily.bonusCoinsEarned + weekly.bonusCoinsEarned + ach.bonusCoins;
            const nextTotalCoins = Math.max(0, prevCoins + run.coinsCollected + bonusCoinsEarned);
            const nextTotalGems = Math.max(0, prevGems + run.netGemsDelta + weekly.bonusGemsEarned + ach.bonusGems);

            const prevXp = Math.max(0, data.xp || 0);
            const nextXp = prevXp + xpEarned;
            const prevLevel = getLevelFromXp(prevXp);
            const newLevel = getLevelFromXp(nextXp);
            const leveledUp = newLevel > prevLevel;

            const nextHighestStage = Math.max(data.highestStage || 1, run.highestStageReached);
            const profileUpdates = {
                previousScore: run.score,
                bestScore: nextBestScore,
                totalGames,
                totalCompletions,
                totalCoins: nextTotalCoins,
                totalGems: nextTotalGems,
                xp: nextXp,
                level: newLevel,
                highestStage: nextHighestStage,
                totalSurvivalTime: (data.totalSurvivalTime || 0) + run.survivalTime,
                totalNearMisses: nextNearMissTotal,
                bestCombo: nextBestCombo,
                bossesDefeated: nextBossTotal,
                currentStreak,
                bestStreak,
                lastPlayedDate: today,
                dailyMissions: daily.nextMissionsState,
                weeklyMissions: weekly.nextWeeklyState,
                unlockedAchievements: ach.unlockedAchievements,
                lastPlayedAt: serverTimestamp()
            };

            const pubData = pubSnap.exists && pubSnap.data ? pubSnap.data : {};
            const pubUpdates = {
                uid,
                displayName: String(data.displayName || 'Space Traveller').slice(0, 32),
                photoURL: typeof data.photoURL === 'string' ? data.photoURL : '',
                friendId: data.friendId || pubData.friendId || '',
                currentLevel: newLevel,
                totalXP: nextXp,
                totalGames,
                totalCompletions,
                bestClassicScore: nextBestScore,
                lastActiveAt: serverTimestamp(),
                updatedAt: serverTimestamp()
            };

            // Atomic leaderboard update strictly separated by mode & deterministic doc ID
            if (lbPath) {
                const existingLb = lbSnap && lbSnap.exists ? lbSnap.data : null;
                const lbDecision = computeLeaderboardUpdate(
                    run.mode,
                    uid,
                    existingLb,
                    run,
                    pubUpdates.displayName,
                    pubUpdates.photoURL
                );
                if (lbDecision.shouldWrite && lbDecision.payload) {
                    tx.set(lbPath, {
                        ...lbDecision.payload,
                        updatedAt: serverTimestamp()
                    });
                    if (run.mode === 'challenge') {
                        profileUpdates.bestChallengeCoins = run.coinsCollected;
                        profileUpdates.bestChallengeStage = run.highestStageReached;
                        pubUpdates.challengeBestCoins = run.coinsCollected;
                        pubUpdates.challengeBestStage = run.highestStageReached;
                        pubUpdates.challengeBestScore = run.score;
                    } else if (run.mode === 'time_attack_120' || run.mode === 'time_attack_60') {
                        const is60 = run.mode === 'time_attack_60';
                        const pfx = is60 ? 'ta60' : 'ta120';
                        profileUpdates[is60 ? 'bestTimeAttack60Score' : 'bestTimeAttack120Score'] = run.score;
                        pubUpdates[`${pfx}BestScore`] = run.score;
                        pubUpdates[`${pfx}Coins`] = run.coinsCollected;
                        pubUpdates[`${pfx}Status`] = run.completionStatus;
                        pubUpdates[`${pfx}Stage`] = run.highestStageReached;
                    } else if (run.mode === 'daily_seed') {
                        profileUpdates.bestDailySeedDate = run.seedKey;
                        profileUpdates.bestDailySeedScore = run.score;
                    }
                }
                if (run.mode === 'challenge' && run.score > (data.bestChallengeScore || 0)) {
                    profileUpdates.bestChallengeScore = run.score;
                }
                if ((run.mode === 'time_attack_120' || run.mode === 'time_attack_60') && run.score > (data.bestTimeAttackScore || 0)) {
                    profileUpdates.bestTimeAttackScore = run.score;
                    pubUpdates.bestTimeAttackScore = run.score;
                }
            }

            // Immutable run document (exists: false precondition prevents overwrite!)
            tx.create(runPath, {
                ...run,
                userId: uid,
                xpEarned,
                performanceRating,
                rulesetVersion: CURRENT_RULESET_VERSION,
                completedAt: serverTimestamp(),
                createdAt: serverTimestamp(),
                playedAt: serverTimestamp()
            });

            const prevGs = gsSnap.exists && gsSnap.data ? gsSnap.data : {};
            tx.set(gsPath, {
                gameId: run.gameId,
                worldId: run.worldId,
                gameMode: run.gameMode,
                difficulty: run.difficulty,
                totalAttempts: (prevGs.totalAttempts || 0) + 1,
                totalCompletions: (prevGs.totalCompletions || 0) + (isCompleted ? 1 : 0),
                totalFailures: (prevGs.totalFailures || 0) + (isCompleted ? 0 : 1),
                bestScore: Math.max(prevGs.bestScore || 0, run.score),
                totalScore: (prevGs.totalScore || 0) + run.score,
                highestXP: Math.max(prevGs.highestXP || 0, xpEarned),
                totalCoinsCollected: (prevGs.totalCoinsCollected || 0) + run.coinsCollected,
                lastPlayedAt: serverTimestamp()
            }, { merge: true });

            tx.update(userPath, profileUpdates);
            tx.set(pubPath, pubUpdates, { merge: true });

            const prevCommunity = communitySnap.exists && communitySnap.data ? communitySnap.data : {};
            const contribEval = evaluateCommunityContribution({
                uid,
                runId,
                coinsCollected: run.coinsCollected,
                existingContribution: contribSnap.exists,
                currentTotalCoins: prevCommunity.totalCoins || 0,
                currentTotalRuns: prevCommunity.totalRuns || 0
            });
            if (contribEval.ok) {
                tx.create(contribPath, {
                    contributionId: contribEval.contributionId,
                    uid,
                    runId,
                    coinsContributed: contribEval.coinsDelta,
                    createdAt: serverTimestamp()
                });
                tx.set(communityPath, {
                    totalCoins: contribEval.nextTotalCoins,
                    totalRuns: contribEval.nextTotalRuns,
                    updatedAt: serverTimestamp()
                }, { merge: true });
            }

            tx.update(sessionPath, {
                consumed: true,
                consumedAt: serverTimestamp()
            });

            return {
                runId,
                alreadySaved: false,
                isNewBest,
                bonusCoinsEarned,
                xpEarned,
                leveledUp,
                newLevel,
                newlyUnlockedAchievements: ach.newlyUnlocked,
                nextMissionsState: daily.nextMissionsState,
                performanceRating
            };
        });

        return {
            status: 200,
            body: {
                ok: true,
                ...result
            }
        };
    });
}
