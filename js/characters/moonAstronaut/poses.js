/* -------------------------------------------------------------
   SHOOTING SKY — Moon Base Astronaut Pose Definitions
   Pure declarative state selection, pose angles, and smooth
   exponential damping across all 8 required animation states.
   Zero gameplay or collision state mutations.
   ------------------------------------------------------------- */

export const MOON_POSE_STATE = Object.freeze({
    IDLE: 'idle',
    RUNNING: 'running',
    JUMPING: 'jumping',
    FALLING: 'falling',
    LANDING: 'landing',
    CROUCHING: 'crouching',
    DAMAGE: 'damage',
    THRUSTER: 'thruster'
});

const DEG = Math.PI / 180;
const MAX_COMBINED_TORSO_RAD = 34 * DEG;
const MIN_COMBINED_TORSO_RAD = -26 * DEG;

/**
 * Selects the active visual pose from existing Player & render signals.
 */
export function selectMoonPoseState({
    vx = 0,
    vy = 0,
    isGrounded = true,
    isCrouching = false,
    crouchProgress = 0,
    landingSquish = 0,
    damageTimer = 0,
    thrusterActive = false
} = {}) {
    if (damageTimer > 0) return MOON_POSE_STATE.DAMAGE;
    if (thrusterActive) return MOON_POSE_STATE.THRUSTER;
    if (!isGrounded && vy < -0.5) return MOON_POSE_STATE.JUMPING;
    if (!isGrounded) return MOON_POSE_STATE.FALLING;
    if (isCrouching || crouchProgress > 0.35) return MOON_POSE_STATE.CROUCHING;
    if (landingSquish > 0.08) return MOON_POSE_STATE.LANDING;
    if (Math.abs(vx) > 0.5) return MOON_POSE_STATE.RUNNING;
    return MOON_POSE_STATE.IDLE;
}

/**
 * Computes target joint angles (in radians) & FX flags for a pose state.
 * Angles are relative to vertical-down (0 = straight down, + = forward/right).
 */
