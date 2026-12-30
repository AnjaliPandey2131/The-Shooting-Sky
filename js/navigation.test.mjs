/* -------------------------------------------------------------
   SHOOTING SKY — SPA Internal Navigation Regression Tests
   Uses Node.js 22 built-ins (node:test, node:assert/strict).
   Zero Firebase/network deps — tests js/navigation.js directly
   and asserts integration invariants in missionShell/dashboard/game.
   ------------------------------------------------------------- */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
    parseRouteFromHash,
    resolveParentRoute,
    buildParentChain,
    createNavigationController
} from './navigation.js';

function createMockWindow(initialHash = '') {
    const entries = [{ state: null, url: `http://localhost:8000/${initialHash}` }];
    let index = 0;
    const listeners = new Map();

    const getHash = () => {
        const u = entries[index].url;
        const hashIdx = u.indexOf('#');
        return hashIdx >= 0 ? u.slice(hashIdx) : '';
    };

    return {
        location: {
            get hash() { return getHash(); },
            set hash(val) {
                const base = entries[index].url.split('#')[0];
                entries[index].url = `${base}${val.startsWith('#') ? val : `#${val}`}`;
            }
        },
        history: {
            get length() { return entries.length; },
            get state() { return entries[index].state; },
            pushState(state, _title, url) {
                entries.splice(index + 1);
                const full = url.startsWith('#') ? `http://localhost:8000/${url}` : url;
                entries.push({ state, url: full });
                index = entries.length - 1;
            },
            replaceState(state, _title, url) {
                const full = url.startsWith('#') ? `http://localhost:8000/${url}` : url;
                entries[index] = { state, url: full };
            },
            back() {
                if (index > 0) {
                    index -= 1;
                    const ev = { state: entries[index].state };
                    (listeners.get('popstate') || []).forEach((fn) => fn(ev));
                }
            },
            forward() {
                if (index < entries.length - 1) {
                    index += 1;
                    const ev = { state: entries[index].state };
                    (listeners.get('popstate') || []).forEach((fn) => fn(ev));
                }
            }
        },
        addEventListener(type, fn) {
            if (!listeners.has(type)) listeners.set(type, []);
            listeners.get(type).push(fn);
        },
        emit(type, ev) {
            (listeners.get(type) || []).forEach((fn) => fn(ev));
        },
        listenerCount: (type) => (listeners.get(type) || []).length,
        _entries: entries
    };
}

test('NAV-1. Pure route helpers parse hashes, validate routes, and build parent chains', () => {
    assert.equal(parseRouteFromHash('#leaderboard'), 'leaderboard');
    assert.equal(parseRouteFromHash('#/friends-leaderboard?tab=1'), 'friends-leaderboard');
    assert.equal(parseRouteFromHash('#unknown-xyz'), null);
    assert.equal(parseRouteFromHash(''), null);

    assert.equal(resolveParentRoute('briefing'), 'worlds');
    assert.equal(resolveParentRoute('worlds'), 'modes');
    assert.equal(resolveParentRoute('modes'), 'dashboard');
    assert.equal(resolveParentRoute('friends-leaderboard'), 'leaderboard');
    assert.equal(resolveParentRoute('friends'), 'leaderboard');
    assert.equal(resolveParentRoute('settings'), 'dashboard');
    assert.equal(resolveParentRoute('dashboard'), 'dashboard');

    assert.deepEqual(buildParentChain('briefing'), ['dashboard', 'modes', 'worlds', 'briefing']);
    assert.deepEqual(buildParentChain('friends'), ['dashboard', 'leaderboard', 'friends']);
    assert.deepEqual(buildParentChain('settings'), ['dashboard', 'settings']);
    assert.deepEqual(buildParentChain('dashboard'), ['dashboard']);
});

test('NAV-2. Direct deep-link / refresh on nested screen (#briefing) backs out step-by-step without exiting', () => {
    const mockWin = createMockWindow('#briefing');
    const rendered = [];
    const nav = createNavigationController({
        getWindow: () => mockWin,
        isShellVisible: () => true,
        onRender: (r) => rendered.push(r)
    });

    nav.bindListeners();
    nav.bindListeners(); // duplicate call ignored
    assert.equal(mockWin.listenerCount('popstate'), 1);
    assert.equal(mockWin.listenerCount('hashchange'), 1);

    const initial = nav.seedInitialHistory();
    nav.navigateTo(initial, { fromHistory: true });
    assert.equal(nav.getCurrentRoute(), 'briefing');
    assert.deepEqual(nav.getRouteStack(), ['dashboard', 'modes', 'worlds', 'briefing']);
    assert.equal(mockWin.location.hash, '#briefing');

    mockWin.history.back();
    assert.equal(nav.getCurrentRoute(), 'worlds');
    assert.equal(mockWin.location.hash, '#worlds');

    mockWin.history.back();
    assert.equal(nav.getCurrentRoute(), 'modes');
    assert.equal(mockWin.location.hash, '#modes');

    mockWin.history.back();
    assert.equal(nav.getCurrentRoute(), 'dashboard');
    assert.equal(mockWin.location.hash, '#dashboard');

    // Forward button restores step-by-step
    mockWin.history.forward();
    assert.equal(nav.getCurrentRoute(), 'modes');
    mockWin.history.forward();
    assert.equal(nav.getCurrentRoute(), 'worlds');
});

