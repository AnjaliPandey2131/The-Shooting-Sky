/* -------------------------------------------------------------
   SHOOTING SKY — Step 7: Firebase Environment Separation Tests
   Verifies js/firebase.js selects Production by default, Staging
   ONLY on `?firebaseEnv=staging`, fails closed on misconfigured
   Staging, prevents duplicate/cross-env initialization, preserves
   all exports, and verifies vercel.json CSP frame-src update.
   Zero external packages; zero network calls to Firebase.
   ------------------------------------------------------------- */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');
const firebaseJsPath = path.join(rootDir, 'js/firebase.js');
const vercelJsonPath = path.join(rootDir, 'vercel.json');
const dbJsPath = path.join(rootDir, 'js/db.js');
const authJsPath = path.join(rootDir, 'js/auth.js');
const appCheckCfgPath = path.join(rootDir, 'functions/lib/appCheckConfig.js');

const firebaseSrc = fs.readFileSync(firebaseJsPath, 'utf8');
const vercelRaw = fs.readFileSync(vercelJsonPath, 'utf8');

/**
 * Executes the real js/firebase.js module with mocked Firebase SDK imports
 * and a simulated window.location.search (zero network calls).
 */
async function loadFirebaseModuleWithStubs({ search = '', existingApps = [], overrideStaging = null } = {}) {
    let source = firebaseSrc;
    if (overrideStaging !== null) {
        source = source.replace(
            /const STAGING_CONFIG = \{[\s\S]*?\};/,
            `const STAGING_CONFIG = ${JSON.stringify(overrideStaging)};`
        );
    }

    const calls = {
        initializeApp: [],
        getApp: 0,
        getAuth: 0,
        getFirestore: 0,
        getFunctions: 0,
        initializeAppCheck: 0
    };

    const appStubs = {
        initializeApp(cfg) {
            calls.initializeApp.push(cfg);
            return { name: '[DEFAULT]', options: cfg };
        },
        getApps() {
            return existingApps;
        },
        getApp() {
            calls.getApp += 1;
            return existingApps[0];
        }
    };

    const authStubs = {
        getAuth(app) {
            calls.getAuth += 1;
            return { service: 'auth', projectId: app.options.projectId };
        }
    };

    const fsStubs = {
        getFirestore(app) {
            calls.getFirestore += 1;
            return { service: 'firestore', projectId: app.options.projectId };
        }
    };

    const fnStubs = {
        getFunctions(app) {
            calls.getFunctions += 1;
            return { service: 'functions', projectId: app.options.projectId };
        }
    };

    const appCheckStubs = {
        initializeAppCheck() {
            calls.initializeAppCheck += 1;
            return { service: 'appCheck' };
        },
        ReCaptchaV3Provider: class ReCaptchaV3Provider {}
    };

    // Strip static import lines and inject local stubs (keeps all real module logic verbatim).
    const runnable = source
        .replace(/import\s+[\s\S]*?from\s+['"]https:\/\/www\.gstatic\.com\/firebasejs\/10\.14\.1\/[^'"]+['"];\s*/g, '')
        .replace(/\bexport\s+const\s+/g, 'const ')
        .replace(/\bexport\s+function\s+/g, 'function ')
        .replace(/\bexport\s*\{[^}]*\};\s*/g, '');

    const wrapped = `
        const { initializeApp, getApps, getApp } = __appStubs;
        const { getAuth } = __authStubs;
        const { getFirestore } = __fsStubs;
        const { getFunctions } = __fnStubs;
        const { initializeAppCheck, ReCaptchaV3Provider } = __appCheckStubs;
        ${runnable}
        __exports.FIREBASE_ENV = FIREBASE_ENV;
        __exports.app = app;
        __exports.appCheck = appCheck;
        __exports.getAppCheckStatus = getAppCheckStatus;
        __exports.auth = auth;
        __exports.db = db;
        __exports.functions = functions;
    `;

    const exportsObj = {};
    const context = vm.createContext({
        window: { location: { search, hostname: 'localhost' } },
        self: {},
        URLSearchParams,
        console,
        __appStubs: appStubs,
        __authStubs: authStubs,
        __fsStubs: fsStubs,
        __fnStubs: fnStubs,
        __appCheckStubs: appCheckStubs,
        __exports: exportsObj
    });

    new vm.Script(wrapped, { filename: 'js/firebase.js' }).runInContext(context);
    return { exports: exportsObj, calls };
}

