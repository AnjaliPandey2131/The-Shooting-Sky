# Shooting Sky — Moon Base Astronaut (Stage 1A: Design Foundation)

> **Status:** Design Only — **NOT** integrated into the live game.
> **Scope:** **Moon Base (`moon`) ONLY.** Earth Orbit, Mars Storm, Cyber Void, and Abyss Ocean keep their existing character renderer.
> **Visual Reference Sheets:**
> - [moon-astronaut-turnaround.svg](./moon-astronaut-turnaround.svg) — Front, 3/4, Side Profile, Back views + palette + `30×76` collision overlay.
> - [moon-astronaut-poses.svg](./moon-astronaut-poses.svg) — All 8 animation poses with consistent proportions.

*(Note: No new astronaut reference images were attached in the Stage 1A request; these vector sheets follow the written brief and Shooting Sky's visual identity. Proportions and details can be adjusted as soon as reference images are provided.)*

---

## 1. Existing Player Architecture Findings

Inspected files: `js/player.js`, `js/config.js`, `js/skins.js`, `js/energy.js`.

- **Rendering is hardcoded inside `Player.draw()` (`js/player.js:252-494`):** Stickman head, torso, legs, arms, shield bubble, and skin motion trail are drawn directly in one monolithic method. There is no world-specific renderer dispatch.
- **Collision & physics dimensions (`js/config.js:17-28`):**
  - `WIDTH: 30`, `HEIGHT_STANDING: 76`, `HEIGHT_CROUCHING: 42`, `HEAD_RADIUS: 11`.
  - `getHitbox()` (`js/player.js:235-244`): `{ x: this.x + 4, y: this.y + headR * 0.5, width: this.width - 8, height: this.height - headR * 0.5 }`.
- **Available animation inputs already computed in `Player`:**
  - `vx`, `vy`, `facingRight`, `isGrounded`, `isCrouching`, `crouchProgress` (`0..1`), `landingSquish` (`0..0.8`), `animTimer`, `isDead`, `trail`.
  - Energy system (`js/energy.js`): `energyManager.lean`, `energyManager.tier` (`HIGH`/`MED`/`LOW`/`ZERO`), `energyManager.cadence`, `energyManager.shieldActive`.
- **Missing state inputs for Stage 1B:**
  - No `damageTimer` / `hitFlashTimer` on `Player` (needed for pose #7 Taking Damage).
  - No `thrusterActive` flag on `Player` (can bind cleanly to existing `dashActiveTimer > 0` in `GameEngine` or future Moon jump-boost input for pose #8 Thruster Activation).
- **Skins compatibility (`js/skins.js`):** Existing 5 skins override `bodyDark`/`bodyLight`/`glow`/`trail`. For Moon Base, the EVA suit stays crisp white/cool-grey; skins can tint only the **chest crest glow, backpack indicator dot, visor rim accent, or motion trail** so the astronaut never loses its lunar identity.

---

## 2. Final Proposed Appearance & Proportions

**Proportions (~2.6 heads tall, cute stylized arcade hero, anchored to `CONFIG.PLAYER` feet line):**

| Part | Visual Dimensions (game px) | Notes |
|---|---|---|
| **Collision Box (unchanged)** | `30 × 76` standing, `30 × 42` crouching | Hitbox stays 100% decoupled from visual silhouette |
| **Helmet** | `~29 × 27` rounded capsule (`rx = 13`) | Slightly oversized for mobile readability & charm |
| **Visor** | `~20 × 15` curved front inset | Reflective golden-amber gradient + crisp highlight arc |
| **Collar Ring** | `~18 × 4` rounded slate ring | Bridges helmet & torso cleanly across all tilts |
| **Torso** | `~20 × 26` rounded EVA body | Belt line, subtle panel seam, cyan Shooting Sky chest star |
| **Life-Support Backpack** | `~10 × 22` compact rear pack | Twin dark-slate thruster nozzle outlets at bottom |
| **Upper/Lower Arms + Gloves** | `~10` / `~9` px segments, `r = 4` gloves | Rounded protective gloves with slate cuff rings |
| **Upper/Lower Legs + Boots** | `~11` / `~11` px segments, `~14 × 8` boots | Chunky boots with `#334155` soles + soft grey lunar dust marks |

---

## 3. Moon-Specific Colour Palette

*(Cool lunar palette — zero Mars-red or terracotta suit accents.)*

| Role | Hex | Usage |
|---|---|---|
| **Suit White** | `#f1f5f9` | Helmet, torso, front limbs |
| **Suit Shade** | `#cbd5e1` | Back limbs, subtle underside shading |
| **Lunar Dust** | `#94a3b8` | Soft dust scuffs on boots/lower legs, dust puffs, knee/collar rings |
| **Pack / Joints** | `#64748b` | Life-support backpack, cuffs, belt accents |
| **Boot Soles / Outlines** | `#334155` / `#475569` | High-contrast soles, nozzle housings, clean crisp outlines |
| **Visor Gold** | `#f59e0b` (deep `#78350f` edge) | Curved reflective helmet visor |
| **Visor Highlight** | `#fef08a` / `#fef9c3` | Upper glossy reflection arc & glint dot |
| **Insignia / Thruster Puff** | `#38bdf8` (core `#e0f2fe`) | Tiny Shooting Sky chest crest & directional thruster puffs |
| **Damage Flash Accent** | `#fb7185` (ring/outline only) | Temporary hit reaction without distorting proportions |

---

## 4. All 8 Animation Poses & Animation Rules

| # | State | Trigger Condition | Key Motion & Pose Rules |
|---:|---|---|---|
| 1 | **Idle / Standing** | `isGrounded && \|vx\| <= 0.5 && !isCrouching` | Upright neutral stance; gentle sine breathing bob (`±1.5px` torso/helmet). |
| 2 | **Running / Walking** | `isGrounded && \|vx\| > 0.5 && !isCrouching` | Alternating 2-segment arms & legs driven by `animTimer` scaled by `energy.cadence`; `~11°` forward lean; subtle torso bounce (`\|sin(animTimer)\| * 2.5px`); faint lunar dust puffs at trailing boot. |
| 3 | **Jumping / Rising** | `!isGrounded && vy < -0.5` | Lead knee tucked forward, trailing leg extended down, arms rising naturally, slight upward torso tilt (`-7°`). |
| 4 | **Falling** | `!isGrounded && vy >= -0.5` | Controlled low-gravity floating posture; knees gently bent, arms raised slightly for balance, buoyant `-10°` tilt. |
| 5 | **Landing** | `landingSquish > 0.08` (brief recoil on touchdown) | Deep bent knees, lowered compressed torso (`+2 to +5px` sink driven by `landingSquish`), outward arms, small soft-grey lunar dust puffs flanking boots. |
| 6 | **Crouching** | `isGrounded && isCrouching` | Smoothly interpolated via `crouchProgress` (`0 → 1`): body folds forward (`26°`), knees tucked tight to ground, backpack moves & rotates with torso, helmet counter-rotates (`-18°`) to keep visor looking forward. Fits `30×42` crouch hitbox visually. |
| 7 | **Taking Damage** | `damageTimer > 0` (brief hit/revive reaction) | Recoil lean (`-18°`), defensive raised arms, crisp `#fb7185` outline + soft dashed impact ring. **Zero** stretching/squashing of helmet or limb lengths. |
| 8 | **Thruster Activation** | `thrusterActive` (e.g. Dash ability or Moon boost) | Forward-tilted (`14°`) mid-air glide, legs swept slightly back, crisp soft-cyan/white directional thrust puffs emitted from both twin backpack nozzle outlets. |

**Smooth transitions:** Pose angles interpolate with exponential damping (`lerp(current, target, Math.min(1, dt * 14))`) anchored at the hip pivot so jumping, landing, crouching, and running blend fluidly without popping.

---

## 5. Proposed Modular Canvas 2D Architecture (For Stage 1B)

Zero external libraries — pure vanilla ES modules matching Shooting Sky's architecture:

```text
js/characters/
├── moonAstronaut/
│   ├── palette.js       # Moon-only colour tokens + light/dark contrast helpers + optional skin accent hook
│   ├── poses.js         # Pure declarative pose definitions (8 states: angles, torso offset, squash, dust/thruster flags)
│   ├── parts.js         # Independent Canvas draw functions (drawHelmet, drawBackpack, drawTorso, drawArm, drawLeg, drawBoot, drawThrusterPuffs, drawDustPuffs)
│   └── renderer.js      # MoonAstronautRenderer class: state selection, pose blending, pivot transforms, calls parts.js in back-to-front draw order
```

**Back-to-front draw order (side/3-4 facing right; mirrored cleanly via `ctx.scale(facingRight ? 1 : -1, 1)`):**
1. Ground shadow ellipse (when grounded)
2. Lunar dust puffs (Running / Landing)
3. Back arm + glove
4. Back leg + boot
5. Thruster nozzle puffs (when `thrusterActive`)
6. Life-support backpack + twin nozzles
7. Torso + belt + panel line + Shooting Sky chest crest
8. Collar ring
9. Oversized helmet + golden reflective visor + highlight arc
10. Front leg + boot
11. Front arm + glove
12. Optional shield bubble / Damage recoil ring

**Live integration point (Stage 1B ONLY — NOT done yet):**
- Inside `Player.draw()` (or via a lightweight optional renderer passed by `GameEngine`), dispatch to `MoonAstronautRenderer` **only when `worldId === 'moon'`**; all other 4 worlds (`earth`, `mars`, `cyber`, `abyss`) continue executing the existing stickman draw path untouched.

---

## 6. Compatibility Concerns to Handle in Stage 1B
1. **Light theme readability:** Moon Base uses light slate `--region-moon-start: #94a3b8` in light mode; suit white (`#f1f5f9`) needs crisp `#334155` outlines (included in palette) so the astronaut stays sharply readable against bright skies.
2. **Performance on mobile (`window.__ssLowPerf`):** Avoid `shadowBlur` on body parts; use flat gradients + clean strokes + minimal dust/thruster circles so frame time stays comparable to the stickman.
3. **Backpack / helmet visual overhang:** The backpack extends ~`8–10px` behind the `30px` collision box, which matches forgiving arcade design (visually exciting near-misses without unfair hits).
4. **Energy lean compatibility:** Clamp combined `energyManager.lean + pose.torsoAngle` so low energy + crouching never tilts the helmet below the ground plane.
5. **Existing `Player` state additions:** Add small optional read-only fields (`damageTimer`, `thrusterActive`) without changing any movement, jump, gravity, or collision math.

---

## 7. Files Created (Stage 1A)
- `documentation/moon-astronaut/moon-astronaut-turnaround.svg`
- `documentation/moon-astronaut/moon-astronaut-poses.svg`
- `documentation/moon-astronaut/DESIGN_SPEC.md`

No live game files, assets, worlds, backend files, or Firebase configs were modified.
