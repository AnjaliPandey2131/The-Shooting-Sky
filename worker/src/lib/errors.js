/* -------------------------------------------------------------
   SHOOTING SKY — Cloudflare Worker Backend Error Model
   Consistent internal error taxonomy & safe public error mapping.
   Never exposes raw secrets, tokens, private keys, or stack traces.
   ------------------------------------------------------------- */

export const ERROR_SPECS = Object.freeze({
    'invalid-argument': Object.freeze({ httpStatus: 400, status: 'INVALID_ARGUMENT', defaultMessage: 'Invalid request.' }),
    'unauthenticated': Object.freeze({ httpStatus: 401, status: 'UNAUTHENTICATED', defaultMessage: 'Authentication required.' }),
    'permission-denied': Object.freeze({ httpStatus: 403, status: 'PERMISSION_DENIED', defaultMessage: 'Permission denied.' }),
    'not-found': Object.freeze({ httpStatus: 404, status: 'NOT_FOUND', defaultMessage: 'Requested resource not found.' }),
    'already-exists': Object.freeze({ httpStatus: 409, status: 'ALREADY_EXISTS', defaultMessage: 'Resource already exists.' }),
    'aborted': Object.freeze({ httpStatus: 409, status: 'ABORTED', defaultMessage: 'Transaction conflict. Please retry.' }),
    'failed-precondition': Object.freeze({ httpStatus: 412, status: 'FAILED_PRECONDITION', defaultMessage: 'Request precondition failed.' }),
    'resource-exhausted': Object.freeze({ httpStatus: 429, status: 'RESOURCE_EXHAUSTED', defaultMessage: 'Too many requests. Please wait a moment and try again.' }),
    'unavailable': Object.freeze({ httpStatus: 503, status: 'UNAVAILABLE', defaultMessage: 'Service temporarily unavailable.' }),
    'deadline-exceeded': Object.freeze({ httpStatus: 504, status: 'DEADLINE_EXCEEDED', defaultMessage: 'Upstream request timed out.' }),
    'internal': Object.freeze({ httpStatus: 500, status: 'INTERNAL', defaultMessage: 'Internal server error.' })
});

const GOOGLE_STATUS_TO_CODE = Object.freeze({
    INVALID_ARGUMENT: 'invalid-argument',
    UNAUTHENTICATED: 'unauthenticated',
    PERMISSION_DENIED: 'permission-denied',
    NOT_FOUND: 'not-found',
    ALREADY_EXISTS: 'already-exists',
    ABORTED: 'aborted',
    FAILED_PRECONDITION: 'failed-precondition',
    RESOURCE_EXHAUSTED: 'resource-exhausted',
    UNAVAILABLE: 'unavailable',
    DEADLINE_EXCEEDED: 'deadline-exceeded',
    INTERNAL: 'internal'
});

export class BackendError extends Error {
    constructor(code = 'internal', message = '', options = {}) {
        const spec = ERROR_SPECS[code] || ERROR_SPECS.internal;
        super(message || spec.defaultMessage);
        this.name = 'BackendError';
        this.code = ERROR_SPECS[code] ? code : 'internal';
        this.status = spec.status;
        this.httpStatus = Number.isInteger(options.httpStatus) ? options.httpStatus : spec.httpStatus;
        this.retryable = Boolean(options.retryable);
        this.details = options.details && typeof options.details === 'object' ? { ...options.details } : null;
        this.publicMessage = typeof options.publicMessage === 'string' && options.publicMessage
            ? options.publicMessage
            : spec.defaultMessage;
    }
}

export function isBackendError(err) {
    return err instanceof BackendError;
}

function _codeFromHttpStatus(httpStatus) {
    if (httpStatus === 400) return 'invalid-argument';
    if (httpStatus === 401) return 'unauthenticated';
    if (httpStatus === 403) return 'permission-denied';
    if (httpStatus === 404) return 'not-found';
    if (httpStatus === 409) return 'aborted';
    if (httpStatus === 412) return 'failed-precondition';
    if (httpStatus === 429) return 'resource-exhausted';
    if (httpStatus === 504) return 'deadline-exceeded';
    if (httpStatus === 502 || httpStatus === 503) return 'unavailable';
    return 'internal';
}

/**
 * Extracts Google/Firestore REST error payload without forwarding raw
 * internal diagnostics or sensitive strings to callers.
 */
export function mapFirestoreHttpError(httpStatus, body = null, context = 'Firestore request') {
    const errObj = Array.isArray(body)
        ? body.find((item) => item && item.error)?.error
        : body && typeof body === 'object'
            ? body.error
            : null;
    const googleStatus = typeof errObj?.status === 'string' ? errObj.status.toUpperCase() : '';
    const code = GOOGLE_STATUS_TO_CODE[googleStatus] || _codeFromHttpStatus(httpStatus);
    const retryable = code === 'aborted' || code === 'unavailable' || code === 'deadline-exceeded' || httpStatus === 429 || httpStatus === 502 || httpStatus === 503 || httpStatus === 504;
    const spec = ERROR_SPECS[code] || ERROR_SPECS.internal;

    return new BackendError(code, `${context} failed (${spec.status}, HTTP ${httpStatus}).`, {
        httpStatus: spec.httpStatus,
        retryable,
        publicMessage: spec.defaultMessage
    });
}

/**
 * Converts any caught error into a safe HTTP-ready JSON envelope.
 * Never leaks internal messages, tokens, private keys, or stack traces.
 */
export function toPublicErrorResponse(err) {
    if (err instanceof BackendError) {
        return {
            status: err.httpStatus,
            body: {
                ok: false,
                error: {
                    code: err.code,
                    status: err.status,
                    message: err.publicMessage
                }
            }
        };
    }
    return {
        status: 500,
        body: {
            ok: false,
            error: {
                code: 'internal',
                status: 'INTERNAL',
                message: ERROR_SPECS.internal.defaultMessage
            }
        }
    };
}
