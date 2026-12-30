/* -------------------------------------------------------------
   SHOOTING STARS - Player Character (Procedural Stickman)
   Smooth limb physics, animation states, crouch/jump, and collision.
   Integrates: energy-based posture / speed / jump, platform carry,
   coin collection, cartoon sounds.
   ------------------------------------------------------------- */

import { CONFIG } from './config.js';
import { TILE_STATE } from './floatingPlatforms.js';
import { getSkinById } from './skins.js';
import { MoonAstronautRenderer } from './characters/moonAstronaut/renderer.js';

export class Player {
    constructor() {
        this._moonAstronaut = new MoonAstronautRenderer();
        this.reset();
    }

    reset() {
        this.width = CONFIG.PLAYER.WIDTH;
        this.height = CONFIG.PLAYER.HEIGHT_STANDING;
        this.x = CONFIG.CANVAS_WIDTH / 2 - this.width / 2;
        this.y = CONFIG.GROUND_Y - this.height;

        this.vx = 0;
        this.vy = 0;

        this.facingRight = true;
        this.isGrounded = true;
        this.isCrouching = false;
        this.isDead = false;

        // Which platform tile the player is currently standing on (or null)
        this.standingOnTile = null;

        // Procedural Animation Variables
        this.animTimer = 0;
        this.landingSquish = 0; // Brief recoil compression on impact
        this.crouchProgress = 0; // Smooth 0 to 1 crouch transition

        // Sound cooldown tracking
        this.wasMoving = false;
        this.jumpSoundPlayed = false;

        // Near-miss tracking
        this.nearMissCooldown = 0;

        // Purely visual animation signals (zero gameplay/physics impact)
        this.damageTimer = 0;
        this.thrusterActive = false;
        this._moonAstronaut?.reset();

        // Motion trail for equipped skin
        this.trail = [];
    }

