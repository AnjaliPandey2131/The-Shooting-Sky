/* -------------------------------------------------------------
   SHOOTING STARS - UI & HUD Overlay Manager
   Manages start menu, HUD updates, firecracker energy bar,
   shield counter, game-over screen, analytics chart, and high scores.
   ------------------------------------------------------------- */

import { CONFIG } from './config.js';

export class UIManager {
    constructor(soundManager) {
        this.sound = soundManager;
        this.highScore = this.loadHighScore();
        this.bestCoins = this.loadBestCoins();

        // Element References
        this.hudLayer        = document.getElementById('hud-layer');
        this.startScreen     = document.getElementById('start-screen');
        this.gameoverScreen  = document.getElementById('gameover-screen');
        this.levelUpBanner   = document.getElementById('level-up-banner');
        this.aboutScreen = document.getElementById('about-screen');
        // HUD Text Elements
        this.hudLevelVal  = document.getElementById('hud-level-val');
        this.hudLevelName = document.getElementById('hud-level-name');
        this.hudTimeVal   = document.getElementById('hud-time-val');
        this.hudScoreVal  = document.getElementById('hud-score-val');
        this.hudBestVal   = document.getElementById('hud-best-val');
        this.hudCoinVal   = document.getElementById('hud-coin-num');
        this.hudGemVal    = document.getElementById('hud-gem-num');

        // Energy HUD
        this.energyFill    = document.getElementById('energy-fill');
        this.energyTip     = document.getElementById('energy-tip');
        this.energyPct     = document.getElementById('energy-pct');

        // Shield HUD
        this.shieldCount   = document.getElementById('shield-count');
        this.shieldActive  = document.getElementById('shield-active');
        this.powerupHud    = document.getElementById('powerup-hud');
        this.comboHud      = document.getElementById('combo-hud');
        this.hudComboVal   = document.getElementById('hud-combo-val');
        this.bossHud       = document.getElementById('boss-hud');
        this.bossHudName   = document.getElementById('boss-hud-name');
        this.bossHudHpText = document.getElementById('boss-hud-hp-text');
        this.bossBarFill   = document.getElementById('boss-bar-fill');
        this.expeditionHud = document.getElementById('expedition-hud');
        this.expDestLabel  = document.getElementById('exp-dest-label');
        this.expEventLabel = document.getElementById('exp-event-label');
        this.expProgText   = document.getElementById('exp-prog-text');
        this.expBarFill    = document.getElementById('exp-bar-fill');
        this.expPortalLabel = document.getElementById('exp-portal-label');
        this.expResultScreen = document.getElementById('expedition-result-screen');

        // HUD diff cache to avoid 60Hz DOM thrashing
        this._hudCache = {};

        // Menu Score Elements
        this.menuBestScore   = document.getElementById('menu-best-score');
        this.audioToggleBtn  = document.getElementById('audio-toggle-btn');
        this.audioIcon       = document.getElementById('audio-icon');

        // Game Over Elements
        this.deathReason     = document.getElementById('death-reason');
        this.goScore         = document.getElementById('go-score');
        this.goTime          = document.getElementById('go-time');
        this.goLevel         = document.getElementById('go-level');
        this.goBest          = document.getElementById('go-best');
        this.goCoins         = document.getElementById('go-coins');
        this.goShields       = document.getElementById('go-shields');
        this.goCombo         = document.getElementById('go-combo');
        this.goNearMiss      = document.getElementById('go-nearmiss');
        this.goExtraInfo     = document.getElementById('go-extra-info');
        this.newRecordBadge  = document.getElementById('new-record-badge');
        this.saveRetryWrap   = document.getElementById('save-retry-wrap');

        // Analytics chart canvas (game-over)
        this.chartCanvas     = document.getElementById('analytics-chart');

        this.initEventListeners();
        this.updateBestScoreDisplays();
    }

    loadHighScore() {
        try {
            const saved = localStorage.getItem(CONFIG.STORAGE_KEY);
            return saved ? parseInt(saved, 10) || 0 : 0;
        } catch (e) { return 0; }
    }

    loadBestCoins() {
        try {
            const saved = localStorage.getItem(CONFIG.STORAGE_KEY + '_coins');
            return saved ? parseInt(saved, 10) || 0 : 0;
        } catch (e) { return 0; }
    }

