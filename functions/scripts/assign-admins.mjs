/* -------------------------------------------------------------
   SHOOTING SKY — One-Time Trusted Admin Custom Claims Script
   Run LOCALLY in a trusted environment with GOOGLE_APPLICATION_CREDENTIALS
   set outside this repository. NEVER commit service account JSON files.

   Usage (PowerShell):
     $env:GOOGLE_APPLICATION_CREDENTIALS="C:\path\to\serviceAccount.json"
     $env:ADMIN_UID_1="<owner-firebase-uid>"
     $env:ADMIN_UID_2="<brother-firebase-uid>"
     node functions/scripts/assign-admins.mjs
   ------------------------------------------------------------- */

import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const uid1 = (process.env.ADMIN_UID_1 || '').trim();
const uid2 = (process.env.ADMIN_UID_2 || '').trim();

if (!uid1 || !uid2 || uid1 === uid2) {
    console.error('ERROR: Provide two distinct, exact Firebase Auth UIDs via ADMIN_UID_1 and ADMIN_UID_2.');
    process.exit(1);
}

initializeApp({ credential: applicationDefault() });
const auth = getAuth();

for (const uid of [uid1, uid2]) {
    await auth.setCustomUserClaims(uid, { admin: true, role: 'admin' });
    await auth.revokeRefreshTokens(uid);
    console.log(`Assigned admin custom claim to UID: ${uid}`);
}
console.log('Done. Both admins must sign out and sign back in to receive the new ID token.');
