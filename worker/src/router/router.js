/* -------------------------------------------------------------
   SHOOTING SKY — Minimal Cloudflare Worker HTTP Router
   Supports explicit CORS allowlist, OPTIONS preflight, JSON
   responses, 404 for unknown routes, and 405 for unsupported methods.
   ------------------------------------------------------------- */

const DEFAULT_ALLOWED_METHODS = 'GET, POST, OPTIONS';
const DEFAULT_ALLOWED_HEADERS = 'Content-Type, Authorization';

function parseAllowedOrigins(env) {
    const raw = typeof env?.ALLOWED_ORIGINS === 'string' ? env.ALLOWED_ORIGINS : '';
    return raw
        .split(',')
        .map((o) => o.trim())
        .filter(Boolean);
}

export function buildCorsHeaders(request, env, allowMethods = DEFAULT_ALLOWED_METHODS) {
    const origin = request.headers.get('Origin') || '';
    const allowedOrigins = parseAllowedOrigins(env);
    const headers = new Headers({
        'Vary': 'Origin',
        'X-Content-Type-Options': 'nosniff',
        'Access-Control-Allow-Methods': allowMethods,
        'Access-Control-Allow-Headers': DEFAULT_ALLOWED_HEADERS,
        'Access-Control-Max-Age': '600'
    });

    if (origin && allowedOrigins.includes(origin)) {
        headers.set('Access-Control-Allow-Origin', origin);
    }
    return headers;
}

export function jsonResponse(body, status = 200, corsHeaders = new Headers()) {
    const headers = new Headers(corsHeaders);
    headers.set('Content-Type', 'application/json; charset=utf-8');
    return new Response(JSON.stringify(body), { status, headers });
}

export function createRouter(routes = []) {
    return async function routeRequest(request, env, ctx) {
        const url = new URL(request.url);
        const method = request.method.toUpperCase();
        const corsHeaders = buildCorsHeaders(request, env);

        // Find all routes matching this exact pathname
        const pathMatches = routes.filter((r) => r.path === url.pathname);

        // Handle CORS preflight cleanly
        if (method === 'OPTIONS') {
            if (pathMatches.length === 0) {
                return jsonResponse(
                    { ok: false, error: { status: 'NOT_FOUND', message: 'Route not found.' } },
                    404,
                    corsHeaders
                );
            }
            const allowedMethods = Array.from(new Set([...pathMatches.map((r) => r.method), 'OPTIONS'])).join(', ');
            const preflightHeaders = buildCorsHeaders(request, env, allowedMethods);
            return new Response(null, { status: 204, headers: preflightHeaders });
        }

        if (pathMatches.length === 0) {
            return jsonResponse(
                { ok: false, error: { status: 'NOT_FOUND', message: 'Route not found.' } },
                404,
                corsHeaders
            );
        }

        const matched = pathMatches.find((r) => r.method === method);
        if (!matched) {
            const allow = Array.from(new Set([...pathMatches.map((r) => r.method), 'OPTIONS'])).join(', ');
            const headers = new Headers(corsHeaders);
            headers.set('Allow', allow);
            headers.set('Access-Control-Allow-Methods', allow);
            return jsonResponse(
                { ok: false, error: { status: 'METHOD_NOT_ALLOWED', message: `Method ${method} not allowed.` } },
                405,
                headers
            );
        }

        try {
            const result = await matched.handler(request, env, ctx);
            if (result instanceof Response) {
                return result;
            }
            return jsonResponse(result.body, result.status || 200, corsHeaders);
        } catch (err) {
            console.error('[Worker] Unhandled error:', err?.message || err);
            return jsonResponse(
                { ok: false, error: { status: 'INTERNAL', message: 'Internal server error.' } },
                500,
                corsHeaders
            );
        }
    };
}