    saveHighScore(score) {
        if (score > this.highScore) {
            this.highScore = score;
            try { localStorage.setItem(CONFIG.STORAGE_KEY, score.toString()); } catch (e) {}
            this.updateBestScoreDisplays();
            return true;
        }
        return false;
    }

    saveBestCoins(coins) {
        if (coins > this.bestCoins) {
            this.bestCoins = coins;
            try { localStorage.setItem(CONFIG.STORAGE_KEY + '_coins', coins.toString()); } catch (e) {}
        }
    }

    updateBestScoreDisplays() {
        if (this.hudBestVal)  this.hudBestVal.textContent  = this.highScore.toLocaleString();
        if (this.menuBestScore) this.menuBestScore.textContent = this.highScore.toLocaleString();
    }

    initEventListeners() {
        // Existing listeners
        if (this.audioToggleBtn) {
            this.audioToggleBtn.addEventListener('click', () => {
                const isMuted = this.sound.toggleMute();
                this.audioIcon.textContent = isMuted ? '🔇' : '🔊';
            });
        }
        // Start button handled elsewhere in game.js
        // About button
        const aboutBtn = document.getElementById('about-btn');
        if (aboutBtn) {
            aboutBtn.addEventListener('click', () => this.showAboutScreen());
        }
        // About back button (top of panel)
        const aboutBackBtn = document.getElementById('about-back-btn');
        if (aboutBackBtn) {
            aboutBackBtn.addEventListener('click', () => this.hideAboutScreen());
        }
        // About close button (bottom CTA)
        const aboutCloseBtn = document.getElementById('about-close-btn');
        if (aboutCloseBtn) {
            aboutCloseBtn.addEventListener('click', () => this.hideAboutScreen());
        }
    }

    hideAllOverlays() {
        if (this.startScreen)    this.startScreen.classList.add('hidden');
        if (this.gameoverScreen) this.gameoverScreen.classList.add('hidden');
        if (this.expResultScreen) this.expResultScreen.classList.add('hidden');
        if (this.expeditionHud)  this.expeditionHud.classList.add('hidden');
        if (this.hudLayer)       this.hudLayer.classList.add('hidden');
        if (this.aboutScreen)    this.aboutScreen.classList.add('hidden');
    }

    showStartScreen() {
        this.startScreen.classList.remove('hidden');
        this.gameoverScreen.classList.add('hidden');
        this.hudLayer.classList.add('hidden');
        if (this.aboutScreen) this.aboutScreen.classList.add('hidden');
        this.updateBestScoreDisplays();
    }

    showHUD() {
        this.startScreen.classList.add('hidden');
        this.gameoverScreen.classList.add('hidden');
        this.hudLayer.classList.remove('hidden');
    }

    showAboutScreen() {
        if (this.aboutScreen) {
            this.aboutScreen.classList.remove('hidden');
            this.startScreen.classList.add('hidden');
            this.hudLayer.classList.add('hidden');
            this.gameoverScreen.classList.add('hidden');
        }
    }

    hideAboutScreen() {
        if (this.aboutScreen) {
            this.aboutScreen.classList.add('hidden');
            this.startScreen.classList.remove('hidden');
        }
    }

