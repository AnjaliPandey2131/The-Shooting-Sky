/* -------------------------------------------------------------
   SHOOTING STARS - Ghost Rival Recorder & Renderer
   Records lightweight position samples every 0.25s and renders
   a translucent rival stickman during subsequent runs.
   ------------------------------------------------------------- */

const LOCAL_GHOST_KEY = 'shooting_stars_best_ghost_v1';

export function loadLocalBestGhost() {
    try {
        const raw = localStorage.getItem(LOCAL_GHOST_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed?.frames) ? parsed : null;
    } catch (e) {
        return null;
    }
}

export function saveLocalBestGhost(ghostData) {
    try {
        if (ghostData && Array.isArray(ghostData.frames)) {
            localStorage.setItem(LOCAL_GHOST_KEY, JSON.stringify(ghostData));
        }
    } catch (e) {}
}

export class GhostManager {
    constructor() {
        this.reset();
    }

    reset(rivalGhost = null) {
        this.recordTimer = 0;
        this.recordedFrames = []; // [t, x, y, crouching]
        this.rivalFrames = Array.isArray(rivalGhost?.frames) ? rivalGhost.frames : [];
        this.rivalLabel = rivalGhost?.label || 'PB GHOST';
        this.rivalCursor = 0;
        this.currentPos = null;
    }

    update(dt, elapsed, player) {
        // Record player sample every 0.25s (cap at 480 frames = 120s)
        this.recordTimer += dt;
        if (this.recordTimer >= 0.25 && this.recordedFrames.length < 480) {
            this.recordTimer = 0;
            this.recordedFrames.push([
                Math.round(elapsed * 100) / 100,
                Math.round(player.x),
                Math.round(player.y),
                player.isCrouching ? 1 : 0
            ]);
        }

        // Playback rival ghost
        if (this.rivalFrames.length === 0) {
            this.currentPos = null;
            return;
        }
        while (
            this.rivalCursor + 1 < this.rivalFrames.length &&
            this.rivalFrames[this.rivalCursor + 1][0] <= elapsed
        ) {
            this.rivalCursor++;
        }
        const f = this.rivalFrames[this.rivalCursor];
        if (elapsed > this.rivalFrames[this.rivalFrames.length - 1][0] + 1.5) {
            this.currentPos = null;
            return;
        }
        this.currentPos = { x: f[1], y: f[2], crouch: f[3] === 1 };
    }

    exportGhost(label = 'PB GHOST') {
        return {
            label,
            frames: this.recordedFrames
        };
    }

    draw(ctx) {
        if (!this.currentPos) return;
        const { x, y, crouch } = this.currentPos;
        const h = crouch ? 30 : 48;
        const cx = x + 15;

        ctx.save();
        ctx.globalAlpha = 0.42;
        ctx.strokeStyle = '#c084fc';
        ctx.fillStyle = '#c084fc';
        ctx.lineWidth = 2.5;

        // Head
        ctx.beginPath();
        ctx.arc(cx, y + 8, 7, 0, Math.PI * 2);
        ctx.stroke();

        // Body
        ctx.beginPath();
        ctx.moveTo(cx, y + 15);
        ctx.lineTo(cx, y + h * 0.68);
        ctx.lineTo(cx - 8, y + h);
        ctx.moveTo(cx, y + h * 0.68);
        ctx.lineTo(cx + 8, y + h);
        ctx.moveTo(cx - 10, y + h * 0.45);
        ctx.lineTo(cx + 10, y + h * 0.45);
        ctx.stroke();

        // Label
        ctx.globalAlpha = 0.72;
        ctx.font = 'bold 9px Orbitron, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(this.rivalLabel, cx, y - 6);
        ctx.restore();
    }
}