    /**
     * Main update — handles input, physics, platform collisions.
     * @param {Object}   input           - key state { left, right, jump, down }
     * @param {PlatformManager}         platformManager
     * @param {FloatingPlatformManager} floatingPlatforms
     * @param {SoundManager}            sound
     * @param {EnergyManager}           energyManager - may be null for menu preview
     */
    update(input, platformManager, floatingPlatforms, sound, energyManager = null, worldEffects = null, dt = 1 / 60) {
        if (this.isDead) return;

        const frameScale = Math.max(0.05, dt * 60);
        const now = performance.now() / 1000;

        // ── Gather energy-based physics multipliers (safe defaults if no manager) ──
        const speedMult = energyManager ? energyManager.speedMultiplier : 1.0;
        const jumpMult  = energyManager ? energyManager.jumpMultiplier  : 1.0;
        const cadence   = energyManager ? energyManager.cadence         : 1.0;

        // 1. Crouch State Logic
        const wantCrouch = input.down && this.isGrounded;
        if (wantCrouch) {
            this.isCrouching = true;
            this.height = CONFIG.PLAYER.HEIGHT_CROUCHING;
        } else {
            this.isCrouching = false;
            this.height = CONFIG.PLAYER.HEIGHT_STANDING;
        }

        // Smooth crouch lerp for limb rendering
        const targetCrouch = this.isCrouching ? 1 : 0;
        this.crouchProgress += (targetCrouch - this.crouchProgress) * Math.min(1, 0.3 * frameScale);

        // 2. Horizontal Movement Logic (speed scaled by energy & dt)
        const baseSpeed = this.isCrouching ? CONFIG.PLAYER.CROUCH_SPEED : CONFIG.PLAYER.WALK_SPEED;
        const moveSpeed = baseSpeed * speedMult;
        const isMovingHorizontal = input.left || input.right;

        if (input.left) {
            this.vx -= CONFIG.PLAYER.ACCELERATION * frameScale;
            this.facingRight = false;
        } else if (input.right) {
            this.vx += CONFIG.PLAYER.ACCELERATION * frameScale;
            this.facingRight = true;
        } else {
            this.vx *= Math.pow(CONFIG.PLAYER.FRICTION, frameScale);
        }

        // Clamp horizontal velocity to energy-adjusted max
        this.vx = Math.max(-moveSpeed, Math.min(moveSpeed, this.vx));

        // Platform carry: if standing on a floating tile, add its delta
        if (this.standingOnTile && this.standingOnTile.state !== TILE_STATE.GONE) {
            this.x += this.standingOnTile.dx;
        }

        this.x += (this.vx + (worldEffects?.windForce || 0)) * frameScale;

        // Keep inside screen bounds
        if (this.x < 10) {
            this.x = 10;
            this.vx = 0;
        } else if (this.x + this.width > CONFIG.CANVAS_WIDTH - 10) {
            this.x = CONFIG.CANVAS_WIDTH - 10 - this.width;
            this.vx = 0;
        }

        // 3. Funny Movement Sounds — interval adjusted by energy cadence
        if (this.isGrounded && isMovingHorizontal && Math.abs(this.vx) > 2) {
            sound.playMoveSound(now, cadence);
        }

        // 4. Vertical Physics & Jump Logic (jump force scaled by energy & dt)
        if (input.jump && this.isGrounded && !this.isCrouching) {
            this.vy = CONFIG.PLAYER.JUMP_FORCE * jumpMult;
            this.isGrounded = false;
            this.standingOnTile = null;
            sound.playJump();
            this.jumpSoundPlayed = true;
        } else {
            this.jumpSoundPlayed = false;
        }

        // Apply Gravity (scaled by world gravity multiplier & dt)
        this.vy += CONFIG.PLAYER.GRAVITY * (worldEffects?.gravityMult || 1.0) * frameScale;

        // Platform carry: add vertical delta if standing on moving tile
        if (this.standingOnTile && this.standingOnTile.state !== TILE_STATE.GONE) {
            this.y += this.standingOnTile.dy;
        }

        this.y += this.vy * frameScale;

        // 5. Reset grounded state before collision checks
        const wasGrounded = this.isGrounded;
        this.isGrounded = false;
        this.standingOnTile = null;

        const feetX = this.x + this.width / 2;
        const currentFeetY = this.y + this.height;

        // 6a. Check main ground platform segments (anti-tunneling: catch any fall >= groundSurfaceY)
        const groundSurfaceY = platformManager.getGroundYAt(feetX);
        if (groundSurfaceY !== null) {
            if (this.vy >= 0 && currentFeetY >= groundSurfaceY) {
                if (!wasGrounded) {
                    this.landingSquish = 0.8;
                }
                this.y = groundSurfaceY - this.height;
                this.vy = 0;
                this.isGrounded = true;
            }
        }

        // 6b. Check floating platform tiles (only if not already grounded below main platform)
        if (!this.isGrounded && floatingPlatforms) {
            const tile = floatingPlatforms.getTileAt(feetX, currentFeetY, this.vy);
            if (tile) {
                if (!wasGrounded) {
                    this.landingSquish = 0.8;
                }
                const surf = tile.y + tile.shakeOffset.y;
                this.y = surf - this.height;
                this.vy = 0;
                this.isGrounded = true;
                this.standingOnTile = tile;
                // Notify tile that player is standing on it
                tile.onPlayerStand(dt, sound);
            }
        }

        // If standing on tile, also carry vertical position next frame
        if (this.isGrounded && this.standingOnTile === null && floatingPlatforms) {
            // Check if we're resting on a floating tile even without landing this frame
            const standTile = floatingPlatforms.getStandingTile(this.x, this.y, this.width, this.height);
            if (standTile && standTile.state !== TILE_STATE.GONE) {
                this.standingOnTile = standTile;
            }
        }

        // Decay landing recoil
        this.landingSquish *= Math.pow(0.75, frameScale);

        // Update animation stride counter — speed scaled by energy cadence & dt
        if (this.isGrounded && Math.abs(this.vx) > 0.5) {
            this.animTimer += Math.abs(this.vx) * 0.15 * cadence * frameScale;
        } else if (!this.isGrounded) {
            this.animTimer += 0.1 * frameScale;
        }

        // Near-miss cooldown decay
        if (this.nearMissCooldown > 0) {
            this.nearMissCooldown = Math.max(0, this.nearMissCooldown - dt);
        }

        // Visual-only damage recoil timer decay
        if (this.damageTimer > 0) {
            this.damageTimer = Math.max(0, this.damageTimer - dt);
        }

        // Update motion trail when moving/airborne
        if (Math.abs(this.vx) > 0.8 || !this.isGrounded) {
            this.trail.push({
                x: this.x + this.width / 2,
                y: this.y + this.height * 0.55,
                alpha: 0.55
            });
            if (this.trail.length > 10) this.trail.shift();
        }
        for (let i = this.trail.length - 1; i >= 0; i--) {
            this.trail[i].alpha -= 0.055 * frameScale;
            if (this.trail[i].alpha <= 0) this.trail.splice(i, 1);
        }
    }