    /**
     * Show game-over screen with analytics.
     * @param {number[]} intervalCoins - coins per 30s interval (array of 5)
     * @param {number}   shieldsUsed   - how many shield milestones were earned
     */
    showGameOver(finalScore, survivalTime, stageName, stageLevel, deathCause, totalCoins = 0, intervalCoins = [], shieldsRemaining = 0, shieldsUsed = 0, extras = {}) {
        const recordsToLeaderboard = extras.recordsToLeaderboard !== false;
        const isNewRecord = recordsToLeaderboard ? this.saveHighScore(finalScore) : false;
        this.saveBestCoins(totalCoins);

        this.deathReason.textContent = deathCause || "Smashed by a falling obstacle!";
        this.goScore.textContent     = finalScore.toLocaleString();
        this.goTime.textContent      = this.formatTime(survivalTime);
        this.goLevel.textContent     = `LVL ${stageLevel} - ${stageName}`;
        this.goBest.textContent      = this.highScore.toLocaleString();
        if (this.goCoins)    this.goCoins.textContent    = `${totalCoins} 🪙`;
        if (this.goShields)  this.goShields.textContent  = `${shieldsUsed} 🛡`;
        if (this.goCombo)    this.goCombo.textContent    = `x${extras.maxCombo || 0}`;
        if (this.goNearMiss) this.goNearMiss.textContent = `${extras.nearMissCount || 0}`;
        if (this.goExtraInfo) {
            const parts = [];
            if (extras.modeName) parts.push(`Mode: ${extras.modeName}`);
            if (extras.modeId === 'challenge') parts.push(`Leaderboard Metric: ${totalCoins} Coins Collected`);
            if (extras.bossesDefeated > 0) parts.push(`Bosses Defeated: ${extras.bossesDefeated}`);
            if (extras.gemsCollected > 0) parts.push(`Gems: +${extras.gemsCollected} 💎`);
            this.goExtraInfo.textContent = parts.join('  •  ');
        }
        if (this.saveRetryWrap) this.saveRetryWrap.classList.add('hidden');

        if (isNewRecord) {
            this.newRecordBadge.classList.remove('hidden');
        } else {
            this.newRecordBadge.classList.add('hidden');
        }

        this.gameoverScreen.classList.remove('hidden');
    }

    /**
     * Update HUD each frame.
     * @param {EnergyManager} energyManager
     */
    updateHUD(score, survivalTime, stageConfig, coinsCollected = 0, energyManager = null, shieldCharges = 0, shieldIsActive = false, shieldTimer = 0, timeAttackRemaining = null) {
        const lvlText = `LVL ${stageConfig.LEVEL}`;
        if (this._hudCache.lvl !== lvlText) {
            this._hudCache.lvl = lvlText;
            this.hudLevelVal.textContent = lvlText;
            this.hudLevelName.textContent = stageConfig.NAME;
        }
        const timeStr = timeAttackRemaining !== null
            ? this.formatTime(Math.max(0, timeAttackRemaining))
            : this.formatTime(survivalTime);
        if (this._hudCache.time !== timeStr) {
            this._hudCache.time = timeStr;
            this.hudTimeVal.textContent = timeStr;
        }
        const scoreStr = Math.floor(score).toLocaleString();
        if (this._hudCache.score !== scoreStr) {
            this._hudCache.score = scoreStr;
            this.hudScoreVal.textContent = scoreStr;
        }
        const bestStr = this.highScore.toLocaleString();
        if (this.hudBestVal && this._hudCache.best !== bestStr) {
            this._hudCache.best = bestStr;
            this.hudBestVal.textContent = bestStr;
        }
        if (this.hudCoinVal && this._hudCache.coins !== coinsCollected) {
            this._hudCache.coins = coinsCollected;
            this.hudCoinVal.textContent = coinsCollected;
        }

        // ── Firecracker Energy Bar ─────────────────────────────────────────
        if (this.energyFill && energyManager) {
            const pct = energyManager.displayEnergy;
            const roundedPct = Math.round(pct);
            const tier = energyManager.tier;

            if (this._hudCache.pct !== roundedPct) {
                this._hudCache.pct = roundedPct;
                this.energyFill.style.width = `${pct}%`;
                if (this.energyTip) this.energyTip.style.left = `calc(${pct}% - 4px)`;
                if (this.energyPct) this.energyPct.textContent = `${roundedPct}%`;
            }

            if (this._hudCache.tier !== tier) {
                this._hudCache.tier = tier;
                let barColor, tipColor, glowColor;
                switch (tier) {
                    case 'HIGH':
                        barColor  = 'linear-gradient(90deg, #22d3ee, #00f0ff)';
                        tipColor  = '#00f0ff';
                        glowColor = 'rgba(0, 240, 255, 0.5)';
                        break;
                    case 'MED':
                        barColor  = 'linear-gradient(90deg, #84cc16, #a3e635)';
                        tipColor  = '#a3e635';
                        glowColor = 'rgba(163, 230, 53, 0.5)';
                        break;
                    case 'LOW':
                        barColor  = 'linear-gradient(90deg, #ea580c, #fb923c)';
                        tipColor  = '#fb923c';
                        glowColor = 'rgba(251, 146, 60, 0.5)';
                        break;
                    default:
                        barColor  = 'linear-gradient(90deg, #9f1239, #f43f5e)';
                        tipColor  = '#f43f5e';
                        glowColor = 'rgba(244, 63, 94, 0.5)';
                        break;
                }
                this.energyFill.style.background = barColor;
                this.energyFill.style.boxShadow  = `0 0 10px ${glowColor}`;
                if (this.energyTip) {
                    this.energyTip.style.background = tipColor;
                    this.energyTip.style.boxShadow  = `0 0 8px ${tipColor}`;
                }
                if (this.energyPct) this.energyPct.style.color = tipColor;

                const energyBar = document.getElementById('energy-bar-wrap');
                if (energyBar) {
                    energyBar.classList.toggle('energy-pulse-low', tier === 'ZERO' || tier === 'LOW');
                }
            }
        }

        // ── Shield HUD ──────────────────────────────────────────────────────
        if (this.shieldCount && this._hudCache.shieldCharges !== shieldCharges) {
            this._hudCache.shieldCharges = shieldCharges;
            this.shieldCount.textContent = shieldCharges > 0 ? `🛡×${shieldCharges}` : '';
            this.shieldCount.style.opacity = shieldCharges > 0 ? '1' : '0.3';
        }
        if (this.shieldActive) {
            const rem = shieldIsActive ? Math.ceil(shieldTimer) : 0;
            if (this._hudCache.shieldRem !== rem) {
                this._hudCache.shieldRem = rem;
                if (rem > 0) {
                    this.shieldActive.textContent = `🛡 ${rem}s`;
                    this.shieldActive.classList.add('shield-active-glow');
                } else {
                    this.shieldActive.textContent = '';
                    this.shieldActive.classList.remove('shield-active-glow');
                }
            }
        }
    }

