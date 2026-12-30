/* -------------------------------------------------------------
   SHOOTING SKY — Trusted Game Session & Run Handlers
   Cloud Functions v2 (onCall) using Firebase Admin SDK.
   Atomic Firestore transactions prevent duplicate claims,
   replays, negative balances, and spoofed leaderboards.
   ------------------------------------------------------------- */

import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { randomUUID } from 'node:crypto';
import {
    CURRENT_RULESET_VERSION,
    WORLDS,
    MODES,
    getTodayKey,
    getYesterdayKey,
    getIsoWeekKey
} from '../config/gameRules.js';
import { validateRunSubmission } from '../lib/validators.js';
import {
    calculateTrustedRunXp,
    computePerformanceRating,
    getLevelFromXp,
    evaluateDailyMissionsServer,
    evaluateWeeklyMissionsServer,
    evaluateAchievementsServer
} from '../lib/rewards.js';
import { getLeaderboardTarget, computeLeaderboardUpdate } from '../lib/leaderboards.js';
import { COMMUNITY_EVENT_ID, evaluateCommunityContribution } from '../lib/communityGuard.js';
import { getCallableOptions, inspectAppCheckSignal } from '../lib/appCheckConfig.js';
import { enforceRateLimit } from '../lib/rateLimitStore.js';

export const startGameSession = onCall(getCallableOptions({ maxInstances: 20 }), async (request) => {
    const appCheckSignal = inspectAppCheckSignal(request, 'startGameSession');
    if (!appCheckSignal.verified) {
        console.info('[AppCheck:monitor]', JSON.stringify(appCheckSignal));
    }
    if (!request.auth?.uid) {
        throw new HttpsError('unauthenticated', 'Sign in required to start a ranked session.');
    }
    const uid = request.auth.uid;
    const mode = request.data?.mode || 'classic';
    const worldId = request.data?.worldId || 'earth';
    if (!MODES[mode] || !WORLDS[worldId]) {
        throw new HttpsError('invalid-argument', 'Invalid mode or worldId.');
    }

    const db = getFirestore();
    await enforceRateLimit(db, uid, 'startGameSession');
    const runId = randomUUID();
    const nowMs = Date.now();
    const seedKey = mode === 'daily_seed' ? getTodayKey(new Date(nowMs)) : null;

    await db.collection('gameSessions').doc(runId).set({
        runId,
        uid,
        mode,
        worldId,
        seedKey,
        rulesetVersion: CURRENT_RULESET_VERSION,
        serverStartedAtMs: nowMs,
        serverStartedAt: FieldValue.serverTimestamp(),
        consumed: false
    });

    return { runId, mode, worldId, seedKey, rulesetVersion: CURRENT_RULESET_VERSION };
});

