/* -------------------------------------------------------------
   SHOOTING STARS - Cinematic Landing & Login Screen Module
   Renders the Stitch Cinematic Landing Page inside .stitch-shell
   and wires all CTAs to Firebase Google Authentication.
   ------------------------------------------------------------- */

import { signInWithGoogle } from './auth.js';
import { toggleTheme, getTheme } from './theme.js';
import { sound } from './audio.js';
import { LANDING_HTML } from './landingTemplate.js';

// ── DOM references ────────────────────────────────────────────────────────────
let _loginScreen = null;
let _authButtons = [];
let _authPanel = null;
let _starfieldRaf = null;

// ── Show / hide helpers ───────────────────────────────────────────────────────
export function showLoginScreen() {
    if (!_loginScreen) _build();
    document.documentElement.classList.add('stitch-smooth');
    _loginScreen.classList.remove('hidden');
    _resetUI();
    window.scrollTo({ top: 0, behavior: 'auto' });
}

export function hideLoginScreen() {
    if (_loginScreen) _loginScreen.classList.add('hidden');
    document.documentElement.classList.remove('stitch-smooth');
}

// ── Build the DOM node once ───────────────────────────────────────────────────
function _build() {
    _loginScreen = document.createElement('div');
    _loginScreen.id = 'login-screen';
    _loginScreen.className = 'stitch-shell bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface font-body antialiased selection:bg-dark-primary-container selection:text-dark-on-primary-container';
    _loginScreen.innerHTML = LANDING_HTML;

    document.body.appendChild(_loginScreen);

    _authButtons = Array.from(_loginScreen.querySelectorAll('[data-auth-cta]'));
    _authPanel = _loginScreen.querySelector('#auth-status-panel');

    _bindAuthButtons();
    _bindThemeAndAudio();
    _bindNavigation();
    _bindLandingShowcases();
    _initMotionAndStarfield();
}

// ── Auth wiring ───────────────────────────────────────────────────────────────
function _bindAuthButtons() {
    _authButtons.forEach((btn) => {
        btn.addEventListener('click', _handleSignIn);
    });
}

async function _handleSignIn() {
    _setLoading(true);
    try {
        await signInWithGoogle();
        // onAuthStateChanged in auth.js will fire and transition to Dashboard
    } catch (err) {
        _setLoading(false);
        _showError(err?.message || 'Sign-in failed. Please try again.');
    }
}

function _resetUI() {
    _setLoading(false);
    if (_authPanel) {
        _authPanel.hidden = true;
        _authPanel.innerHTML = '';
    }
}

function _setLoading(on) {
    _authButtons.forEach((btn) => {
        btn.disabled = on;
        btn.style.opacity = on ? '0.65' : '';
        btn.style.pointerEvents = on ? 'none' : '';
    });
    if (!_authPanel) return;
    if (on) {
        _authPanel.hidden = false;
        _authPanel.className = 'mt-6 w-full max-w-lg rounded-md border border-dark-primary/50 bg-[#0B1930]/95 p-4 flex items-center justify-center gap-3 text-left';
        _authPanel.innerHTML = `
            <div class="w-5 h-5 rounded-full border-2 border-[#35D6D0]/30 border-t-[#35D6D0] animate-spin shrink-0"></div>
            <span class="font-mono text-mono-sm text-ice-white">Authenticating with Google…</span>
        `;
        _authPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } else if (_authPanel.textContent.includes('Authenticating')) {
        _authPanel.hidden = true;
        _authPanel.innerHTML = '';
    }
}