export function computeTargetPose(stateName, {
    time = 0,
    animTimer = 0,
    crouchProgress = 0,
    landingSquish = 0,
    energyLean = 0
} = {}) {
    let pose;

    switch (stateName) {
        case MOON_POSE_STATE.RUNNING: {
            const stride = Math.sin(animTimer);
            const bounce = Math.abs(Math.sin(animTimer)) * 2.6;
            pose = {
                hipOffsetY: -bounce,
                torsoAngle: 11 * DEG,
                headCounterAngle: -5 * DEG,
                frontLegUpper: stride * 34 * DEG,
                frontLegLower: Math.max(8, -stride * 38) * DEG,
                backLegUpper: -stride * 34 * DEG,
                backLegLower: Math.max(8, stride * 38) * DEG,
                frontArmUpper: -stride * 36 * DEG,
                frontArmLower: 26 * DEG,
                backArmUpper: stride * 36 * DEG,
                backArmLower: 26 * DEG,
                showDust: true,
                dustIntensity: 0.65,
                showThruster: false,
                showDamageRing: false
            };
            break;
        }

        case MOON_POSE_STATE.JUMPING: {
            pose = {
                hipOffsetY: -2,
                torsoAngle: -7 * DEG,
                headCounterAngle: 4 * DEG,
                frontLegUpper: 42 * DEG,
                frontLegLower: -68 * DEG,
                backLegUpper: -16 * DEG,
                backLegLower: -14 * DEG,
                frontArmUpper: -48 * DEG,
                frontArmLower: 35 * DEG,
                backArmUpper: 54 * DEG,
                backArmLower: 24 * DEG,
                showDust: false,
                dustIntensity: 0,
                showThruster: false,
                showDamageRing: false
            };
            break;
        }

        case MOON_POSE_STATE.FALLING: {
            const drift = Math.sin(time * 4.5) * 4 * DEG;
            pose = {
                hipOffsetY: Math.sin(time * 4) * 1.0,
                torsoAngle: -10 * DEG,
                headCounterAngle: 6 * DEG,
                frontLegUpper: 18 * DEG + drift,
                frontLegLower: -26 * DEG,
                backLegUpper: -18 * DEG - drift,
                backLegLower: -22 * DEG,
                frontArmUpper: -72 * DEG + drift,
                frontArmLower: 18 * DEG,
                backArmUpper: 68 * DEG - drift,
                backArmLower: 16 * DEG,
                showDust: false,
                dustIntensity: 0,
                showThruster: false,
                showDamageRing: false
            };
            break;
        }

        case MOON_POSE_STATE.LANDING: {
            const squish = Math.max(0.25, Math.min(1, landingSquish));
            pose = {
                hipOffsetY: 3 + squish * 5.5,
                torsoAngle: (8 + squish * 6) * DEG,
                headCounterAngle: -6 * DEG,
                frontLegUpper: (26 + squish * 14) * DEG,
                frontLegLower: -(48 + squish * 20) * DEG,
                backLegUpper: -(22 + squish * 12) * DEG,
                backLegLower: -(42 + squish * 18) * DEG,
                frontArmUpper: -42 * DEG,
                frontArmLower: 16 * DEG,
                backArmUpper: 44 * DEG,
                backArmLower: 14 * DEG,
                showDust: true,
                dustIntensity: Math.min(1, 0.55 + squish * 0.45),
                showThruster: false,
                showDamageRing: false
            };
            break;
        }

        case MOON_POSE_STATE.CROUCHING: {
            const c = Math.max(0.35, Math.min(1, crouchProgress || 1));
            pose = {
                hipOffsetY: 9.5 + c * 3.5,
                torsoAngle: 26 * DEG,
                headCounterAngle: -18 * DEG,
                frontLegUpper: 58 * DEG,
                frontLegLower: -96 * DEG,
                backLegUpper: -38 * DEG,
                backLegLower: -82 * DEG,
                frontArmUpper: 28 * DEG,
                frontArmLower: -36 * DEG,
                backArmUpper: 18 * DEG,
                backArmLower: -28 * DEG,
                showDust: false,
                dustIntensity: 0,
                showThruster: false,
                showDamageRing: false
            };
            break;
        }

        case MOON_POSE_STATE.DAMAGE: {
            pose = {
                hipOffsetY: 1,
                torsoAngle: -18 * DEG,
                headCounterAngle: 10 * DEG,
                frontLegUpper: 20 * DEG,
                frontLegLower: -16 * DEG,
                backLegUpper: -24 * DEG,
                backLegLower: -18 * DEG,
                frontArmUpper: -98 * DEG,
                frontArmLower: 40 * DEG,
                backArmUpper: 82 * DEG,
                backArmLower: 26 * DEG,
                showDust: false,
                dustIntensity: 0,
                showThruster: false,
                showDamageRing: true
            };
            break;
        }

        case MOON_POSE_STATE.THRUSTER: {
            const flutter = Math.sin(time * 24) * 3 * DEG;
            pose = {
                hipOffsetY: -2,
                torsoAngle: 14 * DEG,
                headCounterAngle: -7 * DEG,
                frontLegUpper: -16 * DEG + flutter,
                frontLegLower: -22 * DEG,
                backLegUpper: -30 * DEG - flutter,
                backLegLower: -26 * DEG,
                frontArmUpper: -36 * DEG,
                frontArmLower: 22 * DEG,
                backArmUpper: 42 * DEG,
                backArmLower: 20 * DEG,
                showDust: false,
                dustIntensity: 0,
                showThruster: true,
                showDamageRing: false
            };
            break;
        }

        case MOON_POSE_STATE.IDLE:
        default: {
            const breath = Math.sin(time * 2.6);
            pose = {
                hipOffsetY: breath * 1.4,
                torsoAngle: breath * 1.5 * DEG,
                headCounterAngle: -breath * 1.0 * DEG,
                frontLegUpper: 4 * DEG,
                frontLegLower: -4 * DEG,
                backLegUpper: -5 * DEG,
                backLegLower: -3 * DEG,
                frontArmUpper: 6 * DEG + breath * 2 * DEG,
                frontArmLower: 10 * DEG,
                backArmUpper: -8 * DEG - breath * 2 * DEG,
                backArmLower: 10 * DEG,
                showDust: false,
                dustIntensity: 0,
                showThruster: false,
                showDamageRing: false
            };
            break;
        }
    }

    // Safely blend energy lean without ever folding helmet into the ground
    const clampedEnergyLean = Math.max(0, Math.min(0.42, Number.isFinite(energyLean) ? energyLean : 0));
    pose.torsoAngle = Math.max(
        MIN_COMBINED_TORSO_RAD,
        Math.min(MAX_COMBINED_TORSO_RAD, pose.torsoAngle + clampedEnergyLean * 0.55)
    );
    return pose;
}

export function createNeutralPose() {
    return computeTargetPose(MOON_POSE_STATE.IDLE);
}

const NUMERIC_POSE_KEYS = [
    'hipOffsetY',
    'torsoAngle',
    'headCounterAngle',
    'frontLegUpper',
    'frontLegLower',
    'backLegUpper',
    'backLegLower',
    'frontArmUpper',
    'frontArmLower',
    'backArmUpper',
    'backArmLower',
    'dustIntensity'
];

/**
 * Exponentially blends current pose angles toward target pose for silky transitions.
 */
export function blendPose(current, target, dt = 1 / 60) {
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 1 / 60;
    const t = 1 - Math.exp(-14 * safeDt);
    const out = { ...target };
    for (const key of NUMERIC_POSE_KEYS) {
        const a = Number.isFinite(current?.[key]) ? current[key] : target[key];
        const b = Number.isFinite(target[key]) ? target[key] : a;
        out[key] = a + (b - a) * t;
    }
    out.showDust = Boolean(target.showDust);
    out.showThruster = Boolean(target.showThruster);
    out.showDamageRing = Boolean(target.showDamageRing);
    return out;
}
