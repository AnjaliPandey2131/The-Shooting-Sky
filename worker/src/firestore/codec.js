/* -------------------------------------------------------------
   SHOOTING SKY — Firestore REST v1 Value Codec & Path Helpers
   Lossless serialization/deserialization for Firestore REST JSON.
   Zero external deps / fully Cloudflare Workers compatible.
   ------------------------------------------------------------- */

import { BackendError } from '../lib/errors.js';

const MAX_PATH_LENGTH = 1500;
const INVALID_SEGMENT_RE = /[\u0000-\u001f\u007f]/;
const VALID_ID_RE = /^[^/]+$/;

// Lightweight sentinel markers preserving exact Firestore REST types.
const _SERVER_TIMESTAMP = Symbol('firestore.serverTimestamp');
const _DOC_REF = Symbol('firestore.documentReference');
const _INT_VALUE = Symbol('firestore.integerValue');
const _DOUBLE_VALUE = Symbol('firestore.doubleValue');

export function serverTimestamp() {
    return { [_SERVER_TIMESTAMP]: true };
}

export function isServerTimestamp(value) {
    return Boolean(value && typeof value === 'object' && value[_SERVER_TIMESTAMP] === true);
}

export function documentReference(resourceName) {
    if (typeof resourceName !== 'string' || !resourceName.trim()) {
        throw new BackendError('invalid-argument', 'Document reference path must be a non-empty string.');
    }
    return { [_DOC_REF]: resourceName.trim() };
}

export function isDocumentReference(value) {
    return Boolean(value && typeof value === 'object' && typeof value[_DOC_REF] === 'string');
}

export function getDocumentReferenceName(value) {
    return isDocumentReference(value) ? value[_DOC_REF] : null;
}

export function firestoreInt(value) {
    if (typeof value === 'bigint') {
        return { [_INT_VALUE]: value.toString() };
    }
    if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value)) {
        throw new BackendError('invalid-argument', 'firestoreInt requires a finite integer or BigInt.');
    }
    return { [_INT_VALUE]: String(value) };
}

export function firestoreDouble(value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new BackendError('invalid-argument', 'firestoreDouble requires a finite number.');
    }
    return { [_DOUBLE_VALUE]: value };
}

function _validatePathSegments(rawPath, kind) {
    if (typeof rawPath !== 'string' || !rawPath.trim()) {
        throw new BackendError('invalid-argument', `${kind} path must be a non-empty string.`);
    }
    const trimmed = rawPath.trim();
    if (trimmed.length > MAX_PATH_LENGTH) {
        throw new BackendError('invalid-argument', `${kind} path exceeds maximum length.`);
    }
    if (trimmed.startsWith('/') || trimmed.endsWith('/') || trimmed.includes('//')) {
        throw new BackendError('invalid-argument', `Malformed ${kind} path.`);
    }
    const segments = trimmed.split('/');
    for (const seg of segments) {
        if (!seg || seg === '.' || seg === '..' || INVALID_SEGMENT_RE.test(seg) || !VALID_ID_RE.test(seg)) {
            throw new BackendError('invalid-argument', `Invalid segment in ${kind} path.`);
        }
    }
    return { path: trimmed, segments };
}

export function validateDocumentPath(docPath) {
    const { path, segments } = _validatePathSegments(docPath, 'document');
    if (segments.length % 2 !== 0) {
        throw new BackendError('invalid-argument', 'Document path must contain an even number of segments.');
    }
    return path;
}

export function validateCollectionPath(colPath) {
    const { path, segments } = _validatePathSegments(colPath, 'collection');
    if (segments.length % 2 !== 1) {
        throw new BackendError('invalid-argument', 'Collection path must contain an odd number of segments.');
    }
    return path;
}

export function buildDocumentName(projectId, docPath, databaseId = '(default)') {
    if (typeof projectId !== 'string' || !projectId.trim()) {
        throw new BackendError('internal', 'Missing FIREBASE_PROJECT_ID.');
    }
    const validPath = validateDocumentPath(docPath);
    const encodedPath = validPath.split('/').map(encodeURIComponent).join('/');
    return `projects/${encodeURIComponent(projectId.trim())}/databases/${encodeURIComponent(databaseId)}/documents/${encodedPath}`;
}