    updateComboHUD(comboCount = 0) {
        if (!this.comboHud || !this.hudComboVal) return;
        if (this._hudCache.combo === comboCount) return;
        this._hudCache.combo = comboCount;
        if (comboCount >= 1) {
            this.comboHud.classList.remove('hidden');
            this.hudComboVal.textContent = `x${comboCount}`;
        } else {
            this.comboHud.classList.add('hidden');
        }
    }

    updateBossHUD(boss = null) {
        if (!this.bossHud) return;
        if (!boss) {
            if (this._hudCache.bossVisible !== false) {
                this._hudCache.bossVisible = false;
                this.bossHud.classList.add('hidden');
            }
            return;
        }
        if (this._hudCache.bossVisible !== true) {
            this._hudCache.bossVisible = true;
            this.bossHud.classList.remove('hidden');
        }
        const pct = Math.max(0, Math.min(100, Math.round((boss.hp / boss.maxHp) * 100)));
        if (this._hudCache.bossName !== boss.name && this.bossHudName) {
            this._hudCache.bossName = boss.name;
            this.bossHudName.textContent = boss.name;
        }
        if (this._hudCache.bossPct !== pct) {
            this._hudCache.bossPct = pct;
            if (this.bossHudHpText) this.bossHudHpText.textContent = `${pct}%`;
            if (this.bossBarFill) this.bossBarFill.style.width = `${pct}%`;
        }
    }

