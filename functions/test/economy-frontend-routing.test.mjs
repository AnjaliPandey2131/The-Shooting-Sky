/* -------------------------------------------------------------
   SHOOTING SKY — Phase 2G Step 2: Economy/Profile Frontend Routing
   Verifies all 7 remaining economy/profile functions in js/db.js
   route strictly to their existing trusted backend callable wrappers
   when USE_TRUSTED_BACKEND === true, and preserve legacy code when false.
   ------------------------------------------------------------- */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbPath = path.resolve(__dirname, '../../js/db.js');
const dbSource = fs.readFileSync(dbPath, 'utf8');

function extractFunctionBody(src, fnName) {
    const startIdx = src.indexOf(`export async function ${fnName}(`);
    assert.ok(startIdx !== -1, `Function ${fnName} not found in js/db.js`);
    const nextExportIdx = src.indexOf('\nexport ', startIdx + 1);
    return src.slice(startIdx, nextExportIdx === -1 ? src.length : nextExportIdx);
}

test('FE-ECON-1. Safety flag USE_TRUSTED_BACKEND remains false', () => {
    assert.match(dbSource, /export const USE_TRUSTED_BACKEND\s*=\s*false\s*;/);
});

test('FE-ECON-2. All 7 economy/profile functions gate strictly on USE_TRUSTED_BACKEND and return without falling through to Firestore writes', () => {
    const checks = [
        ['claimDailyReward', /await\s+claimDailyRewardViaBackend\(\)/, /return\s+\{[\s\S]*dailyRewardState:/],
        ['unlockAndEquipAbility', /await\s+unlockAbilityViaBackend\(abilityId\)/, /return\s+\{[\s\S]*selectedAbility:/],
        ['equipAbility', /return\s+updateProfileViaBackend\(\{\s*selectedAbility:\s*abilityId\s*\}\)/, null],
        ['saveSelectedWorld', /return\s+updateProfileViaBackend\(\{\s*selectedWorld:\s*worldId\s*\}\)/, null],
        ['unlockAndEquipSkin', /await\s+unlockSkinViaBackend\(skinId\)/, /return\s+\{[\s\S]*selectedSkin:/],
        ['equipSkin', /return\s+updateProfileViaBackend\(\{\s*selectedSkin:\s*skinId\s*\}\)/, null],
        ['updatePlayerDisplayName', /return\s+updateProfileViaBackend\(\{\s*displayName:\s*newName\s*\}\)/, null]
    ];

    for (const [fnName, callRe, shapeRe] of checks) {
        const body = extractFunctionBody(dbSource, fnName);
        assert.match(body, /if\s*\(\s*USE_TRUSTED_BACKEND\s*\)\s*\{/, `${fnName} missing USE_TRUSTED_BACKEND guard`);
        assert.match(body, callRe, `${fnName} must call its existing trusted backend wrapper`);
        if (shapeRe) {
            assert.match(body, shapeRe, `${fnName} must preserve legacy UI return shape`);
        }
        // Verify client `cost` parameter is NEVER passed to unlock wrappers
        assert.doesNotMatch(body, /unlock(?:Skin|Ability)ViaBackend\([^)]*cost/, `${fnName} must never pass client cost to server`);
    }
});

test('FE-ECON-3. Legacy Firestore fallback paths remain intact for USE_TRUSTED_BACKEND === false', () => {
    assert.match(extractFunctionBody(dbSource, 'claimDailyReward'), /runTransaction\(db,/);
    assert.match(extractFunctionBody(dbSource, 'unlockAndEquipAbility'), /runTransaction\(db,/);
    assert.match(extractFunctionBody(dbSource, 'unlockAndEquipSkin'), /runTransaction\(db,/);
    assert.match(extractFunctionBody(dbSource, 'equipAbility'), /updateDoc\(userRef\(uid\)/);
    assert.match(extractFunctionBody(dbSource, 'equipSkin'), /updateDoc\(userRef\(uid\)/);
    assert.match(extractFunctionBody(dbSource, 'saveSelectedWorld'), /updateDoc\(userRef\(uid\)/);
    assert.match(extractFunctionBody(dbSource, 'updatePlayerDisplayName'), /updateDoc\(userRef\(uid\)/);
});