test('ENV-1. Default URL selects Production with unchanged config', async () => {
    for (const search of ['', '?', '?foo=bar', '?firebaseEnv=production', '?firebaseEnv=other', '?firebaseEnv=STAGING']) {
        const { exports, calls } = await loadFirebaseModuleWithStubs({ search });
        assert.equal(exports.FIREBASE_ENV, 'production', `Expected production for search="${search}"`);
        assert.equal(calls.initializeApp.length, 1);
        const cfg = calls.initializeApp[0];
        assert.equal(cfg.projectId, 'shooting-sky-11975');
        assert.equal(cfg.authDomain, 'shooting-sky-11975.firebaseapp.com');
        assert.equal(cfg.storageBucket, 'shooting-sky-11975.firebasestorage.app');
        assert.equal(cfg.messagingSenderId, '460829110993');
        assert.equal(cfg.appId, '1:460829110993:web:93c83b5632bde407650bf0');
        assert.equal(typeof cfg.apiKey, 'string');
        assert.ok(cfg.apiKey.length > 20);
        assert.equal(exports.auth.projectId, 'shooting-sky-11975');
        assert.equal(exports.db.projectId, 'shooting-sky-11975');
        assert.equal(exports.functions.projectId, 'shooting-sky-11975');
    }
});

test('ENV-2. Explicit ?firebaseEnv=staging selects Staging config', async () => {
    for (const search of ['?firebaseEnv=staging', '?foo=1&firebaseEnv=staging&bar=2']) {
        const { exports, calls } = await loadFirebaseModuleWithStubs({ search });
        assert.equal(exports.FIREBASE_ENV, 'staging', `Expected staging for search="${search}"`);
        assert.equal(calls.initializeApp.length, 1);
        const cfg = calls.initializeApp[0];
        assert.equal(cfg.projectId, 'shooting-sky-staging');
        assert.equal(cfg.authDomain, 'shooting-sky-staging.firebaseapp.com');
        assert.equal(cfg.storageBucket, 'shooting-sky-staging.firebasestorage.app');
        assert.equal(cfg.messagingSenderId, '301480363304');
        assert.equal(cfg.appId, '1:301480363304:web:b4ee4d0c2c9cb5bca2bc1d');
        assert.equal(typeof cfg.apiKey, 'string');
        assert.ok(cfg.apiKey.length > 20);
        assert.equal(exports.auth.projectId, 'shooting-sky-staging');
        assert.equal(exports.db.projectId, 'shooting-sky-staging');
        assert.equal(exports.functions.projectId, 'shooting-sky-staging');
    }
});

test('ENV-3. Misconfigured Staging fails loudly instead of falling back to Production', async () => {
    await assert.rejects(
        () => loadFirebaseModuleWithStubs({
            search: '?firebaseEnv=staging',
            overrideStaging: { projectId: 'shooting-sky-staging', apiKey: '' }
        }),
        /Missing or invalid "apiKey" in staging configuration/
    );
    await assert.rejects(
        () => loadFirebaseModuleWithStubs({
            search: '?firebaseEnv=staging',
            overrideStaging: {
                apiKey: 'dummy',
                authDomain: 'shooting-sky-11975.firebaseapp.com',
                projectId: 'shooting-sky-11975',
                storageBucket: 'shooting-sky-11975.firebasestorage.app',
                messagingSenderId: '460829110993',
                appId: '1:460829110993:web:93c83b5632bde407650bf0'
            }
        }),
        /staging configuration projectId mismatch/
    );
});

