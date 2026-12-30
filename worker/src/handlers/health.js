/* -------------------------------------------------------------
   SHOOTING SKY — Worker Health Endpoint
   GET /health -> confirms Worker runtime is up (no secrets/DB calls).
   ------------------------------------------------------------- */

export function handleHealth(_request, env) {
    return {
        status: 200,
        body: {
            ok: true,
            service: 'shooting-sky-worker',
            status: 'running',
            environment: env?.ENVIRONMENT || 'local',
            timestamp: new Date().toISOString()
        }
    };
}
