/* -------------------------------------------------------------
   SHOOTING SKY — Firebase App Check Policy & Monitoring Helper
   Starts strictly in MONITORING MODE (`enforceAppCheck: false`).
   Do NOT flip `enforceAppCheck` to `true` until Console metrics
   confirm legitimate traffic and all 7 checklist items pass.
   ------------------------------------------------------------- */

export const APP_CHECK_MODE = Object.freeze({
    MONITORING: 'monitoring',
    ENFORCED: 'enforced'
});

export const REQUIRED_VERIFICATION_SERVICES = Object.freeze([
    'googleAuth',
    'firestoreReads',
    'firestoreWrites',
    'cloudFunctions',
    'leaderboards',
    'friendRequests',
    'communityOperations'
]);

/**
 * Current runtime policy: MONITORING MODE.
 * Change `enforceAppCheck` to `true` ONLY after monitoring verifies
 * legitimate traffic in Firebase Console → App Check.
 */
export const APP_CHECK_POLICY = Object.freeze({
    mode: APP_CHECK_MODE.MONITORING,
    enforceAppCheck: false,
    minMonitoringDays: 7,
    provider: 'recaptcha_v3',
    requiredServices: REQUIRED_VERIFICATION_SERVICES
});

/**
 * Builds Cloud Functions v2 `onCall` options with explicit App Check state.
 */
export function getCallableOptions(overrides = {}, policy = APP_CHECK_POLICY) {
    return {
        enforceAppCheck: Boolean(policy.enforceAppCheck),
        ...overrides
    };
}

/**
 * Inspects App Check context on incoming callable requests for
 * monitoring logs without blocking legitimate users or logging raw tokens.
 */
export function inspectAppCheckSignal(request, operation = 'unknown', policy = APP_CHECK_POLICY) {
    const hasAppCheck = Boolean(request && request.app && request.app.appId);
    const enforced = Boolean(policy.enforceAppCheck);
    return {
        operation: String(operation),
        mode: enforced ? APP_CHECK_MODE.ENFORCED : APP_CHECK_MODE.MONITORING,
        verified: hasAppCheck,
        appId: hasAppCheck ? String(request.app.appId) : null,
        alreadyConsumed: Boolean(request?.app?.alreadyConsumed),
        wouldBlock: !hasAppCheck,
        blocked: enforced && !hasAppCheck
    };
}

/**
 * Evaluates whether all required services have been verified before
 * enabling production App Check enforcement.
 */
export function evaluateAppCheckReadiness(statusMap = {}, policy = APP_CHECK_POLICY) {
    const missing = [];
    for (const key of policy.requiredServices) {
        if (statusMap[key] !== true) {
            missing.push(key);
        }
    }
    return {
        readyForEnforcement: missing.length === 0,
        missingServices: missing,
        checkedCount: policy.requiredServices.length - missing.length,
        totalRequired: policy.requiredServices.length
    };
}
