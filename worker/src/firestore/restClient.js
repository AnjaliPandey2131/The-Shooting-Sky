/* -------------------------------------------------------------
   SHOOTING SKY — Cloudflare Worker Firestore REST v1 Client
   Supports CRUD, structured queries, atomic commits & transactions
   with bounded retries on safe reads & transaction conflicts ONLY.

   Minimum IAM permissions for dedicated Worker service account
   (incorporating Phase 3A review correction #1):
     - datastore.databases.get
     - datastore.entities.get
     - datastore.entities.create
     - datastore.entities.update
     - datastore.entities.delete
     - datastore.entities.list
   ------------------------------------------------------------- */

import { BackendError, mapFirestoreHttpError } from '../lib/errors.js';
import {
    buildDocumentName,
    buildParentName,
    decodeDocument,
    encodeWriteFields,
    validateDocumentPath
} from './codec.js';

export const DEFAULT_FIRESTORE_API_BASE_URL = 'https://firestore.googleapis.com/v1';
export const DEFAULT_FIRESTORE_DATABASE_ID = '(default)';
export const DEFAULT_FIRESTORE_TIMEOUT_MS = 8000;
export const DEFAULT_MAX_READ_RETRIES = 2;
export const DEFAULT_MAX_TX_ATTEMPTS = 3;

export const REQUIRED_FIRESTORE_IAM_PERMISSIONS = Object.freeze([
    'datastore.databases.get',
    'datastore.entities.get',
    'datastore.entities.create',
    'datastore.entities.update',
    'datastore.entities.delete',
    'datastore.entities.list'
]);

function _sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function _buildCurrentDocument(options = {}) {
    if (options.exists === true) return { exists: true };
    if (options.exists === false) return { exists: false };
    if (typeof options.updateTime === 'string' && options.updateTime.trim()) {
        return { updateTime: options.updateTime.trim() };
    }
    return null;
}

/**
 * Builds an atomic Firestore REST Write object for create/set/update/delete.
 * Preserves serverTimestamp() transforms via `updateTransforms`.
 */
export function buildFirestoreWrite(kind, projectId, docPath, data = null, options = {}) {
    const databaseId = options.databaseId || DEFAULT_FIRESTORE_DATABASE_ID;
    const name = buildDocumentName(projectId, docPath, databaseId);

    if (kind === 'delete') {
        const write = { delete: name };
        const pre = _buildCurrentDocument(options);
        if (pre) write.currentDocument = pre;
        return write;
    }

    const { fields, fieldTransforms, fieldPaths } = encodeWriteFields(data || {});
    const write = {
        update: {
            name,
            fields
        }
    };

    if (kind === 'create') {
        // Atomic create precondition — NEVER overwrites an existing document.
        write.currentDocument = { exists: false };
    } else if (kind === 'update') {
        const maskPaths = Array.isArray(options.updateMask) && options.updateMask.length > 0
            ? options.updateMask
            : fieldPaths;
        write.updateMask = { fieldPaths: maskPaths };
        write.currentDocument = _buildCurrentDocument(options) || { exists: true };
    } else if (kind === 'set') {
        if (options.merge === true) {
            const maskPaths = Array.isArray(options.updateMask) && options.updateMask.length > 0
                ? options.updateMask
                : fieldPaths;
            write.updateMask = { fieldPaths: maskPaths };
        }
        const pre = _buildCurrentDocument(options);
        if (pre) write.currentDocument = pre;
    } else {
        throw new BackendError('invalid-argument', `Unsupported Firestore write kind: ${kind}.`);
    }

    if (fieldTransforms.length > 0) {
        write.updateTransforms = fieldTransforms;
    }
    return write;
}