test('ENV-4. Reuses existing matching app (no duplicate init) and rejects cross-env reuse', async () => {
    const existingProd = [{ name: '[DEFAULT]', options: { projectId: 'shooting-sky-11975' } }];
    const reuse = await loadFirebaseModuleWithStubs({ search: '', existingApps: existingProd });
    assert.equal(reuse.calls.initializeApp.length, 0);
    assert.equal(reuse.calls.getApp, 1);
    assert.equal(reuse.exports.app.options.projectId, 'shooting-sky-11975');

    await assert.rejects(
        () => loadFirebaseModuleWithStubs({ search: '?firebaseEnv=staging', existingApps: existingProd }),
        /cannot reuse for "staging"/
    );
});

test('ENV-5. Exports, SDK imports & consumer compatibility preserved', () => {
    assert.match(firebaseSrc, /firebasejs\/10\.14\.1\/firebase-app\.js/);
    assert.match(firebaseSrc, /firebasejs\/10\.14\.1\/firebase-auth\.js/);
    assert.match(firebaseSrc, /firebasejs\/10\.14\.1\/firebase-firestore\.js/);
    assert.match(firebaseSrc, /firebasejs\/10\.14\.1\/firebase-functions\.js/);
    assert.match(firebaseSrc, /firebasejs\/10\.14\.1\/firebase-app-check\.js/);
    assert.match(firebaseSrc, /export const FIREBASE_ENV\b/);
    assert.match(firebaseSrc, /export \{ app, appCheck \};/);
    assert.match(firebaseSrc, /export function getAppCheckStatus\(/);
    assert.match(firebaseSrc, /export const auth\b/);
    assert.match(firebaseSrc, /export const db\b/);
    assert.match(firebaseSrc, /export const functions\b/);

    // Consumer imports remain compatible
    const authSrc = fs.readFileSync(authJsPath, 'utf8');
    const dbSrc = fs.readFileSync(dbJsPath, 'utf8');
    assert.match(authSrc, /import \{ auth \}\s+from '\.\/firebase\.js';/);
    assert.match(dbSrc, /import \{ db, functions \} from '\.\/firebase\.js';/);

    // Single initializeApp() call site
    const initCalls = (firebaseSrc.match(/\binitializeApp\(/g) || []).length;
    assert.equal(initCalls, 1, 'initializeApp() should appear at exactly one call site');
});

test('ENV-6. vercel.json CSP allows both prod & staging auth frames while preserving all directives', () => {
    const vj = JSON.parse(vercelRaw);
    assert.equal(vj.rewrites.length, 1);
    assert.equal(vj.rewrites[0].destination, '/index.html');

    const headers = vj.headers[0].headers;
    assert.equal(headers.length, 6);
    const csp = headers.find((h) => h.key === 'Content-Security-Policy')?.value || '';
    const frameSrc = csp.split(';').map((s) => s.trim()).find((d) => d.startsWith('frame-src ')) || '';
    assert.ok(frameSrc.includes('https://shooting-sky-11975.firebaseapp.com'), 'prod frame-src missing');
    assert.ok(frameSrc.includes('https://shooting-sky-staging.firebaseapp.com'), 'staging frame-src missing');
    assert.ok(frameSrc.includes('https://accounts.google.com'), 'accounts.google.com frame-src missing');
    assert.ok(frameSrc.includes('https://www.google.com'), 'www.google.com frame-src missing');
    assert.ok(frameSrc.includes('https://recaptcha.google.com'), 'recaptcha.google.com frame-src missing');
    assert.ok(csp.includes("object-src 'none'"));
    assert.ok(csp.includes("frame-ancestors 'none'"));
    assert.ok(csp.includes("base-uri 'self'"));
    assert.ok(csp.includes("form-action 'self'"));
});

test('ENV-7. Safety flags remain unchanged (USE_TRUSTED_BACKEND=false, enforceAppCheck=false, empty site key)', () => {
    const dbSrc = fs.readFileSync(dbJsPath, 'utf8');
    const acSrc = fs.readFileSync(appCheckCfgPath, 'utf8');
    assert.match(dbSrc, /export const USE_TRUSTED_BACKEND\s*=\s*false\s*;/);
    assert.match(acSrc, /enforceAppCheck:\s*false\b/);
    assert.match(firebaseSrc, /recaptchaV3SiteKey:\s*''/);
});
