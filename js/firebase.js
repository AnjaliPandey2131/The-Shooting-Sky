/* -------------------------------------------------------------
   SHOOTING STARS - Firebase Initialisation
   Single-instance Firebase setup. Supports safe Production
   (default) and Staging (`?firebaseEnv=staging`) selection.
   ------------------------------------------------------------- */

import { initializeApp, getApps, getApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import { getAuth }              from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import { getFirestore }         from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { getFunctions }         from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-functions.js';
import {
    initializeAppCheck,
    ReCaptchaV3Provider
}                               from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app-check.js';

// ── Firebase Web App configurations ─────────────────────────────────────────
// NEVER put Admin SDK / service-account private keys here.
// This file is safe for the browser; it only uses public web configs.
const PROD_CONFIG = {
    apiKey:            "AIzaSyCHRKWSrbrByMBm731TRxPhLhp3VAK-vWM",
    authDomain:        "shooting-sky-11975.firebaseapp.com",
    projectId:         "shooting-sky-11975",
    storageBucket:     "shooting-sky-11975.firebasestorage.app",
    messagingSenderId: "460829110993",
    appId:             "1:460829110993:web:93c83b5632bde407650bf0"
};

const STAGING_CONFIG = {
    apiKey:            "AIzaSyBlCygV2VDQnq-gTJ64IJZhvMp6uGQyfe8",
    authDomain:        "shooting-sky-staging.firebaseapp.com",
    projectId:         "shooting-sky-staging",
    storageBucket:     "shooting-sky-staging.firebasestorage.app",
    messagingSenderId: "301480363304",
    appId:             "1:301480363304:web:b4ee4d0c2c9cb5bca2bc1d"
};

const REQUIRED_CONFIG_KEYS = ['apiKey', 'authDomain', 'projectId', 'storageBucket', 'messagingSenderId', 'appId'];

function _assertValidConfig(config, envName) {
    if (!config || typeof config !== 'object') {
        throw new Error(`[Firebase] Invalid ${envName} configuration object.`);
    }
    for (const key of REQUIRED_CONFIG_KEYS) {
        if (typeof config[key] !== 'string' || !config[key].trim()) {
            throw new Error(`[Firebase] Missing or invalid "${key}" in ${envName} configuration.`);
        }
    }
    const expectedProjectId = envName === 'staging' ? 'shooting-sky-staging' : 'shooting-sky-11975';
    if (config.projectId !== expectedProjectId) {
        throw new Error(`[Firebase] ${envName} configuration projectId mismatch: expected "${expectedProjectId}".`);
    }
}

function _selectFirebaseEnvironment(search = '') {
    try {
        const params = new URLSearchParams(search);
        return params.get('firebaseEnv') === 'staging' ? 'staging' : 'production';
    } catch {
        return 'production';
    }
}

// Select Staging ONLY on explicit `?firebaseEnv=staging`; default to Production otherwise.
export const FIREBASE_ENV = _selectFirebaseEnvironment(
    typeof window !== 'undefined' && window.location ? window.location.search : ''
);

// Fail loudly if the requested environment's configuration is invalid (never silently fall back).
const firebaseConfig = FIREBASE_ENV === 'staging' ? STAGING_CONFIG : PROD_CONFIG;
_assertValidConfig(firebaseConfig, FIREBASE_ENV);

// Single-instance guard: prevent duplicate initialization or cross-environment app reuse.
const existingApps = getApps();
if (existingApps.length > 0 && existingApps[0].options?.projectId !== firebaseConfig.projectId) {
    throw new Error(
        `[Firebase] Existing app initialized for "${existingApps[0].options?.projectId}", cannot reuse for "${FIREBASE_ENV}" ("${firebaseConfig.projectId}").`
    );
}
const app = existingApps.length > 0 ? getApp() : initializeApp(firebaseConfig);

// ── Firebase App Check (Monitoring Mode) ────────────────────────────────────
// Paste ONLY your PUBLIC reCAPTCHA v3 Site Key below (never the Secret Key).
// The Secret Key belongs strictly inside Firebase Console → App Check.
// Leave `recaptchaV3SiteKey` empty until you register the site key in Console.
const APP_CHECK_CONFIG = {
    mode: 'monitoring',          // Switch enforcement ON in Firebase Console only after monitoring
    recaptchaV3SiteKey: '',      // e.g. '6Lc...' (PUBLIC site key only)
    enableLocalDebug: false      // Set true ONLY for local Emulator / localhost testing
};

let appCheck = null;
const _appCheckStatus = {
    initialized: false,
    mode: APP_CHECK_CONFIG.mode,
    provider: 'recaptcha_v3',
    reason: 'not-configured'
};

try {
    const isLocalHost = typeof window !== 'undefined' &&
        (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

    if (APP_CHECK_CONFIG.recaptchaV3SiteKey) {
        if (isLocalHost && APP_CHECK_CONFIG.enableLocalDebug) {
            // Never active on production domains
            self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
        }
        appCheck = initializeAppCheck(app, {
            provider: new ReCaptchaV3Provider(APP_CHECK_CONFIG.recaptchaV3SiteKey),
            isTokenAutoRefreshEnabled: true
        });
        _appCheckStatus.initialized = true;
        _appCheckStatus.reason = 'active';
    }
} catch (err) {
    // Monitoring mode: never block legitimate players if App Check fails to load
    _appCheckStatus.reason = 'init-error';
    console.warn('[AppCheck] Initialization skipped in monitoring mode:', err?.message || err);
}

export function getAppCheckStatus() {
    return { ..._appCheckStatus };
}

export { app, appCheck };
export const auth      = getAuth(app);
export const db        = getFirestore(app);
export const functions = getFunctions(app);
