/* -------------------------------------------------------------
   SHOOTING SKY — Centralized SPA Internal Navigation Controller
   Zero Firebase / backend imports so it can run in browser & Node tests.
   Synchronizes internal route stack with browser hash history so the
   browser Back/Forward arrows navigate inside the SPA instead of
   exiting the game website.
   ------------------------------------------------------------- */

export const VALID_ROUTES = Object.freeze([
    'dashboard', 'profile', 'modes', 'worlds', 'briefing', 'result',
    'leaderboard', 'friends-leaderboard', 'friends', 'stats', 'missions',
    'armory', 'achievements', 'history', 'settings', 'how-to-play'
]);

const VALID_ROUTE_SET = new Set(VALID_ROUTES);

export const ROUTE_PARENTS = Object.freeze({
    dashboard: 'dashboard',
    modes: 'dashboard',
    worlds: 'modes',
    briefing: 'worlds',
    result: 'dashboard',
    leaderboard: 'dashboard',
    'friends-leaderboard': 'leaderboard',
    friends: 'leaderboard',
    profile: 'dashboard',
    stats: 'dashboard',
    missions: 'dashboard',
    armory: 'dashboard',
    achievements: 'dashboard',
    history: 'dashboard',
    settings: 'dashboard',
    'how-to-play': 'dashboard'
});

export function isValidRoute(route) {
    return typeof route === 'string' && VALID_ROUTE_SET.has(route);
}

export function normalizeRoute(route) {
    return isValidRoute(route) ? route : 'dashboard';
}

export function parseRouteFromHash(hash) {
    if (typeof hash !== 'string') return null;
    const clean = hash.replace(/^#\/?/, '').split('?')[0].trim().toLowerCase();
    return VALID_ROUTE_SET.has(clean) ? clean : null;
}

export function resolveParentRoute(route) {
    return ROUTE_PARENTS[route] || 'dashboard';
}

export function buildParentChain(route) {
    const target = normalizeRoute(route);
    const chain = [];
    const seen = new Set();
    let cur = target;
    while (cur && !seen.has(cur)) {
        seen.add(cur);
        chain.unshift(cur);
        const parent = resolveParentRoute(cur);
        if (parent === cur) break;
        cur = parent;
    }
    return chain;
}

export function createNavigationController({
    getWindow = () => (typeof window !== 'undefined' ? window : null),
    isShellVisible = () => true,
    onRender = () => {}
} = {}) {
    let currentRoute = 'dashboard';
    let routeStack = ['dashboard'];
    let listenersBound = false;
    let isHandlingHistory = false;
    let historySeeded = false;

    const getInitialRoute = () => {
        const win = getWindow();
        if (!win) return 'dashboard';
        return parseRouteFromHash(win.location?.hash || '') || 'dashboard';
    };

    const seedInitialHistory = (initialRoute = getInitialRoute()) => {
        const win = getWindow();
        const chain = buildParentChain(initialRoute);
        routeStack = [...chain];
        currentRoute = chain[chain.length - 1] || 'dashboard';

        if (historySeeded || !win?.history) return currentRoute;
        historySeeded = true;

        try {
            const rootRoute = chain[0] || 'dashboard';
            win.history.replaceState(
                { msRoute: rootRoute, msStack: [rootRoute], msRoot: true },
                '',
                `#${rootRoute}`
            );
            for (let i = 1; i < chain.length; i++) {
                const subRoute = chain[i];
                const subStack = chain.slice(0, i + 1);
                win.history.pushState(
                    { msRoute: subRoute, msStack: subStack },
                    '',
                    `#${subRoute}`
                );
            }
        } catch (e) {}
        return currentRoute;
    };

    const navigateTo = (route = 'dashboard', options = {}) => {
        const win = getWindow();
        const safeRoute = normalizeRoute(route);
        const { fromHistory = false, replace = false, syncReplace = false } = options || {};
        const prevRoute = currentRoute;
        currentRoute = safeRoute;

        if (!fromHistory && win?.history) {
            if (replace) {
                if (routeStack.length === 0) routeStack = [safeRoute];
                else routeStack[routeStack.length - 1] = safeRoute;
                try {
                    win.history.replaceState(
                        { msRoute: safeRoute, msStack: [...routeStack] },
                        '',
                        `#${safeRoute}`
                    );
                } catch (e) {}
            } else if (safeRoute !== prevRoute || routeStack[routeStack.length - 1] !== safeRoute) {
                routeStack.push(safeRoute);
                if (routeStack.length > 50) routeStack = routeStack.slice(-50);
                try {
                    win.history.pushState(
                        { msRoute: safeRoute, msStack: [...routeStack] },
                        '',
                        `#${safeRoute}`
                    );
                } catch (e) {}
            }
        } else if (syncReplace && win?.history) {
            try {
                win.history.replaceState(
                    { msRoute: safeRoute, msStack: [...routeStack] },
                    '',
                    `#${safeRoute}`
                );
            } catch (e) {}
        }

        onRender(safeRoute);
        return safeRoute;
    };

    const navigateBack = () => {
        if (routeStack.length > 1) {
            routeStack.pop();
            const prev = routeStack[routeStack.length - 1] || 'dashboard';
            navigateTo(prev, { fromHistory: true, syncReplace: true });
            return prev;
        }
        const parent = resolveParentRoute(currentRoute);
        routeStack = buildParentChain(parent);
        navigateTo(parent, { replace: true });
        return parent;
    };

    const onPopState = (event) => {
        if (!isShellVisible()) return;
        const win = getWindow();
        const state = event?.state;
        const fromState = state && isValidRoute(state.msRoute) ? state.msRoute : null;
        const fromHash = win ? parseRouteFromHash(win.location?.hash || '') : null;
        const target = fromState || fromHash;

        isHandlingHistory = true;
        try {
            if (target) {
                if (Array.isArray(state?.msStack) && state.msStack.length > 0 && state.msStack.every((r) => isValidRoute(r))) {
                    routeStack = [...state.msStack];
                } else {
                    const existingIdx = routeStack.lastIndexOf(target);
                    if (existingIdx >= 0) {
                        routeStack = routeStack.slice(0, existingIdx + 1);
                    } else {
                        routeStack = buildParentChain(target);
                    }
                }
                navigateTo(target, { fromHistory: true });
            } else {
                // Stale/foreign history state (e.g. gameplay guard): stay safely inside SPA.
                const fallback = resolveParentRoute(currentRoute);
                routeStack = buildParentChain(fallback);
                navigateTo(fallback, { replace: true });
            }
        } finally {
            isHandlingHistory = false;
        }
    };

    const onHashChange = () => {
        if (!isShellVisible() || isHandlingHistory) return;
        const win = getWindow();
        const target = win ? parseRouteFromHash(win.location?.hash || '') : null;
        if (target && target !== currentRoute) {
            isHandlingHistory = true;
            try {
                navigateTo(target, { fromHistory: true });
            } finally {
                isHandlingHistory = false;
            }
        }
    };

    const bindListeners = () => {
        const win = getWindow();
        if (listenersBound || !win) return false;
        listenersBound = true;
        win.addEventListener('popstate', onPopState);
        win.addEventListener('hashchange', onHashChange);
        return true;
    };

    return {
        getCurrentRoute: () => currentRoute,
        getRouteStack: () => [...routeStack],
        getInitialRoute,
        seedInitialHistory,
        navigateTo,
        navigateBack,
        bindListeners
    };
}