    updateExpeditionHUD(exp) {
        if (!exp) return;
        if (this.expeditionHud && this._hudCache.expVisible !== true) {
            this._hudCache.expVisible = true;
            this.expeditionHud.classList.remove('hidden');
        }
        const lvlText = exp.cfg.id === 'time_attack_120'
            ? `STAGE ${(exp.stageIndex || 0) + 1}/4`
            : 'HARD';
        const subText = exp.cfg.id === 'time_attack_120'
            ? (exp.currentStageName || 'STAGE 1 — 1.25x')
            : exp.cfg.destination;
        if (this._hudCache.lvl !== lvlText || this._hudCache.lvlSub !== subText) {
            this._hudCache.lvl = lvlText;
            this._hudCache.lvlSub = subText;
            this.hudLevelVal.textContent = lvlText;
            this.hudLevelName.textContent = subText;
        }
        const timeStr = this.formatTime(Math.ceil(exp.remaining));
        if (this._hudCache.time !== timeStr) {
            this._hudCache.time = timeStr;
            this.hudTimeVal.textContent = timeStr;
        }
        const scoreStr = Math.floor(exp.score).toLocaleString();
        if (this._hudCache.score !== scoreStr) {
            this._hudCache.score = scoreStr;
            this.hudScoreVal.textContent = scoreStr;
        }
        if (this.hudCoinVal && this._hudCache.coins !== exp.coinsCollected) {
            this._hudCache.coins = exp.coinsCollected;
            this.hudCoinVal.textContent = exp.coinsCollected;
        }
        const pct = Math.round(exp.energy);
        if (this.energyFill && this._hudCache.pct !== pct) {
            this._hudCache.pct = pct;
            this.energyFill.style.width = `${pct}%`;
            if (this.energyTip) this.energyTip.style.left = `calc(${pct}% - 4px)`;
            if (this.energyPct) this.energyPct.textContent = `${pct}%`;
        }
        const progPct = Math.min(100, Math.round(exp.progress));
        if (this._hudCache.expProg !== progPct) {
            this._hudCache.expProg = progPct;
            if (this.expProgText) this.expProgText.textContent = `${progPct}%`;
            if (this.expBarFill) this.expBarFill.style.width = `${progPct}%`;
        }
        if (this.expDestLabel && this._hudCache.expDest !== exp.cfg.destination) {
            this._hudCache.expDest = exp.cfg.destination;
            this.expDestLabel.textContent = `DEST: ${exp.cfg.destination}`;
        }
        if (this.expEventLabel && this._hudCache.expEvent !== exp.activeEventLabel) {
            this._hudCache.expEvent = exp.activeEventLabel;
            this.expEventLabel.textContent = exp.activeEventLabel;
        }
        const portalText = exp.wormholes?.getDiscoveryText?.() || '';
        if (this.expPortalLabel && this._hudCache.expPortal !== portalText) {
            this._hudCache.expPortal = portalText;
            this.expPortalLabel.textContent = portalText;
        }
    }

    showExpeditionResult({ success, reason, cfg, elapsed, progress, coinsCollected, energyRemaining, xpEarned = 0 }) {
        if (!this.expResultScreen) return;
        const badgeEl  = document.getElementById('exp-res-badge');
        const titleEl  = document.getElementById('exp-res-title');
        const reasonEl = document.getElementById('exp-res-reason');
        const timeEl   = document.getElementById('exp-res-time');
        const progEl   = document.getElementById('exp-res-progress');
        const coinsEl  = document.getElementById('exp-res-coins');
        const energyEl = document.getElementById('exp-res-energy');
        const xpEl     = document.getElementById('exp-res-xp');
        const rateEl   = document.getElementById('exp-res-rating');

        if (badgeEl) {
            badgeEl.textContent = cfg.title;
            badgeEl.className = `ta-badge ${cfg.rocketType === 'interceptor' ? 'ta-badge-hard' : 'ta-badge-mod'}`;
        }
        if (titleEl) {
            titleEl.textContent = success ? 'MISSION SURVIVED!' : 'MISSION FAILED';
            titleEl.classList.toggle('exp-success', success);
        }
        if (reasonEl) reasonEl.textContent = reason || '';
        if (timeEl) timeEl.textContent = this.formatTime(elapsed);
        if (progEl) progEl.textContent = `${Math.min(100, Math.round(progress))}%`;
        if (coinsEl) coinsEl.textContent = `${coinsCollected} 🪙`;
        if (energyEl) energyEl.textContent = `${Math.max(0, Math.round(energyRemaining))}%`;
        if (xpEl) xpEl.textContent = `+${xpEarned} XP`;

        let rating = 'C';
        if (success && energyRemaining >= 40) rating = 'S';
        else if (success) rating = 'A';
        else if (progress >= 60) rating = 'B';
        if (rateEl) rateEl.textContent = rating;

        this.expResultScreen.classList.remove('hidden');
    }

    updateGemHUD(gemCount = 0) {
        if (this.hudGemVal) {
            this.hudGemVal.textContent = Math.max(0, Math.floor(gemCount)).toLocaleString();
        }
    }

