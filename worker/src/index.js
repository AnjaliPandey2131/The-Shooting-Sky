/* -------------------------------------------------------------
   SHOOTING SKY — Cloudflare Worker Entry Point
   Routes (18 total: 1 public health + 17 authenticated POST):
     - GET  /health
     - POST /api/startGameSession
     - POST /api/submitGameRun
     - POST /api/claimDailyReward
     - POST /api/unlockSkin
     - POST /api/unlockAbility
     - POST /api/updateProfile
     - POST /api/sendFriendRequest
     - POST /api/acceptFriendRequest
     - POST /api/declineFriendRequest
     - POST /api/cancelFriendRequest
     - POST /api/removeFriend
     - POST /api/assignFriendId
     - POST /api/lookupFriendByCode
     - POST /api/adminRemoveLeaderboardEntry
     - POST /api/adminSetUserBan
     - POST /api/exportMyAccountData
     - POST /api/deleteMyAccount
   ------------------------------------------------------------- */

import { createRouter } from './router/router.js';
import { handleHealth } from './handlers/health.js';
import { handleStartGameSession, handleSubmitGameRun } from './handlers/runs.js';
import {
    handleClaimDailyReward,
    handleUnlockSkin,
    handleUnlockAbility,
    handleUpdateProfile
} from './handlers/economy.js';
import {
    handleSendFriendRequest,
    handleAcceptFriendRequest,
    handleDeclineFriendRequest,
    handleCancelFriendRequest,
    handleRemoveFriend,
    handleAssignFriendId,
    handleLookupFriendByCode
} from './handlers/social.js';
import {
    handleAdminRemoveLeaderboardEntry,
    handleAdminSetUserBan
} from './handlers/admin.js';
import {
    handleExportMyAccountData,
    handleDeleteMyAccount
} from './handlers/privacy.js';

const routeRequest = createRouter([
    { method: 'GET',  path: '/health',                          handler: handleHealth },
    { method: 'POST', path: '/api/startGameSession',            handler: handleStartGameSession },
    { method: 'POST', path: '/api/submitGameRun',               handler: handleSubmitGameRun },
    { method: 'POST', path: '/api/claimDailyReward',            handler: handleClaimDailyReward },
    { method: 'POST', path: '/api/unlockSkin',                  handler: handleUnlockSkin },
    { method: 'POST', path: '/api/unlockAbility',               handler: handleUnlockAbility },
    { method: 'POST', path: '/api/updateProfile',               handler: handleUpdateProfile },
    { method: 'POST', path: '/api/sendFriendRequest',           handler: handleSendFriendRequest },
    { method: 'POST', path: '/api/acceptFriendRequest',         handler: handleAcceptFriendRequest },
    { method: 'POST', path: '/api/declineFriendRequest',        handler: handleDeclineFriendRequest },
    { method: 'POST', path: '/api/cancelFriendRequest',         handler: handleCancelFriendRequest },
    { method: 'POST', path: '/api/removeFriend',                handler: handleRemoveFriend },
    { method: 'POST', path: '/api/assignFriendId',              handler: handleAssignFriendId },
    { method: 'POST', path: '/api/lookupFriendByCode',          handler: handleLookupFriendByCode },
    { method: 'POST', path: '/api/adminRemoveLeaderboardEntry', handler: handleAdminRemoveLeaderboardEntry },
    { method: 'POST', path: '/api/adminSetUserBan',             handler: handleAdminSetUserBan },
    { method: 'POST', path: '/api/exportMyAccountData',         handler: handleExportMyAccountData },
    { method: 'POST', path: '/api/deleteMyAccount',             handler: handleDeleteMyAccount }
]);

export default {
    async fetch(request, env, ctx) {
        return routeRequest(request, env, ctx);
    }
};