export function buildParentName(projectId, parentDocPath = '', databaseId = '(default)') {
    if (typeof projectId !== 'string' || !projectId.trim()) {
        throw new BackendError('internal', 'Missing FIREBASE_PROJECT_ID.');
    }
    const root = `projects/${encodeURIComponent(projectId.trim())}/databases/${encodeURIComponent(databaseId)}/documents`;
    if (!parentDocPath) return root;
    const validPath = validateDocumentPath(parentDocPath);
    const encodedPath = validPath.split('/').map(encodeURIComponent).join('/');
    return `${root}/${encodedPath}`;
}

export function extractDocumentPath(docName) {
    if (typeof docName !== 'string') return '';
    const marker = '/documents/';
    const idx = docName.indexOf(marker);
    if (idx === -1) return '';
    return docName.slice(idx + marker.length).split('/').map(decodeURIComponent).join('/');
}

/**
 * Encodes a JavaScript value into a Firestore REST v1 Value object.
 * Server timestamp sentinels are rejected here (use encodeWriteFields for writes).
 */
export function encodeValue(value) {
    if (value === null || value === undefined) {
        return { nullValue: null };
    }
    if (isServerTimestamp(value)) {
        throw new BackendError('invalid-argument', 'serverTimestamp() can only be used in top-level/nested write fields.');
    }
    if (isDocumentReference(value)) {
        return { referenceValue: value[_DOC_REF] };
    }
    if (typeof value === 'object' && typeof value[_INT_VALUE] === 'string') {
        return { integerValue: value[_INT_VALUE] };
    }
    if (typeof value === 'object' && typeof value[_DOUBLE_VALUE] === 'number') {
        return { doubleValue: value[_DOUBLE_VALUE] };
    }
    if (typeof value === 'boolean') {
        return { booleanValue: value };
    }
    if (typeof value === 'string') {
        return { stringValue: value };
    }
    if (typeof value === 'bigint') {
        return { integerValue: value.toString() };
    }
    if (typeof value === 'number') {
        if (!Number.isFinite(value)) {
            throw new BackendError('invalid-argument', 'Cannot encode NaN or Infinity into Firestore.');
        }
        // Preserve integer semantics for safe whole numbers (except -0 treated as double 0.0? Wait: check Object.is).
        if (Number.isInteger(value) && Number.isSafeInteger(value) && !Object.is(value, -0)) {
            return { integerValue: String(value) };
        }
        return { doubleValue: value };
    }
    if (value instanceof Date) {
        if (Number.isNaN(value.getTime())) {
            throw new BackendError('invalid-argument', 'Cannot encode invalid Date into Firestore.');
        }
        return { timestampValue: value.toISOString() };
    }
    if (Array.isArray(value)) {
        if (value.length === 0) return { arrayValue: {} };
        return { arrayValue: { values: value.map((item) => encodeValue(item)) } };
    }
    if (typeof value === 'object') {
        const fields = {};
        for (const [k, v] of Object.entries(value)) {
            if (v === undefined) continue;
            fields[k] = encodeValue(v);
        }
        return { mapValue: Object.keys(fields).length > 0 ? { fields } : {} };
    }
    throw new BackendError('invalid-argument', `Unsupported Firestore value type: ${typeof value}.`);
}

/**
 * Decodes a Firestore REST v1 Value object back to JavaScript.
 * Options:
 *   - preserveLargeIntsAsBigInt (default true): integers outside MAX_SAFE_INTEGER decode as BigInt.
 *   - timestampsAs ('date' | 'iso', default 'date'): decode timestampValue as Date or ISO string.
 */