    updatePowerUpHUD(activePowerUps, activeWorld = null, windForce = 0) {
        if (!this.powerupHud) return;
        const pills = [];
        if (activePowerUps?.magnet > 0) {
            pills.push(`<span class="pu-pill pu-magnet">🧲 ${Math.ceil(activePowerUps.magnet)}s</span>`);
        }
        if (activePowerUps?.slowmo > 0) {
            pills.push(`<span class="pu-pill pu-slowmo">⏳ ${Math.ceil(activePowerUps.slowmo)}s</span>`);
        }
        if (activePowerUps?.doubleScore > 0) {
            pills.push(`<span class="pu-pill pu-double">⚡ 2x ${Math.ceil(activePowerUps.doubleScore)}s</span>`);
        }
        if ((activeWorld?.hasWind || activeWorld?.hasCurrents) && Math.abs(windForce) > 0.05) {
            const dir = windForce > 0 ? '→' : '←';
            const icon = activeWorld.hasCurrents ? '🌊' : '💨';
            pills.push(`<span class="pu-pill pu-wind">${icon} ${dir}</span>`);
        }
        const nextHtml = pills.join('');
        if (this._hudCache.powerupHtml !== nextHtml) {
            this._hudCache.powerupHtml = nextHtml;
            this.powerupHud.innerHTML = nextHtml;
        }
    }

    triggerLevelBanner(stageConfig) {
        const titleEl = document.getElementById('banner-title-text');
        const subEl   = document.getElementById('banner-sub-text');

        if (titleEl && subEl) {
            titleEl.textContent = `LEVEL ${stageConfig.LEVEL}!`;
            subEl.textContent   = `${stageConfig.NAME} HAS BEGUN`;

            this.levelUpBanner.classList.remove('banner-hidden');
            this.levelUpBanner.classList.add('banner-visible');

            setTimeout(() => {
                this.levelUpBanner.classList.remove('banner-visible');
                this.levelUpBanner.classList.add('banner-hidden');
            }, 2200);
        }
    }

    formatTime(seconds) {
        const mins = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60);
        return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }

    /* ── Analytics Bar Chart (game-over screen) ── */
    _drawAnalyticsChart(intervalCoins, survivalTime) {
        const canvas = this.chartCanvas;
        if (!canvas) return;

        const ctx = canvas.getContext('2d');
        const W = canvas.width  = canvas.offsetWidth  || 360;
        const H = canvas.height = canvas.offsetHeight || 100;

        ctx.clearRect(0, 0, W, H);

        const levels = ['LV1\n0-30s', 'LV2\n30-60s', 'LV3\n60-90s', 'LV4\n90-120s', 'LV5\n120s+'];
        const barCount = 5;
        const barW = (W - 60) / barCount;
        const maxVal = Math.max(1, ...intervalCoins);

        // Background
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.fillRect(0, 0, W, H);

        for (let i = 0; i < barCount; i++) {
            const val  = intervalCoins[i] || 0;
            const bH   = ((val / maxVal) * (H - 40)) || 0;
            const bX   = 30 + i * barW + barW * 0.15;
            const bW   = barW * 0.7;
            const bY   = H - 24 - bH;

            // Colour per level
            const colors = ['#00f0ff', '#a3e635', '#fb923c', '#f43f5e', '#c084fc'];
            ctx.fillStyle = colors[i];
            ctx.shadowColor = colors[i];
            ctx.shadowBlur = 8;
            ctx.fillRect(bX, bY, bW, bH);
            ctx.shadowBlur = 0;

            // Coin count label
            if (val > 0) {
                ctx.fillStyle = '#ffffff';
                ctx.font = 'bold 11px Orbitron, sans-serif';
                ctx.textAlign = 'center';
                ctx.fillText(val, bX + bW / 2, bY - 4);
            }

            // Level label (two lines)
            ctx.fillStyle = 'rgba(255,255,255,0.5)';
            ctx.font = '8px Outfit, sans-serif';
            ctx.textAlign = 'center';
            const lines = levels[i].split('\n');
            ctx.fillText(lines[0], bX + bW / 2, H - 12);
            ctx.fillText(lines[1] || '', bX + bW / 2, H - 2);
        }
    }
}
