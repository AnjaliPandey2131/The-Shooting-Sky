/* -------------------------------------------------------------
   SHOOTING SKY — Phase 2C Step 3: File-Based Emulator Smoke Test
   Uses ONLY Node.js built-ins (node:test, node:assert/strict, fetch).
   Strictly targets local `demo-shooting-sky` emulators — zero writes,
   zero real accounts, zero cloud access.
   ------------------------------------------------------------- */

import test from 'node:test';
import assert from 'node:assert/strict';

const PROJECT_ID = 'demo-shooting-sky';
const TIMEOUT_MS = 5000;
const FIRESTORE_TIMEOUT_MS = 15000;
const FUNCTIONS_TIMEOUT_MS = 15000;

test('A. Authentication Emulator responds at 127.0.0.1:9099', async () => {
    const res = await fetch('http://127.0.0.1:9099/', {
        method: 'GET',
        signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    const body = await res.json();
    assert.equal(res.status, 200, `Expected HTTP 200 from Auth Emulator, got ${res.status}`);
    assert.equal(body?.authEmulator?.ready, true, 'Expected authEmulator.ready === true');
});

test('B. Firestore Emulator responds (read-only) at 127.0.0.1:8080', async () => {
    // Use a valid non-reserved document ID (IDs matching __*__ are reserved by Firestore).
    const url = `http://127.0.0.1:8080/v1/projects/${PROJECT_ID}/databases/(default)/documents/publicProfiles/smoke-nonexistent-doc`;
    const res = await fetch(url, {
        method: 'GET',
        signal: AbortSignal.timeout(FIRESTORE_TIMEOUT_MS)
    });
    const rawBody = await res.text();
    // Legitimate missing document (404) or security rule denial (403); never accept 400.
    assert.ok(
        [403, 404].includes(res.status),
        `Expected HTTP 403 or 404 from Firestore Emulator, got ${res.status}: ${rawBody}`
    );
});

test('C. Functions Emulator startGameSession rejects unauthenticated request cleanly', async () => {
    const url = `http://127.0.0.1:5001/${PROJECT_ID}/us-central1/startGameSession`;
    const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: { mode: 'classic', worldId: 'earth' } }),
        signal: AbortSignal.timeout(FUNCTIONS_TIMEOUT_MS)
    });
    const rawBody = await res.text();
    let body = null;
    try { body = JSON.parse(rawBody); } catch {}
    assert.equal(
        res.status,
        401,
        `Expected HTTP 401 UNAUTHENTICATED from unauthenticated startGameSession, got ${res.status}: ${rawBody}`
    );
    assert.equal(
        body?.error?.status,
        'UNAUTHENTICATED',
        `Expected callable error.status === UNAUTHENTICATED, got ${rawBody}`
    );
});
