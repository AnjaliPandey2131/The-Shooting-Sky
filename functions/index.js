/* -------------------------------------------------------------
   SHOOTING SKY — Cloud Functions Entrypoint
   Initializes Firebase Admin SDK once and exports callable endpoints.
   ------------------------------------------------------------- */

import { initializeApp } from 'firebase-admin/app';

initializeApp();

export { startGameSession, submitGameRun } from './handlers/runs.js';
export { adminRemoveLeaderboardEntry, adminSetUserBan } from './handlers/admin.js';
export { exportMyAccountData, deleteMyAccount } from './handlers/privacy.js';
export { claimDailyReward, unlockSkin, unlockAbility, updateProfile } from './handlers/economy.js';
export {
    sendFriendRequest,
    acceptFriendRequest,
    declineFriendRequest,
    cancelFriendRequest,
    removeFriend,
    assignFriendId,
    lookupFriendByCode
} from './handlers/social.js';