test('NAV-3. Multi-step internal nav, dedup, navigateBack() fallback, and stale gameplay state guard', () => {
    const mockWin = createMockWindow('');
    let shellVisible = true;
    const nav = createNavigationController({
        getWindow: () => mockWin,
        isShellVisible: () => shellVisible
    });

    nav.bindListeners();
    nav.seedInitialHistory();
    assert.equal(nav.getCurrentRoute(), 'dashboard');

    // Multi-step menu navigation + deduplication
    nav.navigateTo('leaderboard');
    nav.navigateTo('leaderboard');
    nav.navigateTo('friends');
    nav.navigateTo('settings');
    assert.deepEqual(nav.getRouteStack(), ['dashboard', 'leaderboard', 'friends', 'settings']);
    assert.equal(mockWin.location.hash, '#settings');

    // Internal back steps cleanly without exiting
    assert.equal(nav.navigateBack(), 'friends');
    assert.equal(nav.navigateBack(), 'leaderboard');
    assert.equal(nav.navigateBack(), 'dashboard');
    // Empty/root stack safely remains on dashboard
    assert.equal(nav.navigateBack(), 'dashboard');

    // During active gameplay (shell hidden), popstate yields to game.js
    nav.navigateTo('modes');
    shellVisible = false;
    mockWin.emit('popstate', { state: { shootingStarsPlaying: true } });
    assert.equal(nav.getCurrentRoute(), 'modes', 'does not switch dashboard route while playing');

    // When returning to shell with a foreign/null popstate, falls back inside SPA safely
    shellVisible = true;
    nav.navigateTo('worlds');
    mockWin.location.hash = '';
    mockWin.emit('popstate', { state: { shootingStarsPlaying: true } });
    assert.equal(nav.getCurrentRoute(), 'modes', 'stale state falls back to parent route');
});

test('NAV-4. hashchange syncs manual URL hash edits inside the tab', () => {
    const mockWin = createMockWindow('#dashboard');
    const nav = createNavigationController({
        getWindow: () => mockWin,
        isShellVisible: () => true
    });
    nav.bindListeners();
    nav.seedInitialHistory();

    mockWin.location.hash = '#armory';
    mockWin.emit('hashchange');
    assert.equal(nav.getCurrentRoute(), 'armory');
});

test('NAV-5. missionShell.js, dashboard.js, and game.js wire centralized navigation safely', () => {
    const shellSrc = fs.readFileSync('D:/PROJECTS/The shooting sky/js/missionShell.js', 'utf8');
    const dashSrc = fs.readFileSync('D:/PROJECTS/The shooting sky/js/dashboard.js', 'utf8');
    const gameSrc = fs.readFileSync('D:/PROJECTS/The shooting sky/js/game.js', 'utf8');

    assert.match(shellSrc, /from '\.\/navigation\.js'/, 'missionShell reuses navigation.js');
    assert.match(shellSrc, /e\.preventDefault\(\);\s*e\.stopPropagation\(\);/, 'prevents default & bubbling');
    assert.match(shellSrc, /_nav\.bindListeners\(\);/, 'binds listeners once');
    assert.match(shellSrc, /_nav\.seedInitialHistory\(\);/, 'seeds history from initial hash');

    assert.match(dashSrc, /getInitialRoute/, 'dashboard imports getInitialRoute');
    assert.match(dashSrc, /const isFirstMount = !_dashScreen;/, 'preserves hash on initial mount only');

    assert.match(gameSrc, /_bindBackGuard\(\)[\s\S]*if \(this\.state === GAME_STATE\.PLAYING && !this\.isPaused\)/, 'preserves active-play pause guard');
    assert.match(gameSrc, /showMenu\(\)[\s\S]*this\._historyGuardActive = false;/, 'resets gameplay guard on menu return');
});