export const submitGameRun = onCall(getCallableOptions({ maxInstances: 20 }), async (request) => {
    const appCheckSignal = inspectAppCheckSignal(request, 'submitGameRun');
    if (!appCheckSignal.verified) {
        console.info('[AppCheck:monitor]', JSON.stringify(appCheckSignal));
    }
    if (!request.auth?.uid) {
        throw new HttpsError('unauthenticated', 'Sign in required to submit game results.');
    }
    const uid = request.auth.uid;
    const raw = request.data || {};
    const runId = typeof raw.runId === 'string' ? raw.runId.trim() : '';
    if (!runId) {
        throw new HttpsError('invalid-argument', 'Missing runId.');
    }

    const db = getFirestore();
    await enforceRateLimit(db, uid, 'submitGameRun');
    const sessionRef = db.collection('gameSessions').doc(runId);
    const userRef = db.collection('users').doc(uid);
    const runRef = userRef.collection('gameRuns').doc(runId);
    const pubRef = db.collection('publicProfiles').doc(uid);
    const communityRef = db.collection('community').doc(COMMUNITY_EVENT_ID);
    const contribRef = communityRef.collection('contributions').doc(`${uid}_${runId}`);

    const nowMs = Date.now();
    const today = getTodayKey(new Date(nowMs));
    const yesterday = getYesterdayKey(new Date(nowMs));
    const weekKey = getIsoWeekKey(new Date(nowMs));

    return db.runTransaction(async (tx) => {
        const [sessionSnap, existingRunSnap, userSnap, pubSnap] = await Promise.all([
            tx.get(sessionRef),
            tx.get(runRef),
            tx.get(userRef),
            tx.get(pubRef)
        ]);

        // Duplicate / replay protection
        if (existingRunSnap.exists) {
            return { runId, alreadySaved: true, isNewBest: false };
        }
        if (!sessionSnap.exists) {
            throw new HttpsError('failed-precondition', 'No valid game session found for this runId.');
        }
        const session = sessionSnap.data();
        if (session.uid !== uid) {
            throw new HttpsError('permission-denied', 'Run session belongs to another player.');
        }
        if (session.consumed === true) {
            return { runId, alreadySaved: true, isNewBest: false };
        }
        if (!userSnap.exists) {
            throw new HttpsError('not-found', 'Player profile not found.');
        }

        // Strict server-side mode-specific validation
        const check = validateRunSubmission(raw, session, nowMs);
        if (!check.ok) {
            throw new HttpsError(check.code, check.errors.join(' '));
        }
        const run = check.normalized;
        const gsRef = userRef.collection('gameStats').doc(run.gameId);
        const lbTarget = getLeaderboardTarget(run.mode, uid, run.seedKey);
        const lbRef = lbTarget ? db.collection(lbTarget.collection).doc(lbTarget.docId) : null;
        const [gsSnap, lbSnap, contribSnap] = await Promise.all([
            tx.get(gsRef),
            lbRef ? tx.get(lbRef) : Promise.resolve(null),
            tx.get(contribRef)
        ]);

        const data = userSnap.data();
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
            lastPlayedAt: FieldValue.serverTimestamp()
        };

        const pubData = pubSnap.exists ? pubSnap.data() : {};
        const pubUpdates = {
            uid,
            displayName: (data.displayName || 'Space Traveller').slice(0, 32),
            photoURL: data.photoURL || '',
            friendId: data.friendId || pubData.friendId || '',
            currentLevel: newLevel,
            totalXP: nextXp,
            totalGames,
            totalCompletions,
            bestClassicScore: nextBestScore,
            lastActiveAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp()
        };

        // Atomic leaderboard update strictly separated by mode & deterministic doc ID
        if (lbRef) {
            const existingLb = lbSnap && lbSnap.exists ? lbSnap.data() : null;
            const lbDecision = computeLeaderboardUpdate(
                run.mode,
                uid,
                existingLb,
                run,
                pubUpdates.displayName,
                pubUpdates.photoURL
            );
            if (lbDecision.shouldWrite && lbDecision.payload) {
                tx.set(lbRef, {
                    ...lbDecision.payload,
                    updatedAt: FieldValue.serverTimestamp()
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

        // Write immutable run record + aggregate gameStats + mark session consumed
        tx.set(runRef, {
            ...run,
            userId: uid,
            xpEarned,
            performanceRating,
            rulesetVersion: CURRENT_RULESET_VERSION,
            completedAt: FieldValue.serverTimestamp(),
            createdAt: FieldValue.serverTimestamp(),
            playedAt: FieldValue.serverTimestamp()
        });

        const prevGs = gsSnap.exists ? gsSnap.data() : {};
        tx.set(gsRef, {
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
            lastPlayedAt: FieldValue.serverTimestamp()
        }, { merge: true });

        tx.update(userRef, profileUpdates);
        tx.set(pubRef, pubUpdates, { merge: true });
        const contribEval = evaluateCommunityContribution({
            uid,
            runId,
            coinsCollected: run.coinsCollected,
            existingContribution: contribSnap.exists
        });
        if (contribEval.ok) {
            tx.set(contribRef, {
                contributionId: contribEval.contributionId,
                uid,
                runId,
                coinsContributed: contribEval.coinsDelta,
                createdAt: FieldValue.serverTimestamp()
            });
            tx.set(communityRef, {
                totalCoins: FieldValue.increment(contribEval.coinsDelta),
                totalRuns: FieldValue.increment(contribEval.runsDelta),
                updatedAt: FieldValue.serverTimestamp()
            }, { merge: true });
        }
        tx.update(sessionRef, { consumed: true, consumedAt: FieldValue.serverTimestamp() });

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
});
