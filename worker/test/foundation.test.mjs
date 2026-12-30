/* -------------------------------------------------------------
   SHOOTING SKY — Cloudflare Worker Foundation Tests (Phase 1)
   Uses ONLY Node.js 22 built-ins (node:test, node:assert/strict).
   ------------------------------------------------------------- */

import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';

const LOCAL_ENV = {
    ENVIRONMENT: 'local',
    ALLOWED_ORIGINS: 'http://localhost:8000,http://127.0.0.1:8000'
};

test('W1. GET /health returns HTTP 200 with expected JSON format & allowed CORS origin', async () => {
    const req = new Request('http://127.0.0.1:8787/health', {
        method: 'GET',
        headers: { Origin: 'http://localhost:8000' }
    });
    const res = await worker.fetch(req, LOCAL_ENV, {});
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Content-Type'), 'application/json; charset=utf-8');
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'http://localhost:8000');
    assert.equal(res.headers.get('X-Content-Type-Options'), 'nosniff');
    assert.equal(res.headers.get('Vary'), 'Origin');

    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.service, 'shooting-sky-worker');
    assert.equal(body.status, 'running');
    assert.equal(body.environment, 'local');
    assert.equal(typeof body.timestamp, 'string');
    assert.ok(!Number.isNaN(Date.parse(body.timestamp)));
});

test('W2. Disallowed origin does NOT receive Access-Control-Allow-Origin header', async () => {
    const req = new Request('http://127.0.0.1:8787/health', {
        method: 'GET',
        headers: { Origin: 'https://evil.example' }
    });
    const res = await worker.fetch(req, LOCAL_ENV, {});
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), null);
});

test('W3. Unknown route returns HTTP 404 JSON error', async () => {
    const req = new Request('http://127.0.0.1:8787/does-not-exist', { method: 'GET' });
    const res = await worker.fetch(req, LOCAL_ENV, {});
    assert.equal(res.status, 404);
    assert.equal(res.headers.get('Content-Type'), 'application/json; charset=utf-8');
    const body = await res.json();
    assert.equal(body.ok, false);
    assert.equal(body.error?.status, 'NOT_FOUND');
});

test('W4. Unsupported HTTP method on /health returns HTTP 405 with Allow header', async () => {
    const req = new Request('http://127.0.0.1:8787/health', { method: 'POST' });
    const res = await worker.fetch(req, LOCAL_ENV, {});
    assert.equal(res.status, 405);
    assert.equal(res.headers.get('Allow'), 'GET, OPTIONS');
    assert.equal(res.headers.get('Content-Type'), 'application/json; charset=utf-8');
    const body = await res.json();
    assert.equal(body.ok, false);
    assert.equal(body.error?.status, 'METHOD_NOT_ALLOWED');
});

test('W5. OPTIONS preflight on /health returns 204 with allowed CORS headers', async () => {
    const req = new Request('http://127.0.0.1:8787/health', {
        method: 'OPTIONS',
        headers: { Origin: 'http://127.0.0.1:8000' }
    });
    const res = await worker.fetch(req, LOCAL_ENV, {});
    assert.equal(res.status, 204);
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'http://127.0.0.1:8000');
    assert.equal(res.headers.get('Access-Control-Allow-Methods'), 'GET, OPTIONS');
    assert.match(res.headers.get('Access-Control-Allow-Headers') || '', /Authorization/);
});

test('W6. OPTIONS preflight on unknown route returns HTTP 404 JSON error', async () => {
    const req = new Request('http://127.0.0.1:8787/unknown', {
        method: 'OPTIONS',
        headers: { Origin: 'http://localhost:8000' }
    });
    const res = await worker.fetch(req, LOCAL_ENV, {});
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(body.ok, false);
    assert.equal(body.error?.status, 'NOT_FOUND');
});