    /**
     * Check if a hazard is very close (near miss). Marks hazard so it counts once.
     */
    checkNearMiss(hazard, hazardHitbox, sound) {
        if (!hazard || hazard._nearMissed || this.nearMissCooldown > 0) return false;
        const playerHB = this.getHitbox();

        // Expand player hitbox by 20px for near-miss zone
        const expanded = {
            x: playerHB.x - 20,
            y: playerHB.y - 20,
            width: playerHB.width + 40,
            height: playerHB.height + 40
        };

        if (
            expanded.x < hazardHitbox.x + hazardHitbox.width &&
            expanded.x + expanded.width > hazardHitbox.x &&
            expanded.y < hazardHitbox.y + hazardHitbox.height &&
            expanded.y + expanded.height > hazardHitbox.y
        ) {
            hazard._nearMissed = true;
            sound.playNearMiss();
            this.nearMissCooldown = 0.45;
            return true;
        }
        return false;
    }

    // Returns bounding box for collision detection
    getHitbox() {
        const headR = CONFIG.PLAYER.HEAD_RADIUS;
        const currentHeight = this.height;
        return {
            x: this.x + 4,
            y: this.y + headR * 0.5,
            width: this.width - 8,
            height: currentHeight - headR * 0.5
        };
    }

    /**
     * @param {CanvasRenderingContext2D} ctx
     * @param {EnergyManager} energyManager - may be null
     * @param {boolean} shieldActive
     * @param {string} skinId
     * @param {{ worldId?: string, dt?: number, thrusterActive?: boolean }} [renderOptions]
     */
    draw(ctx, energyManager = null, shieldActive = false, skinId = 'cyan', renderOptions = null) {
        // Strictly Moon Base ('moon') uses the stylized astronaut renderer.
        // Every other world (and any omitted worldId) keeps the original stickman untouched.
        if (renderOptions && renderOptions.worldId === 'moon') {
            this._moonAstronaut.draw(ctx, this, energyManager, shieldActive, skinId, renderOptions);
            return;
        }

        ctx.save();
        const skin = getSkinById(skinId);

        // Draw equipped skin fading motion trail
        if (this.trail.length > 0) {
            for (let i = 0; i < this.trail.length; i++) {
                const pt = this.trail[i];
                const r = 4 + (i / this.trail.length) * 6;
                ctx.save();
                ctx.globalAlpha = Math.max(0, pt.alpha * 0.65);
                ctx.fillStyle = skin.trail;
                if (!window.__ssLowPerf) {
                    ctx.shadowColor = skin.glow;
                    ctx.shadowBlur = 10;
                }
                ctx.beginPath();
                ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
            }
        }

        const lean = energyManager ? energyManager.lean : 0;
        const tier = energyManager ? energyManager.tier : 'HIGH';

        const centerX = this.x + this.width / 2;
        const feetY = this.y + this.height + this.landingSquish * 6;
        const headR = CONFIG.PLAYER.HEAD_RADIUS;

        // Compute posture keypoints based on crouch progress & jump state
        const standingHeight = CONFIG.PLAYER.HEIGHT_STANDING;
        const crouchingHeight = CONFIG.PLAYER.HEIGHT_CROUCHING;
        const currentHeight = standingHeight - (standingHeight - crouchingHeight) * this.crouchProgress;

        const hipY  = feetY - currentHeight * 0.45;
        const neckY = feetY - currentHeight * 0.82;
        const headCenterY = neckY - headR;

        // ── Forward-lean offset (applied to torso + head when on ground or tired) ──
        // Lean shifts the head/neck forward relative to the hip
        const effectiveLean = this.isCrouching ? 0 : lean;
        const leanDir = this.facingRight ? 1 : -1;
        const leanOffsetX = Math.sin(effectiveLean) * (currentHeight * 0.4) * leanDir;
        const leanOffsetY = -(1 - Math.cos(effectiveLean)) * (currentHeight * 0.2); // slight dip when leaning

        const leanedNeckX  = centerX + leanOffsetX;
        const leanedNeckY  = neckY + leanOffsetY;
        const leanedHeadX  = leanedNeckX + Math.sin(effectiveLean) * headR * 1.5 * leanDir;
        const leanedHeadY  = leanedNeckY - headR;

        // 1. Draw Stickman Shadow on Ground (if near platform)
        if (this.isGrounded) {
            ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
            ctx.beginPath();
            ctx.ellipse(centerX, feetY + 2, 16 - this.crouchProgress * 4, 4, 0, 0, Math.PI * 2);
            ctx.fill();
        }

        // ── Shield bubble effect ──
        if (shieldActive) {
            const shieldPulse = 0.5 + 0.5 * Math.sin(performance.now() * 0.006);
            ctx.save();
            ctx.globalAlpha = 0.25 + shieldPulse * 0.15;
            ctx.fillStyle = '#00f0ff';
            ctx.shadowColor = '#00f0ff';
            ctx.shadowBlur = 30;
            ctx.beginPath();
            ctx.ellipse(centerX, this.y + currentHeight / 2, this.width * 1.8, currentHeight * 0.65, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();

            // Shield ring
            ctx.save();
            ctx.globalAlpha = 0.5 + shieldPulse * 0.3;
            ctx.strokeStyle = '#00f0ff';
            ctx.lineWidth = 2.5;
            ctx.shadowColor = '#00f0ff';
            ctx.shadowBlur = 12;
            ctx.beginPath();
            ctx.ellipse(centerX, this.y + currentHeight / 2, this.width * 1.8, currentHeight * 0.65, 0, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
        }

        // ── Stickman body colour changes with equipped skin & theme ──
        const isLightTheme = document.documentElement.getAttribute('data-theme') === 'light';
        let glowColor = skin.glow;
        let bodyColor = isLightTheme ? skin.bodyLight : skin.bodyDark;
        if (tier === 'LOW' && skin.id === 'cyan') {
            glowColor = isLightTheme ? '#ea580c' : '#fb923c';
        } else if (tier === 'ZERO' && skin.id === 'cyan') {
            glowColor = isLightTheme ? '#e11d48' : '#f43f5e';
        }
        if (this.standingOnTile && skin.id === 'cyan') {
            glowColor = isLightTheme ? '#0369a1' : '#88eeff';
        }

        ctx.strokeStyle = bodyColor;
        ctx.lineWidth = 3.5;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.shadowColor = glowColor;
        ctx.shadowBlur = isLightTheme ? 6 : 8;

        const dir = this.facingRight ? 1 : -1;

        // 2. Draw Head & Face Detail
        ctx.fillStyle = bodyColor;
        ctx.beginPath();
        ctx.arc(leanedHeadX, leanedHeadY, headR, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Eye (gives direction & expression)
        ctx.fillStyle = isLightTheme ? '#ffffff' : '#0a0c16';
        const eyeX = leanedHeadX + dir * (headR * 0.4);
        const eyeY = leanedHeadY - 1;
        ctx.beginPath();
        ctx.arc(eyeX, eyeY, 2, 0, Math.PI * 2);
        ctx.fill();

        // Tired droopy expression for LOW/ZERO tiers
        if (tier === 'LOW' || tier === 'ZERO') {
            // Tired squint — small dark band
            ctx.strokeStyle = '#0a0c16';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.arc(eyeX, eyeY + 0.5, 2, Math.PI, 0);
            ctx.stroke();
        }

        // 3. Draw Torso (leaned from hip to neck)
        ctx.strokeStyle = bodyColor;
        ctx.lineWidth = 3.5;
        if (!window.__ssLowPerf) {
            ctx.shadowColor = glowColor;
            ctx.shadowBlur = 6;
        }
        ctx.beginPath();
        ctx.moveTo(centerX, hipY);
        ctx.lineTo(leanedNeckX, leanedNeckY);
        ctx.stroke();

        // 4. Draw Legs (Procedural Walking / Jumping / Crouching)
        const stride = Math.sin(this.animTimer);

        let leftFootX, leftFootY, rightFootX, rightFootY;
        let leftKneeX, leftKneeY, rightKneeX, rightKneeY;

        if (this.isCrouching) {
            leftKneeX  = centerX - 12;
            leftKneeY  = hipY + 10;
            leftFootX  = centerX - 14;
            leftFootY  = feetY;
            rightKneeX = centerX + 12;
            rightKneeY = hipY + 10;
            rightFootX = centerX + 14;
            rightFootY = feetY;
        } else if (!this.isGrounded) {
            leftKneeX  = centerX - 8 * dir;
            leftKneeY  = hipY + 12;
            leftFootX  = centerX - 12 * dir;
            leftFootY  = feetY - 8;
            rightKneeX = centerX + 10 * dir;
            rightKneeY = hipY + 8;
            rightFootX = centerX + 6 * dir;
            rightFootY = feetY - 4;
        } else {
            const legAngle1 = stride * 0.5;
            const legAngle2 = -stride * 0.5;
            leftKneeX  = centerX + Math.sin(legAngle1) * 14;
            leftKneeY  = hipY + Math.cos(legAngle1) * 14;
            leftFootX  = leftKneeX + Math.sin(legAngle1) * 16;
            leftFootY  = feetY;
            rightKneeX = centerX + Math.sin(legAngle2) * 14;
            rightKneeY = hipY + Math.cos(legAngle2) * 14;
            rightFootX = rightKneeX + Math.sin(legAngle2) * 16;
            rightFootY = feetY;
        }

        ctx.beginPath();
        ctx.moveTo(centerX, hipY);
        ctx.lineTo(leftKneeX, leftKneeY);
        ctx.lineTo(leftFootX, leftFootY);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(centerX, hipY);
        ctx.lineTo(rightKneeX, rightKneeY);
        ctx.lineTo(rightFootX, rightFootY);
        ctx.stroke();

        // 5. Draw Arms (Procedural Arm Swing / Crouch / Jump)
        const shoulderY = leanedNeckY + 6;
        let leftHandX, leftHandY, rightHandX, rightHandY;

        if (this.isCrouching) {
            leftHandX  = leanedNeckX - 12 * dir;
            leftHandY  = shoulderY + 18;
            rightHandX = leanedNeckX + 8 * dir;
            rightHandY = shoulderY + 18;
        } else if (!this.isGrounded) {
            leftHandX  = leanedNeckX - 14 * dir;
            leftHandY  = shoulderY - 12;
            rightHandX = leanedNeckX + 16 * dir;
            rightHandY = shoulderY - 10;
        } else {
            const armAngle1 = -stride * 0.6 * dir;
            const armAngle2 =  stride * 0.6 * dir;
            leftHandX  = leanedNeckX + Math.sin(armAngle1) * 18;
            leftHandY  = shoulderY   + Math.cos(armAngle1) * 18;
            rightHandX = leanedNeckX + Math.sin(armAngle2) * 18;
            rightHandY = shoulderY   + Math.cos(armAngle2) * 18;
        }

        ctx.beginPath();
        ctx.moveTo(leanedNeckX, shoulderY);
        ctx.lineTo(leftHandX, leftHandY);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(leanedNeckX, shoulderY);
        ctx.lineTo(rightHandX, rightHandY);
        ctx.stroke();

        ctx.restore();
    }
}