async function _fetchWithTimeout(fetchFn, url, init, timeoutMs) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let timerId = null;
    const timeoutPromise = new Promise((_, reject) => {
        timerId = setTimeout(() => {
            try { controller?.abort(); } catch {}
            reject(new BackendError('deadline-exceeded', 'Firestore request timed out.', {
                retryable: true,
                publicMessage: 'Database request timed out.'
            }));
        }, timeoutMs);
    });

    const requestInit = controller ? { ...init, signal: controller.signal } : init;
    try {
        return await Promise.race([fetchFn(url, requestInit), timeoutPromise]);
    } catch (err) {
        if (err instanceof BackendError) throw err;
        throw new BackendError('unavailable', 'Firestore network request failed.', {
            retryable: true,
            publicMessage: 'Database temporarily unavailable.'
        });
    } finally {
        if (timerId !== null) clearTimeout(timerId);
    }
}

export function createFirestoreRestClient({
    projectId,
    databaseId = DEFAULT_FIRESTORE_DATABASE_ID,
    apiBaseUrl = DEFAULT_FIRESTORE_API_BASE_URL,
    getAccessToken,
    fetchFn = globalThis.fetch,
    timeoutMs = DEFAULT_FIRESTORE_TIMEOUT_MS,
    maxReadRetries = DEFAULT_MAX_READ_RETRIES,
    maxTxAttempts = DEFAULT_MAX_TX_ATTEMPTS,
    retryBaseDelayMs = 40,
    decodeOptions = {}
} = {}) {
    if (typeof projectId !== 'string' || !projectId.trim()) {
        throw new BackendError('internal', 'Missing FIREBASE_PROJECT_ID for Firestore client.', {
            publicMessage: 'Database is not configured.'
        });
    }
    if (typeof getAccessToken !== 'function') {
        throw new BackendError('internal', 'Missing getAccessToken provider for Firestore client.', {
            publicMessage: 'Database authentication is not configured.'
        });
    }
    if (typeof fetchFn !== 'function') {
        throw new BackendError('internal', 'Fetch API is unavailable.', {
            publicMessage: 'Database runtime unavailable.'
        });
    }

    const cleanProjectId = projectId.trim();
    const cleanBaseUrl = String(apiBaseUrl || DEFAULT_FIRESTORE_API_BASE_URL).replace(/\/+$/g, '');
    const dbRootName = `projects/${encodeURIComponent(cleanProjectId)}/databases/${encodeURIComponent(databaseId)}`;
    const dbRootUrl = `${cleanBaseUrl}/${dbRootName}`;

    async function _requestJson(url, { method = 'GET', body = undefined, idempotent = false, context = 'Firestore request' } = {}) {
        const attempts = idempotent ? Math.max(1, maxReadRetries + 1) : 1;
        let lastErr = null;

        for (let attempt = 0; attempt < attempts; attempt++) {
            try {
                const accessToken = await getAccessToken();
                if (!accessToken || typeof accessToken !== 'string') {
                    throw new BackendError('unauthenticated', 'Empty OAuth2 access token.', {
                        publicMessage: 'Database authentication failed.'
                    });
                }

                const headers = {
                    'Authorization': `Bearer ${accessToken}`,
                    'Accept': 'application/json'
                };
                const init = { method, headers };
                if (body !== undefined) {
                    headers['Content-Type'] = 'application/json';
                    init.body = JSON.stringify(body);
                }

                const res = await _fetchWithTimeout(fetchFn, url, init, timeoutMs);
                let parsed = null;
                const text = await res.text();
                if (text) {
                    try {
                        parsed = JSON.parse(text);
                    } catch {
                        parsed = null;
                    }
                }

                if (!res.ok) {
                    throw mapFirestoreHttpError(res.status, parsed, context);
                }
                return parsed;
            } catch (err) {
                const wrapped = err instanceof BackendError
                    ? err
                    : new BackendError('internal', 'Unexpected Firestore client failure.');
                lastErr = wrapped;

                // Retry ONLY safe idempotent operations on transient errors.
                const canRetry = idempotent && wrapped.retryable && attempt + 1 < attempts;
                if (!canRetry) throw wrapped;
                const delay = retryBaseDelayMs * Math.pow(2, attempt);
                if (delay > 0) await _sleep(delay);
            }
        }
        throw lastErr;
    }

    async function getDocument(docPath, options = {}) {
        const name = buildDocumentName(cleanProjectId, docPath, databaseId);
        const query = new URLSearchParams();
        if (typeof options.transaction === 'string' && options.transaction) {
            query.set('transaction', options.transaction);
        }
        const qs = query.toString();
        const url = `${cleanBaseUrl}/${name}${qs ? `?${qs}` : ''}`;

        try {
            const doc = await _requestJson(url, {
                method: 'GET',
                idempotent: true,
                context: 'Firestore getDocument'
            });
            return decodeDocument(doc, decodeOptions);
        } catch (err) {
            if (err instanceof BackendError && err.code === 'not-found') {
                return {
                    exists: false,
                    name,
                    path: validateDocumentPath(docPath),
                    id: docPath.split('/').pop() || '',
                    data: null,
                    createTime: null,
                    updateTime: null
                };
            }
            throw err;
        }
    }

    async function commitWrites(writes, options = {}) {
        if (!Array.isArray(writes)) {
            throw new BackendError('invalid-argument', 'commitWrites requires an array of writes.');
        }
        const body = { writes };
        if (typeof options.transaction === 'string' && options.transaction) {
            body.transaction = options.transaction;
        }
        const url = `${dbRootUrl}/documents:commit`;
        const res = await _requestJson(url, {
            method: 'POST',
            body,
            // Non-idempotent: NEVER blindly retry commits here (tx retries happen via runTransaction).
            idempotent: false,
            context: 'Firestore commit'
        });
        return {
            writeResults: Array.isArray(res?.writeResults) ? res.writeResults : [],
            commitTime: res?.commitTime || null
        };
    }

    async function createDocument(docPath, data, options = {}) {
        const write = buildFirestoreWrite('create', cleanProjectId, docPath, data, {
            ...options,
            databaseId
        });
        return commitWrites([write]);
    }

    async function setDocument(docPath, data, options = {}) {
        const write = buildFirestoreWrite('set', cleanProjectId, docPath, data, {
            ...options,
            databaseId
        });
        return commitWrites([write]);
    }

    async function updateDocument(docPath, data, options = {}) {
        const write = buildFirestoreWrite('update', cleanProjectId, docPath, data, {
            ...options,
            databaseId
        });
        return commitWrites([write]);
    }

    async function deleteDocument(docPath, options = {}) {
        const write = buildFirestoreWrite('delete', cleanProjectId, docPath, null, {
            ...options,
            databaseId
        });
        return commitWrites([write]);
    }

    async function runQuery(parentDocPath = '', structuredQuery = {}, options = {}) {
        if (!structuredQuery || typeof structuredQuery !== 'object' || Array.isArray(structuredQuery)) {
            throw new BackendError('invalid-argument', 'structuredQuery must be an object.');
        }
        const parentName = buildParentName(cleanProjectId, parentDocPath, databaseId);
        const body = { structuredQuery };
        if (typeof options.transaction === 'string' && options.transaction) {
            body.transaction = options.transaction;
        }
        const url = `${cleanBaseUrl}/${parentName}:runQuery`;
        const rows = await _requestJson(url, {
            method: 'POST',
            body,
            // Read-only query is safe to retry on transient failures.
            idempotent: true,
            context: 'Firestore runQuery'
        });
        if (!Array.isArray(rows)) return [];
        const docs = [];
        for (const row of rows) {
            if (row && row.document) {
                const decoded = decodeDocument(row.document, decodeOptions);
                if (decoded) docs.push(decoded);
            }
        }
        return docs;
    }

    async function beginTransaction(options = {}) {
        const txOptions = options.readOnly
            ? { readOnly: {} }
            : (options.retryTransaction ? { readWrite: { retryTransaction: options.retryTransaction } } : { readWrite: {} });
        const url = `${dbRootUrl}/documents:beginTransaction`;
        const res = await _requestJson(url, {
            method: 'POST',
            body: { options: txOptions },
            idempotent: false,
            context: 'Firestore beginTransaction'
        });
        const txId = typeof res?.transaction === 'string' ? res.transaction : '';
        if (!txId) {
            throw new BackendError('unavailable', 'Firestore beginTransaction returned no transaction token.');
        }
        return txId;
    }

    async function rollbackTransaction(transactionId) {
        if (typeof transactionId !== 'string' || !transactionId) return false;
        const url = `${dbRootUrl}/documents:rollback`;
        try {
            await _requestJson(url, {
                method: 'POST',
                body: { transaction: transactionId },
                idempotent: false,
                context: 'Firestore rollback'
            });
            return true;
        } catch {
            // Never mask the original transaction failure with a rollback error.
            return false;
        }
    }

    /**
     * Runs an explicit atomic transaction with bounded retry on `aborted` conflicts.
     * IMPORTANT (Phase 3A decision #2): generate stable IDs (e.g. runId) OUTSIDE
     * the callback so they remain unchanged across retry attempts.
     */
    async function runTransaction(callback, options = {}) {
        if (typeof callback !== 'function') {
            throw new BackendError('invalid-argument', 'runTransaction requires a callback function.');
        }
        const attempts = Math.max(1, Math.floor(options.maxAttempts || maxTxAttempts));
        const readOnly = Boolean(options.readOnly);
        let prevTxId = null;

        for (let attempt = 0; attempt < attempts; attempt++) {
            const txId = await beginTransaction({
                readOnly,
                retryTransaction: prevTxId || undefined
            });
            const pendingWrites = [];
            let committed = false;

            const tx = {
                id: txId,
                attempt: attempt + 1,
                get: (docPath) => getDocument(docPath, { transaction: txId }),
                query: (parentDocPath, structuredQuery) => runQuery(parentDocPath, structuredQuery, { transaction: txId }),
                create: (docPath, data, opts = {}) => {
                    pendingWrites.push(buildFirestoreWrite('create', cleanProjectId, docPath, data, { ...opts, databaseId }));
                },
                set: (docPath, data, opts = {}) => {
                    pendingWrites.push(buildFirestoreWrite('set', cleanProjectId, docPath, data, { ...opts, databaseId }));
                },
                update: (docPath, data, opts = {}) => {
                    pendingWrites.push(buildFirestoreWrite('update', cleanProjectId, docPath, data, { ...opts, databaseId }));
                },
                delete: (docPath, opts = {}) => {
                    pendingWrites.push(buildFirestoreWrite('delete', cleanProjectId, docPath, null, { ...opts, databaseId }));
                }
            };

            try {
                const result = await callback(tx);
                if (readOnly && pendingWrites.length > 0) {
                    throw new BackendError('invalid-argument', 'Cannot queue writes inside a read-only transaction.');
                }
                if (pendingWrites.length > 0 || !readOnly) {
                    await commitWrites(pendingWrites, { transaction: txId });
                    committed = true;
                }
                return result;
            } catch (err) {
                if (!committed) {
                    await rollbackTransaction(txId);
                }
                const wrapped = err instanceof BackendError
                    ? err
                    : new BackendError('internal', 'Transaction callback failed.');
                const isConflict = wrapped.code === 'aborted';
                if (isConflict && attempt + 1 < attempts) {
                    prevTxId = txId;
                    const delay = retryBaseDelayMs * Math.pow(2, attempt);
                    if (delay > 0) await _sleep(delay);
                    continue;
                }
                throw wrapped;
            }
        }
        throw new BackendError('aborted', 'Transaction exceeded maximum retry attempts.');
    }

    return {
        projectId: cleanProjectId,
        databaseId,
        getDocument,
        createDocument,
        setDocument,
        updateDocument,
        deleteDocument,
        runQuery,
        commitWrites,
        beginTransaction,
        rollbackTransaction,
        runTransaction
    };
}
