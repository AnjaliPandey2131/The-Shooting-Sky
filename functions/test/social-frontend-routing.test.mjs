/* -------------------------------------------------------------
   SHOOTING SKY — Phase 2E Step 3: Frontend Social Routing Tests
   Verifies all 7 social operations in js/db.js route strictly to:
     - legacy path when USE_TRUSTED_BACKEND === false
     - backend callable wrapper ONLY when USE_TRUSTED_BACKEND === true
   Zero external packages; zero live network calls.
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

test('FE-SOC-1. Safety flags remain false in js/db.js', () => {
    assert.match(dbSource, /export const USE_TRUSTED_BACKEND\s*=\s*false\s*;/);
});

test('FE-SOC-2. All 5 social ops + Friend ID lookup gate strictly on USE_TRUSTED_BACKEND and return backend wrapper directly', () => {
    const expectedMappings = [
        ['findPlayerByFriendId', 'lookupFriendByCodeViaBackend'],
        ['sendFriendRequest', 'sendFriendRequestViaBackend'],
        ['acceptFriendRequest', 'acceptFriendRequestViaBackend'],
        ['declineFriendRequest', 'declineFriendRequestViaBackend'],
        ['cancelFriendRequest', 'cancelFriendRequestViaBackend'],
        ['removeFriend', 'removeFriendViaBackend']
    ];

    for (const [fnName, wrapperName] of expectedMappings) {
        const body = extractFunctionBody(dbSource, fnName);
        const guardRe = new RegExp(`if\\s*\\(\\s*USE_TRUSTED_BACKEND\\s*\\)\\s*\\{\\s*return\\s+${wrapperName}\\(`);
        assert.match(body, guardRe, `${fnName} must return ${wrapperName}(...) immediately when USE_TRUSTED_BACKEND is true`);
        // Verify wrapper appears exactly once in function body (no duplicate calls)
        const occurrences = (body.match(new RegExp(`${wrapperName}\\(`, 'g')) || []).length;
        assert.equal(occurrences, 1, `${fnName} must invoke ${wrapperName} exactly once`);
    }
});

test('FE-SOC-3. createOrUpdateUser calls assignFriendIdViaBackend safely for new & missing-ID users only when flag is true', () => {
    const body = extractFunctionBody(dbSource, 'createOrUpdateUser');
    // New profile: empty friendId when trusted backend active, then safe try/catch assignFriendIdViaBackend()
    assert.match(body, /const friendId\s*=\s*USE_TRUSTED_BACKEND\s*\?\s*''\s*:\s*generateFriendCode\(/);
    // Returning user: preserves existing.friendId; only assigns if missing
    assert.match(body, /if\s*\(\s*!existing\.friendId\s*&&\s*!USE_TRUSTED_BACKEND\s*\)/);
    assert.match(body, /if\s*\(\s*!existing\.friendId\s*&&\s*USE_TRUSTED_BACKEND\s*\)/);
    const assignCalls = (body.match(/assignFriendIdViaBackend\(\)/g) || []).length;
    assert.equal(assignCalls, 2, 'Expected exactly 2 guarded assignFriendIdViaBackend() sites (new profile & returning missing-ID)');
});