function _showError(msg) {
    if (!_authPanel) return;
    _authPanel.hidden = false;
    _authPanel.className = 'mt-6 w-full max-w-lg rounded-md border border-dark-error/60 bg-[#2A0E14]/95 p-4 flex items-center justify-between gap-3 text-left';
    _authPanel.innerHTML = `
        <div class="min-w-0">
            <p class="font-mono text-mono-sm text-dark-error uppercase">Sign-In Error</p>
            <p class="text-body-md text-ice-white mt-0.5 break-words"></p>
        </div>
        <button type="button" id="auth-retry-btn" class="px-3 py-1.5 rounded bg-[#35D6D0] text-[#003E3B] font-label text-label-sm font-semibold shrink-0">Retry</button>
    `;
    const msgEl = _authPanel.querySelector('p.text-body-md');
    if (msgEl) msgEl.textContent = msg;
    _authPanel.querySelector('#auth-retry-btn')?.addEventListener('click', _handleSignIn);
    _authPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

// ── Theme & Audio wiring ──────────────────────────────────────────────────────
function _bindThemeAndAudio() {
    const themeBtn = _loginScreen.querySelector('#theme-toggle');
    const themeLabel = _loginScreen.querySelector('#theme-label');
    if (themeLabel) {
        themeLabel.textContent = getTheme() === 'light' ? 'Solar Sky' : 'Midnight Space';
    }
    themeBtn?.addEventListener('click', () => toggleTheme());

    const soundBtn = _loginScreen.querySelector('#sound-toggle');
    const iconOn = _loginScreen.querySelector('#sound-icon-on');
    const iconOff = _loginScreen.querySelector('#sound-icon-off');
    const syncSoundIcon = () => {
        if (!soundBtn || !iconOn || !iconOff) return;
        const isMuted = Boolean(sound.muted);
        soundBtn.setAttribute('aria-pressed', String(!isMuted));
        iconOn.classList.toggle('hidden', isMuted);
        iconOff.classList.toggle('hidden', !isMuted);
    };
    syncSoundIcon();
    soundBtn?.addEventListener('click', () => {
        sound.toggleMute();
        syncSoundIcon();
    });
}

// ── Smooth internal navigation & mobile drawer ────────────────────────────────
function _bindNavigation() {
    const mobileBtn = _loginScreen.querySelector('#mobile-menu-btn');
    const mobileNav = _loginScreen.querySelector('#mobile-nav');
    const closeMobileMenu = () => {
        if (mobileNav && mobileBtn) {
            mobileNav.hidden = true;
            mobileBtn.setAttribute('aria-expanded', 'false');
        }
    };

    mobileBtn?.addEventListener('click', () => {
        if (!mobileNav) return;
        const expanded = mobileBtn.getAttribute('aria-expanded') === 'true';
        mobileNav.hidden = expanded;
        mobileBtn.setAttribute('aria-expanded', String(!expanded));
    });

    _loginScreen.querySelectorAll('[data-mobile-nav-link]').forEach((link) => {
        link.addEventListener('click', closeMobileMenu);
    });

    _loginScreen.querySelectorAll('a[href^="#"]').forEach((anchor) => {
        anchor.addEventListener('click', (e) => {
            const targetId = anchor.getAttribute('href')?.slice(1);
            if (!targetId) return;
            e.preventDefault();
            if (targetId === 'top') {
                window.scrollTo({ top: 0, behavior: 'smooth' });
                return;
            }
            const target = _loginScreen.querySelector(`#${CSS.escape(targetId)}`);
            if (target) {
                target.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
        });
    });
}

// ── Landing page interactive showcases ────────────────────────────────────────
function _bindLandingShowcases() {
    const WORLDS = {
        earth: {
            env: 'world-env-earth',
            img: 'https://lh3.googleusercontent.com/aida/ALJJyrD7CyJFrCx6HdCExMCncrLIE58hKF6pT0VYl12AEE1cyTuK-YgyJCBfIaPwlvDLQkMtKlhyt9duVkXLrcYxIWX3SLAhKAL6cX6V1tB3BkdZq2rmmiUVPwJV18K_os_KcKxXcilaQOjg3wCgabfmMB44zhbz3af-2cL2PQlGxYTrgCqPsYxLyp5InghLfMwnHOQQcNNt5L2XP_1lImyebmMyBmAK507d8fMn5i2Iir72Ao77JpRa7hQ4d8biww',
            badge: 'SECTOR 01 • UNLOCKED',
            diff: 'DIFFICULTY: ENTRY',
            name: 'EARTH ORBIT',
            desc: 'Calm cyan skies, curved Earth horizon, and your first taste of orbital debris and comet waves.',
            palette: 'PALETTE: DEEP BLUE & CYAN',
            border: '#5DF3EC'
        },
        moon: {
            env: 'world-env-moon',
            img: 'https://lh3.googleusercontent.com/aida/ALJJyrCBDaDkhSb8c9MiKfPNxS6BqyuC8vGcImjtWG6Q_jyh8CAWRq9vP6Pt1yiHpDvJhvSajBn0PTu2O0Ydgj4zoq8PoWtV6-S6cGgSw2GEQSutKhSpaAYvJKzlOtLWjKz90nLqhiN3c-Bpup-4B2z8-sAOp1eCHs-sywuObJmFC32EUQxBE2v_BghS8HotrLDk0uZDqcrfi5YQBt15zAhcn6f82WWHb5Jg6B4sY1eLgJczJ2IbCSYUumqiyz0',
            badge: 'SECTOR 02 • UNLOCKED',
            diff: 'DIFFICULTY: MODERATE',
            name: 'MOON BASE',
            desc: 'Low-gravity lunar craters, razor-sharp meteoroids, and silent silver dust across the rim.',
            palette: 'PALETTE: SILVER GREY & LUNAR BLUE',
            border: '#C4D3E8'
        },
        mars: {
            env: 'world-env-mars',
            img: 'https://lh3.googleusercontent.com/aida/ALJJyrCpOP_3-9DGAA05I6LL9foE6HKZON0CmZp4UAz_Ro8qtZsb1eJygizhse77hbn_nhZVP_44CeNw_IW8oXDNa79eczmzD2n5OxTcln2mZ1NvB5vavm7WzPgUVjlcmnA7cdJyWigexNFciKHq9QU2Wyredd6H084nLSzsWc-ubOxnVLpgqs8_8JXxz0Gmmr1DJtEpbumNScdRCbsERj0aNbwS6kBjlnpCyYgZPgXFWF5BSE685Su6_va4N0eZ',
            badge: 'SECTOR 03 • STAGE LV. 2+',
            diff: 'DIFFICULTY: HIGH',
            name: 'MARS STORM',
            desc: 'Crimson dust squalls, blazing meteor showers, and unstable energy currents.',
            palette: 'PALETTE: BURNT ORANGE & AMBER',
            border: '#FF7847'
        },
        cyber: {
            env: 'world-env-cyber',
            img: 'https://lh3.googleusercontent.com/aida/ALJJyrBI6Nc524cV-KzYX6oBvmx9HwlbzzI5Q7j-LMCiLFICXmPuv9TjSoFBqc9378qS64gsUuPZZlyfSv7k9bmPfMDn04dgJnwj1USpc8BiBEV-sj0jshqPIlfsnXrl2ndsRX5wEjvAIOKZKCXzIq-_XMXklvGpf3FvH2vVnskRVnyCrQF8xT2GBH6vBeutphNwcQxVPJV2VM6iKZOBZLK-TldCTGBc6PLZVVm984IAkFALPYaDeFEhKWlBvEtc',
            badge: 'SECTOR 04 • STAGE LV. 5+',
            diff: 'DIFFICULTY: EXTREME',
            name: 'CYBER VOID',
            desc: 'Shifting grid horizons, high-velocity plasma arcs, and zero margin for error.',
            palette: 'PALETTE: VIOLET & ELECTRIC BLUE',
            border: '#9274E7'
        },
        abyss: {
            env: 'world-env-abyss',
            img: 'https://lh3.googleusercontent.com/aida/ALJJyrDQL16ZiORa4kf6Nr-7TK-tV6uNtdki_6n79rPcjyq59U-O618vEjeo62PVdVjIomP2ISXaS_YkHIwuyIVqyqgSBDampVLbjD59N8bp_iBt0fyDZEZfakmI1JbMDTyI0YP_mbb5DEksgPwrNUvmxN2YIHhZ4M38tU6txmqF4oT_l5rQr-RyAFl345udEcoe1e1_zHkl1QntTShHVlYGUZMpwZjfeUigXuLIuLvxCYAzbmN7MYKnk3I8fL1YJQ',
            badge: 'SECTOR 05 • STAGE LV. 8+',
            diff: 'DIFFICULTY: MASTER',
            name: 'ABYSS OCEAN',
            desc: 'Bioluminescent depths, crushing pressure waves, and ancient cosmic relics.',
            palette: 'PALETTE: DEEP TEAL & EMERALD',
            border: '#35D6D0'
        }
    };

    _loginScreen.querySelectorAll('[data-world-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const w = WORLDS[btn.dataset.worldTab];
            const sec = _loginScreen.querySelector('#galaxy-map');
            if (!w || !sec) return;
            sec.className = sec.className.replace(/world-env-\w+/g, w.env);
            const img = _loginScreen.querySelector('#world-stage-img');
            if (img) {
                img.src = w.img;
                img.alt = `${w.name} planetary vista`;
            }
            _setText('#world-stage-badge', w.badge);
            _setText('#world-stage-diff', w.diff);
            _setText('#world-stage-name', w.name);
            _setText('#world-stage-desc', w.desc);
            _setText('#world-stage-palette', w.palette);

            _loginScreen.querySelectorAll('.world-tab').forEach((t) => {
                t.setAttribute('aria-selected', 'false');
                t.classList.remove('bg-[#111C30]/80');
                t.style.borderLeftColor = 'transparent';
            });
            btn.setAttribute('aria-selected', 'true');
            btn.classList.add('bg-[#111C30]/80');
            btn.style.borderLeftColor = w.border;
        });
    });

    _loginScreen.querySelectorAll('[data-time-tier]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const tier = btn.dataset.timeTier;
            _loginScreen.querySelectorAll('.time-tier-btn').forEach((b) => {
                b.className = 'time-tier-btn px-4 py-2 rounded border border-[#FF9966]/50 text-[#EAF1FA] font-mono text-mono-sm hover:border-[#FFBF69]';
            });
            btn.className = 'time-tier-btn px-4 py-2 rounded bg-[#FFBF69] text-[#2A1405] font-mono text-mono-sm font-bold';
            if (tier === '120') {
                _setText('#time-tier-title', '120s Moderate Mode — Exploratory Pace');
                _setText('#time-tier-desc', 'Balanced meteor intervals and steady platform spawns let you explore routes, chain magnet pickups, and build rhythm.');
            } else {
                _setText('#time-tier-title', '60s Hard Mode — Maximum Intensity');
                _setText('#time-tier-desc', 'Compressed 60-second sprint with dense meteor showers, faster comet drops, and amplified score multipliers.');
            }
        });
    });

    const CAPTURES = [
        { src: 'https://lh3.googleusercontent.com/aida/ALJJyrDBplXkEEyXqrtyMJZucQ5Hle0dtRc4DnhJ7sNPW9wa127hCDN9RJaDtOjFQ20u3tTDro41SQ-iMI7p077WfYDYFS9Jrvj2_V6KWJYTOoF4bP1mp3VPlB_MCOtQqeKk4ZyNwS5oSVKawEqnGOIPI0NmrFHlK3xgrECNtWPY1B_ootz9QKnGkOoZ1zZnzbHFNACYTiExleBiIaq7hpqKGUbahWuJpkIjsg_1ToFPaoPdopYGMDqlIpvt41hrLj2yyA', title: 'CLASSIC SURVIVAL', caption: 'Survive the cosmic hazards and push your record further.' },
        { src: 'https://lh3.googleusercontent.com/aida/ALJJyrAEg8c8xusLuAQqkVgzcgVnVLhOQZwUYGpJXhAAk5YF6A2abNOkpMfU3Fy7JzxGAesz7UUNz23kI3-O9t_1_BhxlcdZc2hzuJAS6I_tpfqg8nV7rjsR08OO9EDZD4N2Lu1Swu1Wm1RMkirKfIyW5uA5AxMBpbdBTrTMNSmKv1PbEM_6jahaaIb7a0GhRweaHBWrcHwE24aCkzHQSVHpzqFaS5by3Vmwi08D8AU8_OqQEDe_7mZ_PINSExKkdwf_X0r64Q', title: 'TIME ATTACK', caption: 'Race against time through dangerous cosmic environments.' },
        { src: 'https://lh3.googleusercontent.com/aida/ALJJyrC4NwDG3rzh559VWiTGmvQRV-VGU_xoAByw3a6CAF4j--QCBszO59CSryQTKDawyzhpeK9AhA7X1yhMaM4HIqAFspTz3cjwnzysv60jGjbuRr6udRWB-MiOpeN2ghzE_mX5iUqLt3D4fOQsAuTAx31fwgZ18_syNTdjmTqienieHClpx_yqX4CIPLD2f5PMPV5_lT1mkYWmspfZcjwh04x1wjrb-CKLKsw6xW_6pomb4SWEB6b3ujNuPhlzshXT', title: 'MAGNET POWERUP', caption: 'Chain elevated cyan platforms and pull nearby coins with Magnet active.' },
        { src: 'https://lh3.googleusercontent.com/aida/ALJJyrAaqzqeXWkF9ig_XXUwGjm4P30rejq1dRJzVe_OetT1scdDg4pE8c4w1grNAK3WeeXwsgtIDAWYYlGyL00SAFh9vZMId4PANU9zXGX8G-IwTURP56ZVE-8Sa98vfUhbgzKjM6g6MqrH1WWEkBr3B9FGFVp7BknS5Kf-cYlb24aOsZKRHxpVpao02qf8LIemoopcxIEt6maeEylSVHXzlvhQHfbdk5Yb5iS2N9baYTvMYZbYs6mSDRr2qWcKZRY', title: 'PB GHOST DUEL', caption: 'Race shoulder-to-shoulder against your own personal best ghost.' }
    ];
    _loginScreen.querySelectorAll('[data-capture-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const c = CAPTURES[Number(btn.dataset.captureTab)];
            if (!c) return;
            const img = _loginScreen.querySelector('#gameplay-capture-img');
            if (img) img.src = c.src;
            _setText('#capture-title', c.title);
            _setText('#capture-caption', c.caption);
            _loginScreen.querySelectorAll('.capture-tab').forEach((t) => {
                t.setAttribute('aria-selected', 'false');
                t.className = 'capture-tab px-3.5 py-2 rounded border border-[#263045] text-[#C9D6EA] font-mono text-mono-sm hover:border-[#5DF3EC]';
            });
            btn.setAttribute('aria-selected', 'true');
            btn.className = 'capture-tab px-3.5 py-2 rounded bg-[#35D6D0] text-[#003E3B] font-mono text-mono-sm font-bold';
        });
    });

    const POSES = [
        { id: 'pose-idle', title: 'Ready Stance (Idle)', desc: 'Grounded on the glowing cyan horizon grid, scanning the upper atmosphere for incoming comets and platform drops.', input: 'INPUT: READY / NEUTRAL' },
        { id: 'pose-run', title: 'Horizon Sprint (Running)', desc: 'High-speed lateral dash across the orbital grid to intercept falling coins and outrun vertical meteor strikes.', input: 'INPUT: A / D OR ← / →' },
        { id: 'pose-jump', title: 'Orbital Vault (Jumping)', desc: 'Crisp arc leap onto floating cyan platforms to collect high-altitude gems and dodge ground-sweeping waves.', input: 'INPUT: W / ↑ / SPACE' },
        { id: 'pose-crouch', title: 'Low-Profile Duck (Crouching)', desc: 'Compact hitbox drop that lets horizontal plasma streaks and low comets pass harmlessly overhead.', input: 'INPUT: S / ↓' },
        { id: 'pose-float', title: 'Zero-G Suspension (Floating)', desc: 'Low-gravity drift with Magnet or Shield active, stabilizing mid-air trajectories during Meteor Showers.', input: 'INPUT: POWERUP / ZERO-G' }
    ];
    _loginScreen.querySelectorAll('[data-pose-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const idx = Number(btn.dataset.poseTab);
            if (!POSES[idx]) return;
            POSES.forEach((p, i) => {
                const el = _loginScreen.querySelector(`#${p.id}`);
                if (el) el.hidden = (i !== idx);
            });
            _setText('#pose-title', POSES[idx].title);
            _setText('#pose-desc', POSES[idx].desc);
            _setText('#pose-input', POSES[idx].input);
            _loginScreen.querySelectorAll('.pose-tab').forEach((t) => {
                t.setAttribute('aria-selected', 'false');
                t.className = 'pose-tab px-3 py-1.5 rounded border border-[#263045] text-[#C9D6EA] font-mono text-mono-sm';
            });
            btn.setAttribute('aria-selected', 'true');
            btn.className = 'pose-tab px-3 py-1.5 rounded bg-[#FFE04B] text-[#1A1400] font-mono text-mono-sm font-bold';
        });
    });

    const PILOTS = {
        aditya: { name: 'Aditya Pandey', id: 'FRIEND ID: ADITYA-4092 • LVL 18', xp: '14,280 / 16,000 XP', pct: '89%', best: '20,653', coins: '4,850', runs: '142' },
        anjali: { name: 'Anjali Pandey', id: 'FRIEND ID: ANJALI-2184 • LVL 16', xp: '11,450 / 14,000 XP', pct: '82%', best: '18,940', coins: '3,920', runs: '118' }
    };
    _loginScreen.querySelectorAll('[data-pilot-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const p = PILOTS[btn.dataset.pilotTab];
            if (!p) return;
            _setText('#pilot-name', p.name);
            _setText('#pilot-id', p.id);
            _setText('#pilot-xp', p.xp);
            const bar = _loginScreen.querySelector('#pilot-xp-bar');
            if (bar) bar.style.width = p.pct;
            _setText('#pilot-best', p.best);
            _setText('#pilot-coins', p.coins);
            _setText('#pilot-runs', p.runs);
            _loginScreen.querySelectorAll('.pilot-tab').forEach((t) => {
                t.className = 'pilot-tab px-3.5 py-1.5 rounded border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-sm';
            });
            btn.className = 'pilot-tab px-3.5 py-1.5 rounded bg-dark-primary-container text-dark-on-primary-container font-label text-label-sm font-semibold';
        });
    });

    const lbState = { mode: 'classic', scope: 'global' };
    const LB_DATA = {
        classic: [
            { rank: '#01', name: 'Aditya Pandey', meta: 'Earth Orbit • Lv.18', score: '20,653', you: true },
            { rank: '#02', name: 'Anjali Pandey', meta: 'Mars Storm • Lv.16', score: '18,940', you: false },
            { rank: '#03', name: 'Rahul Sharma', meta: 'Moon Base • Lv.15', score: '17,410', you: false },
            { rank: '#04', name: 'Priya Verma', meta: 'Cyber Void • Lv.14', score: '16,280', you: false },
            { rank: '#05', name: 'Arjun Singh', meta: 'Earth Orbit • Lv.13', score: '14,890', you: false }
        ],
        time: [
            { rank: '#01', name: 'Anjali Pandey', meta: '60s Hard • Mars Storm', score: '12,480', you: false },
            { rank: '#02', name: 'Aditya Pandey', meta: '120s Moderate • Earth Orbit', score: '11,920', you: true },
            { rank: '#03', name: 'Priya Verma', meta: '60s Hard • Cyber Void', score: '10,640', you: false },
            { rank: '#04', name: 'Rahul Sharma', meta: '120s Moderate • Moon Base', score: '9,850', you: false },
            { rank: '#05', name: 'Arjun Singh', meta: '120s Moderate • Earth Orbit', score: '8,740', you: false }
        ],
        challenge: [
            { rank: '#01', name: 'Rahul Sharma', meta: 'No-Shield Trial', score: '9,410', you: false },
            { rank: '#02', name: 'Aditya Pandey', meta: 'Double Meteor Trial', score: '9,120', you: true },
            { rank: '#03', name: 'Anjali Pandey', meta: 'No-Shield Trial', score: '8,890', you: false },
            { rank: '#04', name: 'Arjun Singh', meta: 'High-Altitude Chain', score: '7,640', you: false },
            { rank: '#05', name: 'Priya Verma', meta: 'Double Meteor Trial', score: '7,110', you: false }
        ],
        daily: [
            { rank: '#01', name: 'Aditya Pandey', meta: 'Seed #SKY-2026-1218', score: '15,340', you: true },
            { rank: '#02', name: 'Priya Verma', meta: 'Seed #SKY-2026-1218', score: '14,910', you: false },
            { rank: '#03', name: 'Anjali Pandey', meta: 'Seed #SKY-2026-1218', score: '14,220', you: false },
            { rank: '#04', name: 'Rahul Sharma', meta: 'Seed #SKY-2026-1218', score: '13,580', you: false },
            { rank: '#05', name: 'Arjun Singh', meta: 'Seed #SKY-2026-1218', score: '12,100', you: false }
        ]
    };

    const renderLeaderboard = () => {
        const el = _loginScreen.querySelector('#leaderboard-list');
        if (!el) return;
        let rows = LB_DATA[lbState.mode] || LB_DATA.classic;
        if (lbState.scope === 'friends') rows = rows.slice(0, 3);
        el.innerHTML = rows.map((r) => {
            const highlight = r.you ? 'bg-light-surface-container-low dark:bg-dark-surface-container-low' : '';
            return `<div class="px-5 py-3.5 flex items-center justify-between gap-4 ${highlight}">
                <div class="flex items-center gap-4">
                    <span class="font-mono text-mono-sm font-bold text-light-primary dark:text-dark-primary w-8">${r.rank}</span>
                    <div>
                        <p class="font-display text-label-lg text-light-on-surface dark:text-dark-on-surface">${r.name}${r.you ? ' (You)' : ''}</p>
                        <p class="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">${r.meta}</p>
                    </div>
                </div>
                <span class="font-mono text-mono-md font-bold text-light-on-surface dark:text-dark-on-surface">${r.score}</span>
            </div>`;
        }).join('');
    };

    _loginScreen.querySelectorAll('[data-lb-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
            lbState.mode = btn.dataset.lbMode;
            _loginScreen.querySelectorAll('.lb-mode-tab').forEach((t) => {
                t.setAttribute('aria-selected', 'false');
                t.className = 'lb-mode-tab px-3 py-1.5 rounded border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-sm';
            });
            btn.setAttribute('aria-selected', 'true');
            btn.className = 'lb-mode-tab px-3 py-1.5 rounded bg-dark-primary-container text-dark-on-primary-container font-label text-label-sm font-semibold';
            renderLeaderboard();
        });
    });

    _loginScreen.querySelectorAll('[data-lb-scope]').forEach((btn) => {
        btn.addEventListener('click', () => {
            lbState.scope = btn.dataset.lbScope;
            _loginScreen.querySelectorAll('.lb-scope-tab').forEach((t) => {
                t.className = 'lb-scope-tab px-3 py-1.5 rounded border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-mono text-mono-sm';
            });
            btn.className = 'lb-scope-tab px-3 py-1.5 rounded bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface font-mono text-mono-sm font-bold';
            renderLeaderboard();
        });
    });

    const ARMORY = {
        skins: { previewTitle: 'Solar Yellow (Default)', previewStatus: 'EQUIPPED • SIGNATURE GLOW', items: [{ name: 'Solar Yellow', desc: 'Classic high-visibility cosmic survivor aura', status: 'EQUIPPED' }, { name: 'Cyber Violet', desc: 'Electric nebula outline unlocked in Sector 04', status: '1,200 COINS' }, { name: 'Abyssal Cyan', desc: 'Bioluminescent deep-space glow', status: '2,400 COINS' }] },
        rockets: { previewTitle: 'Orbital Sparrow Mk.I', previewStatus: 'UNLOCKED • STANDARD THRUSTER', items: [{ name: 'Orbital Sparrow Mk.I', desc: 'Balanced entry craft for Earth Orbit', status: 'UNLOCKED' }, { name: 'Nebula Wing', desc: 'Twin-fin interceptor with cyan plasma plume', status: '1,800 COINS' }, { name: 'Solaris Vanguard', desc: 'Heavy meteor-storm hull plating', status: '3,200 COINS' }] },
        trails: { previewTitle: 'Cyan Comet Trail', previewStatus: 'EQUIPPED • MOTION RIBBON', items: [{ name: 'Cyan Comet Trail', desc: 'Crisp orbital wake on every jump and dash', status: 'EQUIPPED' }, { name: 'Stardust Ember', desc: 'Warm amber particle stream', status: '800 COINS' }, { name: 'Void Prism', desc: 'Violet geometric afterimage', status: '1,500 COINS' }] },
        shields: { previewTitle: 'Aegis Pulse Barrier', previewStatus: 'UNLOCKED • 1-HIT ABSORPTION', items: [{ name: 'Aegis Pulse Barrier', desc: 'Absorbs one direct comet or meteor impact', status: 'UNLOCKED' }, { name: 'Orbital Dome', desc: 'Extended 6-second invulnerability bubble', status: '1,400 COINS' }] },
        abilities: { previewTitle: 'Magnet Overdrive', previewStatus: 'UNLOCKED • LEVEL 4', items: [{ name: 'Magnet Overdrive', desc: 'Pulls nearby coins and gems toward your stickman', status: 'UNLOCKED' }, { name: 'Energy Surge', desc: 'Restores +25% Energy on stage transitions', status: '2,000 COINS' }] }
    };

    const selectArmory = (cat, btn) => {
        const a = ARMORY[cat];
        if (!a) return;
        _setText('#armory-preview-title', a.previewTitle);
        _setText('#armory-preview-status', a.previewStatus);
        const itemsEl = _loginScreen.querySelector('#armory-items');
        if (itemsEl) {
            itemsEl.innerHTML = a.items.map((item) => {
                const isUnlocked = item.status === 'EQUIPPED' || item.status === 'UNLOCKED';
                const badgeColor = isUnlocked ? 'text-[#5DF3EC]' : 'text-[#FFBF69]';
                return `<div class="py-4 flex items-center justify-between gap-4">
                    <div>
                        <p class="font-display text-headline-md text-[#EAF1FA]">${item.name}</p>
                        <p class="text-body-md text-[#B5C4DB]">${item.desc}</p>
                    </div>
                    <span class="font-mono text-mono-sm font-bold shrink-0 ${badgeColor}">${item.status}</span>
                </div>`;
            }).join('');
        }
        _loginScreen.querySelectorAll('.armory-tab').forEach((t) => {
            t.setAttribute('aria-selected', 'false');
            t.className = 'armory-tab px-3 py-1.5 rounded border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-sm';
        });
        if (btn) {
            btn.setAttribute('aria-selected', 'true');
            btn.className = 'armory-tab px-3 py-1.5 rounded bg-dark-primary-container text-dark-on-primary-container font-label text-label-sm font-semibold';
        }
    };

    _loginScreen.querySelectorAll('[data-armory-tab]').forEach((btn) => {
        btn.addEventListener('click', () => selectArmory(btn.dataset.armoryTab, btn));
    });

    renderLeaderboard();
    selectArmory('skins', _loginScreen.querySelector('.armory-tab'));
}

