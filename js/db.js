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

import { db } from './firebase.js';
import { computeUnlockedWorlds } from './worlds.js';
import { createFreshDailyMissions, evaluateDailyMissions, evaluateWeeklyMissions, getIsoWeekKey, SEASONAL_EVENT } from './missions.js';
import { calculateRunXp, getLevelFromXp } from './progression.js';
import { evaluateAchievements } from './achievements.js';
import { normalizeDailyRewardState } from './rewards.js';
import { generateFriendCode, normalizeFriendCode } from './social.js';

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
        // First time — seed empty profile
        await setDoc(ref, {
            uid:               firebaseUser.uid,
            displayName:       firebaseUser.displayName || 'Space Traveller',
            email:             firebaseUser.email || '',
            photoURL:          firebaseUser.photoURL || '',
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
    } else {
        // Subsequent logins — preserve saved custom displayName in Firestore
        const existing = snap.data();
        await updateDoc(ref, {
            displayName: existing.displayName || firebaseUser.displayName || 'Space Traveller',
            email:       firebaseUser.email       || existing.email,
            photoURL:    firebaseUser.photoURL    || existing.photoURL,
            lastLoginAt: serverTimestamp()
        });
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
export async function syncLeaderboardEntry(uid, displayName, bestScore, highestStage, modeKey = 'classic') {
    try {
        await setDoc(leaderboardRef(uid, modeKey), {
            uid,
            displayName:  displayName || 'Space Traveller',
            bestScore:    Math.floor(bestScore || 0),
            highestStage: Math.max(1, Math.floor(highestStage || 1)),
            updatedAt:    serverTimestamp()
        }, { merge: true });
    } catch (err) {
        console.warn('[DB] Leaderboard sync failed (non-fatal):', err.message);
    }
}

// ── Fetch Top 20 Global Leaderboard (per mode) ────────────────────────────────
/**
 * Fetches Top 20 players ordered by bestScore descending for a given mode.
 * modeKey: 'classic' | 'time_attack' | 'challenge'
 */
export async function fetchLeaderboard(topN = 20, modeKey = 'classic') {
    const q = query(
        leaderboardCol(modeKey),
        orderBy('bestScore', 'desc'),
        limit(topN)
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
    const {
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
        recordsToLeaderboard   = true
    } = runData;

    const roundedScore     = Math.floor(score);
    const roundedTime      = Math.round(survivalTime);
    const roundedCoins     = Math.floor(coinsCollected);
    const roundedGems      = Math.floor(gemsCollected);
    const roundedGemDelta  = Math.trunc(netGemsDelta);
    const roundedCombo     = Math.max(0, Math.floor(maxCombo));
    const roundedNearMiss  = Math.max(0, Math.floor(nearMissCount));
    const roundedBosses    = Math.max(0, Math.floor(bossesDefeated));

    // Pre-generate run doc ref so creation happens atomically INSIDE the transaction
    const runDocRef = doc(runsRef(uid));
    const runId = runDocRef.id;
    let isNewBest = false;
    let bonusCoinsEarned = 0;
    let nextMissionsState = null;
    let xpEarned = 0;
    let leveledUp = false;
    let newLevel = 1;
    let newlyUnlockedAchievements = [];

    // Atomically write gameRuns/{runId} AND update summary statistics
    let leaderProfile = null;
    await runTransaction(db, async tx => {
        const txSnap = await tx.get(userRef(uid));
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
        xpEarned = Math.round(calculateRunXp({
            score: roundedScore,
            survivalTime: roundedTime,
            coinsCollected: roundedCoins,
            nearMissCount: roundedNearMiss,
            bossesDefeated: roundedBosses
        }) * SEASONAL_EVENT.xpMult);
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

        const updates = {
            previousScore:        roundedScore,
            totalGames:           (data.totalGames     || 0) + 1,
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
        if (isTimeAttack) {
            modeLbKey = 'time_attack';
            const prevTA = data.bestTimeAttackScore || 0;
            modeBest = roundedScore > prevTA ? roundedScore : prevTA;
            if (roundedScore > prevTA) updates.bestTimeAttackScore = roundedScore;
        } else if (isChallenge) {
            modeLbKey = 'challenge';
            const prevCh = data.bestChallengeScore || 0;
            modeBest = roundedScore > prevCh ? roundedScore : prevCh;
            if (roundedScore > prevCh) updates.bestChallengeScore = roundedScore;
        } else if (isDailySeed) {
            const prevSeedBest = data.bestDailySeedDate === seedKey ? (data.bestDailySeedScore || 0) : 0;
            modeBest = roundedScore > prevSeedBest ? roundedScore : prevSeedBest;
            updates.bestDailySeedDate = seedKey;
            updates.bestDailySeedScore = modeBest;
        }

        tx.set(runDocRef, {
            score:               roundedScore,
            coinsCollected:      roundedCoins,
            gemsCollected:       roundedGems,
            highestStageReached,
            highestStageName,
            survivalTime:        roundedTime,
            stageWiseCoinAnalytics,
            gameStatus,
            mode,
            maxCombo:            roundedCombo,
            nearMissCount:       roundedNearMiss,
            bossesDefeated:      roundedBosses,
            playedAt:            serverTimestamp()
        });

        tx.update(userRef(uid), updates);

        if (recordsToLeaderboard || isTimeAttack || isChallenge || isDailySeed) {
            leaderProfile = {
                displayName:  data.displayName || 'Space Traveller',
                bestScore:    modeBest,
                highestStage: (isTimeAttack || isChallenge || isDailySeed) ? Math.max(1, highestStageReached) : nextHighestStage,
                modeKey:      modeLbKey,
                isDailySeed,
                seedKey,
                classicBest:  nextBestScore,
                classicStage: nextHighestStage,
                level:        newLevel
            };
        }
    });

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
        } else {
            await syncLeaderboardEntry(
                uid,
                leaderProfile.displayName,
                leaderProfile.bestScore,
                leaderProfile.highestStage,
                leaderProfile.modeKey
            );
        }
        await syncFriendProfile(uid, {
            displayName: leaderProfile.displayName,
            bestScore: leaderProfile.classicBest,
            highestStage: leaderProfile.classicStage,
            level: leaderProfile.level
        });
    }

    // Contribute bounded coins to Global Community Challenge (non-fatal)
    await contributeToCommunityGoal(roundedCoins);

    return {
        runId,
        isNewBest,
        bonusCoinsEarned,
        nextMissionsState,
        xpEarned,
        leveledUp,
        newLevel,
        newlyUnlockedAchievements
    };
}

// ── Claim 7-Day Daily Reward (idempotent per local YYYY-MM-DD) ────────────────
export async function claimDailyReward(uid) {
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
    await updateDoc(userRef(uid), { selectedAbility: abilityId });
}

// ── Phase 3: Friends, Daily Seed & Community Challenge ────────────────────────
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

export async function contributeToCommunityGoal(coinsEarned) {
    const bounded = Math.max(0, Math.min(500, Math.floor(coinsEarned || 0)));
    try {
        const snap = await getDoc(communityRef());
        if (!snap.exists()) {
            await setDoc(communityRef(), {
                totalCoins: bounded,
                totalRuns: 1,
                updatedAt: serverTimestamp()
            });
        } else {
            await updateDoc(communityRef(), {
                totalCoins: increment(bounded),
                totalRuns: increment(1),
                updatedAt: serverTimestamp()
            });
        }
    } catch (err) {
        console.warn('[DB] Community contribution skipped:', err.message);
    }
}

// ── Save selected world ───────────────────────────────────────────────────────
export async function saveSelectedWorld(uid, worldId) {
    try {
        await updateDoc(userRef(uid), { selectedWorld: worldId });
    } catch (err) {
        console.warn('[DB] Failed to save selectedWorld (non-fatal):', err.message);
    }
}

// ── Unlock & equip Stickman skin (Armory) ─────────────────────────────────────
export async function unlockAndEquipSkin(uid, skinId, cost) {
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
    await updateDoc(userRef(uid), { selectedSkin: skinId });
}

// ── Update custom Gamer Tag / Display Name ────────────────────────────────────
export async function updatePlayerDisplayName(uid, newName) {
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