export function decodeValue(raw, options = {}) {
    if (!raw || typeof raw !== 'object') return null;
    const timestampsAs = options.timestampsAs === 'iso' ? 'iso' : 'date';
    const largeIntBigInt = options.preserveLargeIntsAsBigInt !== false;

    if ('nullValue' in raw) return null;
    if ('booleanValue' in raw) return Boolean(raw.booleanValue);
    if ('stringValue' in raw) return String(raw.stringValue);
    if ('integerValue' in raw) {
        const str = String(raw.integerValue);
        const asBig = BigInt(str);
        const maxSafe = BigInt(Number.MAX_SAFE_INTEGER);
        const minSafe = BigInt(Number.MIN_SAFE_INTEGER);
        if (asBig > maxSafe || asBig < minSafe) {
            return largeIntBigInt ? asBig : Number(str);
        }
        return Number(str);
    }
    if ('doubleValue' in raw) return Number(raw.doubleValue);
    if ('timestampValue' in raw) {
        const iso = String(raw.timestampValue);
        if (timestampsAs === 'iso') return iso;
        const d = new Date(iso);
        return Number.isNaN(d.getTime()) ? iso : d;
    }
    if ('referenceValue' in raw) {
        return documentReference(String(raw.referenceValue));
    }
    if ('arrayValue' in raw) {
        const vals = raw.arrayValue?.values;
        return Array.isArray(vals) ? vals.map((item) => decodeValue(item, options)) : [];
    }
    if ('mapValue' in raw) {
        const fields = raw.mapValue?.fields;
        if (!fields || typeof fields !== 'object') return {};
        const out = {};
        for (const [k, v] of Object.entries(fields)) {
            out[k] = decodeValue(v, options);
        }
        return out;
    }
    return null;
}

export function encodeFields(obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
        throw new BackendError('invalid-argument', 'Firestore document data must be a plain object.');
    }
    const fields = {};
    for (const [k, v] of Object.entries(obj)) {
        if (v === undefined) continue;
        fields[k] = encodeValue(v);
    }
    return fields;
}

export function decodeFields(fields, options = {}) {
    if (!fields || typeof fields !== 'object') return {};
    const out = {};
    for (const [k, v] of Object.entries(fields)) {
        out[k] = decodeValue(v, options);
    }
    return out;
}

/**
 * Escapes a single Firestore field path segment for updateMask / fieldTransform.
 */
function _escapeFieldSegment(seg) {
    return /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(seg)
        ? seg
        : `\`${seg.replace(/\\/g, '\\\\').replace(/`/g, '\\`')}\``;
}

/**
 * Separates regular fields from `serverTimestamp()` field transforms
 * (supporting both top-level and nested maps) for atomic `commit` writes.
 */
export function encodeWriteFields(obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
        throw new BackendError('invalid-argument', 'Firestore write data must be a plain object.');
    }
    const fields = {};
    const fieldTransforms = [];
    const fieldPaths = [];

    const walk = (src, prefixParts, target) => {
        for (const [k, v] of Object.entries(src)) {
            if (v === undefined) continue;
            const pathParts = [...prefixParts, k];
            const escapedPath = pathParts.map(_escapeFieldSegment).join('.');
            if (isServerTimestamp(v)) {
                fieldTransforms.push({
                    fieldPath: escapedPath,
                    setToServerValue: 'REQUEST_TIME'
                });
                continue;
            }
            if (
                v !== null &&
                typeof v === 'object' &&
                !Array.isArray(v) &&
                !(v instanceof Date) &&
                !isDocumentReference(v) &&
                typeof v[_INT_VALUE] !== 'string' &&
                typeof v[_DOUBLE_VALUE] !== 'number'
            ) {
                const nestedKeys = Object.keys(v).filter((nk) => v[nk] !== undefined);
                const hasServerTs = nestedKeys.some((nk) => _containsServerTimestamp(v[nk]));
                if (hasServerTs) {
                    const nestedTarget = {};
                    walk(v, pathParts, nestedTarget);
                    if (Object.keys(nestedTarget).length > 0) {
                        target[k] = { mapValue: { fields: nestedTarget } };
                    }
                    continue;
                }
            }
            target[k] = encodeValue(v);
            fieldPaths.push(escapedPath);
        }
    };

    walk(obj, [], fields);
    return { fields, fieldTransforms, fieldPaths };
}

function _containsServerTimestamp(value) {
    if (isServerTimestamp(value)) return true;
    if (!value || typeof value !== 'object' || Array.isArray(value) || value instanceof Date) return false;
    if (isDocumentReference(value) || typeof value[_INT_VALUE] === 'string' || typeof value[_DOUBLE_VALUE] === 'number') {
        return false;
    }
    return Object.values(value).some((child) => _containsServerTimestamp(child));
}

export function decodeDocument(doc, options = {}) {
    if (!doc || typeof doc !== 'object' || !doc.name) return null;
    const path = extractDocumentPath(doc.name);
    const segments = path.split('/');
    return {
        exists: true,
        name: doc.name,
        path,
        id: segments[segments.length - 1] || '',
        data: decodeFields(doc.fields, options),
        createTime: doc.createTime || null,
        updateTime: doc.updateTime || null
    };
}