function _setText(selector, value) {
    const el = _loginScreen?.querySelector(selector);
    if (el) el.textContent = value;
}

// ── Scroll reveal, hero starfield & subtle parallax ───────────────────────────
function _initMotionAndStarfield() {
    const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    _loginScreen.querySelectorAll('[data-reveal-stagger]').forEach((group) => {
        Array.from(group.children).forEach((child, idx) => {
            child.style.setProperty('--stagger-i', String(idx));
        });
    });

    const targets = _loginScreen.querySelectorAll('[data-reveal], [data-reveal-stagger]');
    const xpBar = _loginScreen.querySelector('#pilot-xp-bar');
    const legacySec = _loginScreen.querySelector('#legacy');

    if (!prefersReduced && 'IntersectionObserver' in window) {
        document.documentElement.classList.add('js-scroll-ready');
        if (xpBar) {
            xpBar.dataset.targetWidth = xpBar.style.width || '89%';
            xpBar.style.width = '0%';
        }
        const obs = new IntersectionObserver((entries) => {
            entries.forEach((e) => {
                if (e.isIntersecting) {
                    e.target.classList.add('is-revealed');
                    if (e.target === legacySec && xpBar && xpBar.dataset.targetWidth) {
                        xpBar.style.width = xpBar.dataset.targetWidth;
                    }
                    obs.unobserve(e.target);
                }
            });
        }, { threshold: 0.08, rootMargin: '0px 0px -30px 0px' });
        targets.forEach((t) => obs.observe(t));
    } else {
        targets.forEach((t) => t.classList.add('is-revealed'));
    }

    const canvas = _loginScreen.querySelector('#hero-starfield');
    if (canvas && !prefersReduced) {
        const ctx = canvas.getContext('2d');
        let stars = [];
        let w = 0;
        let h = 0;
        const resizeStars = () => {
            w = canvas.width = canvas.offsetWidth || window.innerWidth;
            h = canvas.height = canvas.offsetHeight || 800;
            stars = [];
            const count = Math.min(95, Math.floor((w * h) / 14000));
            for (let i = 0; i < count; i++) {
                stars.push({
                    x: Math.random() * w,
                    y: Math.random() * h * 0.78,
                    r: Math.random() * 1.4 + 0.4,
                    a: Math.random() * 0.65 + 0.2,
                    speed: Math.random() * 0.015 + 0.006,
                    phase: Math.random() * Math.PI * 2
                });
            }
        };
        resizeStars();
        window.addEventListener('resize', resizeStars);

        let t0 = 0;
        const drawStars = (now) => {
            if (now - t0 > 45 && !_loginScreen.classList.contains('hidden')) {
                t0 = now;
                ctx.clearRect(0, 0, w, h);
                for (let i = 0; i < stars.length; i++) {
                    const s = stars[i];
                    const alpha = s.a * (0.65 + 0.35 * Math.sin(now * s.speed * 0.1 + s.phase));
                    ctx.fillStyle = `rgba(234, 241, 250, ${alpha.toFixed(2)})`;
                    ctx.beginPath();
                    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
                    ctx.fill();
                }
            }
            _starfieldRaf = requestAnimationFrame(drawStars);
        };
        _starfieldRaf = requestAnimationFrame(drawStars);
    }

    if (!prefersReduced) {
        const parallaxEls = _loginScreen.querySelectorAll('[data-parallax]');
        let ticking = false;
        const updateParallax = () => {
            const sy = window.scrollY || 0;
            if (sy < 1100 && !_loginScreen.classList.contains('hidden')) {
                parallaxEls.forEach((el) => {
                    const factor = parseFloat(el.getAttribute('data-parallax')) || 0;
                    el.style.transform = `translate3d(0, ${(sy * factor).toFixed(1)}px, 0)`;
                });
            }
            ticking = false;
        };
        window.addEventListener('scroll', () => {
            if (!ticking) {
                requestAnimationFrame(updateParallax);
                ticking = true;
            }
        }, { passive: true });
    }
}
