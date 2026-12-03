# CLAUDE.md — RCJ Soccer Lightweight / Infrared Simulator

A **browser-only** 3D simulator for **RoboCup Junior Soccer Lightweight** (renamed
"Soccer Infrared" in 2026). Students write Arduino C++ against the **Jason** robot API for
each of up to 4 robots. The browser compiles the code, runs it against a realistic physics
model, and (optionally) referees a full match.

Related docs:
- [docs/tech-stack.md](docs/tech-stack.md): libraries, rationale, risks
- [docs/robot-api.md](docs/robot-api.md): robot hardware profile and the student-facing API
- [docs/rules/README.md](docs/rules/README.md): rule sources and extracted 2018 / 2026 values
- [docs/assumptions.md](docs/assumptions.md): values not given by the rules, and who decided them

---

## 1. Product requirements

| # | Requirement | Notes / acceptance |
|---|-------------|--------------------|
| R1 | **Realistic physics**, including collisions | Robot–robot, robot–ball, robot–wall, ball–wall/wedge/goal (and the 2018 cross-bar). Omni-wheel drive, carpet friction, ball rolling resistance, restitution, kicker impulse, dribbler backspin. Parameters are data, not code (§4). |
| R2 | **Students program each robot in Arduino C++** | `setup()` / `loop()` sketches using the **Jason API** (`#include <Jason.h>`, global `robot`) plus the standard Arduino core. Grayscale sensors are read with standard **`analogRead()`** (10-bit). Not provided: Jason's EEPROM port/config getters and setters, the monitor/display, buttons, and the `Ain.h` functions. Spec: [docs/robot-api.md](docs/robot-api.md). |
| R3 | **4 independent robot slots** | Each slot has its own sketch, and the student **deploys** it onto the field or keeps it on the bench. In competition mode, deployed robots are assigned to teams, which gives **1v0, 2v0, 2v1 or 2v2** (max 2 per team). |
| R4 | **Ball choice**: large **grey** 74 mm pulsed IR ball, or small **orange** 42 mm IR golf ball | Independent of the field edition. Changes size, mass, look and IR emission/modulation. |
| R5 | **One field, two modes** | **Development mode**: no referee, no timers. Free placement and drag/drop, pause/step/reset, sensor debug overlays. **Competition mode**: kick-off procedure, refereeing (see R6) and optional countdown timers for halves and out-of-bounds/damaged-robot penalties, with configurable durations. Switching mode resets match state. Robots and sketches stay as they are. |
| R6 | **Referee toggle** (competition mode) | **Auto**: the automated referee runs every rule, and the human can only pause and resume. **Human**: the human is the *only* referee. Automatic rule enforcement is off, and the UI offers every referee action (call goal / out of bounds / damaged / pushing / multiple defence / lack of progress / pushed out, move the ball to a neutral spot, pick up and place robots, kick-off, neutral kick-off, start/stop timers). There is no mixed mode. |
| R7 | **2D and 3D views** | 2D is an orthographic top-down view. 3D has a free orbit/pan/zoom camera. Switching views doesn't affect the simulation. |
| R8 | **Field edition**: **2018** (122 × 183 cm play area, **black** penalty lines, wall landmarks, goal cross-bar) or **2026** (158 × 219 cm play area, **white** rounded penalty areas) | Geometry and markings follow that edition. See [docs/rules/README.md](docs/rules/README.md). |
| R9 | **Referee rule set**: **2018** or **2026**, chosen by the user | Both rule sets are implemented in full. The rule set defaults to the field edition, but the user may pick either one on either field. |
| R10 | **Everything runs in the browser** | No backend for now. Compilation, simulation and storage (IndexedDB/OPFS) are all client-side. It must work as a static site. See §2.1 for the future server direction. |

### Robot hardware (fixed profile; details in docs/robot-api.md)
- **Chassis:** Ø **21 cm**, **17 cm** tall (excluding the handle), **1050 g**.
- **Drive:** 4 omni-wheels (Ø **5 cm**) at 45°/135°/225°/315°. Each opposite pair drives one diagonal axis.
  - Motors LF=0, RF=1, RB=2, LB=3.
  - **Chihai GM25-370, 12 V, 1:20**, powered by a **3S Li-Po** (12.6 V max).
  - **Motor model is ideal and linear:** wheel speed is directly proportional to the commanded value (−255…255).
- **Kicker** and **dribbler**, both at the front. The dribbler drum touches the ball **45° above the ball's
  centre** when the ball is fully inside the capture zone.
- **Sensors:**
  - **32 grayscale** sensors facing the floor on a Ø 16 cm circle. **Channel 0 at the front, clockwise.**
    Read with `analogRead(ch)`, 10-bit (0–1023). The white-line / green-carpet threshold is **512**.
  - **12 IR photodiodes** facing the horizon on a Ø 12 cm circle. Channel 1 at the front, clockwise
    (Jason convention).
  - **4 ultrasonic** sensors (front/right/back/left), 7 cm from the centre.
  - **MPU-6050** gyro at the centre.

### Source of truth for rules and dimensions
- Every dimension, mass, colour, duration or threshold in `packages/field-specs` and
  `packages/referee` must cite its source (file and section) in a comment. **Do not enter
  values from memory.** Values that come from the owner or from assumptions are
  marked `// ASSUMPTION(Ax):` and listed in [docs/assumptions.md](docs/assumptions.md).
- The 2018 source is the **Dec 2017 draft** of the 2018 rules (the owner approved it).
- Implement each 2018 vs 2026 difference per rule set (out-of-bounds definition, goalie,
  multiple defence, neutral-spot choice, 10-goal rule, ball leaving the field, …). Never
  merge the two.

### Still open
- Kicker impulse/strength (TBC by the owner; default 0.375 N·s, see A21).

### Hardware datasheets
- `docs/hardware/`: component specs supplied by the owner (originals plus English
  transcription). Drive motor: [docs/hardware/chr-gm25-370](docs/hardware/chr-gm25-370/README.md).

---

## 2. Architecture (target)

```
┌──────────────────────────── Main thread (React UI) ─────────────────────────┐
│ Monaco editor ×4 · Robot slots (deploy/bench) · Mode & match setup          │
│ Referee panel (auto: pause only | human: all actions) · Serial consoles     │
│ Renderer (three.js / R3F): 2D ⇄ 3D                                          │
│        ▲ snapshots (transferable Float32Array, ~60 Hz, interpolated)        │
└────────┼────────────────────────────────────────────────────────────────────┘
         │ postMessage
┌────────┴───────────────────────────────────────────┐
│ Sim worker (authoritative): Rapier · sensors ·     │
│ referee (2018 | 2026 rule set; auto | human)       │
└────────┬───────────────────────────────────────────┘
         │ SharedArrayBuffer + Atomics (lockstep per robot)
┌────────┴───────────────────────────────────────────┐
│ Robot workers (1 per deployed robot): sketch.wasm  │
│ + prebuilt runtime (Arduino core subset, Jason)    │
└────────────────────────────────────────────────────┘
         ▲ .wasm
┌────────┴───────────────────────────────────────────┐
│ Compiler worker: clang + wasm-ld compiled to WASM  │
│ (in-browser; toolchain cached in Cache/OPFS)       │
└────────────────────────────────────────────────────┘
```

Key principles:
1. **Browser-only.** The production build is static files and nothing else. Never add a
   runtime dependency on a server we operate. Self-host every asset; cross-origin isolation
   requires it anyway.
2. **Headless, renderer-agnostic core.** `sim-core`, `sensors`, `referee` and
   `field-specs` never import three.js, React or DOM APIs. They run in Node (tests,
   batch runs) and in Web Workers.
3. **One spec per field edition.** `field-specs` generates the physics colliders, the 2D
   marking map the grayscale sensors sample, and the rendered meshes. No hand-modelled
   field assets.
4. **Virtual time, lockstep.**
   - Robot code never sees wall-clock time: `millis()`/`micros()` return sim time.
   - A robot's clock advances through `delay()` and a per-call **cost model** (each API
     call charges configurable CPU/bus time).
   - A robot that gets ahead of the sim blocks on `Atomics.wait`.
   - The sim never waits on a robot. A runaway sketch only starves itself and gets flagged as unresponsive.
5. **Determinism.** Fixed physics timestep, Rapier deterministic build, seeded PRNG
   streams for all noise, and no `Math.random()`/`Date.now()` in sim code. The same config,
   seed and sketch binaries give an identical match, which makes replays possible.
6. **Referee is pure and pluggable.**
   - Signature: `(snapshot, refState, events) → (refState', commands[])`.
   - The rule set (2018 | 2026) is a parameter.
   - In **auto** mode, the rule set's detectors generate the events.
   - In **human** mode, detectors are disabled and the UI is the only source of events.
   - The same command executor applies both.
7. **Serializable everything.** Workspaces, robot sketches, match configs, and match
   records (config + seed + sketch hashes + referee event log + final score) are plain JSON
   validated by zod schemas in `packages/protocol`.

### 2.1 Future direction: optional server for gameplay records
A server may later store and share gameplay records (match history, leaderboards).
Prepare for it now, but don't build it:
- Put persistence behind a `Storage` interface. Today's only implementation is local
  (IndexedDB via Dexie).
- Match records are versioned (`schemaVersion`) and self-contained, so they can be uploaded later
  unchanged.
- No accounts, auth or network code in the core packages. A future `RemoteStorage` adapter
  lives in `apps/web` only.

### Repository layout (pnpm workspaces)
```
apps/web/                 React + Vite UI, renderer, editor, worker bootstrapping, storage, replays
packages/protocol/        Shared types + zod schemas: configs, snapshots, SAB layouts, match records
packages/field-specs/     2018 / 2026 field specs, ball specs, robot profile (typed data + citations)
packages/sim-core/        World build, fixed-step loop, omni-drive, kicker, dribbler, snapshots
packages/sensors/         IR ring, ultrasonic, MPU-6050, grayscale models (noise, latency, rate)
packages/referee/         Match reducer (halves, clock, score, kick-offs), kick-off placement, 2018/2026 referee
packages/robot-runtime/   WASM host (WASI shim + robot imports), SAB lockstep channel, cost model, direct (test) channel
packages/compiler/        .ino preprocessing, compile/link with @yowasp/clang (Node or browser), diagnostics
firmware/                 @rcj/firmware: C++ runtime sources, compiled by @rcj/compiler on first use
  include/                Arduino.h (subset), Jason.h, robot_host.h (the robot ↔ simulator ABI),
                          utility classes (Vector2d.h, WhiteLineScanner.h, BufferedWhiteLineScanner.h)
  src/                    Arduino core, Jason driver, main() (setup + loop); utility classes,
                          linked only when a sketch uses them (like an Arduino library)
  examples/               Starter sketches (striker: R1 striker.ino, R3 striker2026.ino;
                          goalie: R2 goalie.ino, R4 goalie2026.ino)
docs/                     tech-stack.md, robot-api.md, assumptions.md, rules/
```

---

## 3. Tech stack (summary)

| Concern | Choice |
|---------|--------|
| Language / build | TypeScript (strict), Vite, pnpm workspaces |
| UI | React, Zustand, Radix UI / shadcn/ui, Tailwind CSS |
| Rendering | three.js + @react-three/fiber + @react-three/drei |
| Physics | Rapier 3D (`@dimforge/rapier3d-deterministic-compat`), CCD for the ball |
| Referee | Pure TypeScript reducers in `@rcj/referee` (XState not needed so far) |
| In-browser C++ compiler | `@yowasp/clang` (Clang + LLD as WASM, bundled `wasm32-wasip1` sysroot with libc++) |
| Robot program runtime | Own minimal WASI shim + `robot.*` imports; one Web Worker per running program |
| `.ino` preprocessing | Own scanner: auto-prototypes + `#line` mapping |
| Editor | Monaco (`@monaco-editor/react`) |
| Persistence | Dexie (IndexedDB), OPFS/Cache Storage for the toolchain |
| Config / validation | zod |
| Seeded RNG | pure-rand |
| Static hosting w/o headers | coi-serviceworker (COOP/COEP shim) |
| Testing | Vitest, Playwright, native GoogleTest for `firmware/` |
| Lint / format | ESLint + Prettier, clang-format |

Rationale, alternatives and risks: [docs/tech-stack.md](docs/tech-stack.md).

---

## 4. Conventions

### Units and coordinates
- **SI internally**: metres, kilograms, seconds, radians. Convert to student units (cm,
  degrees, −255…255, 0–1023) **only** in `firmware/` or at the robot-runtime boundary.
- World frame: right-handed, **Y-up** (three.js and Rapier). The field lies in the XZ
  plane, origin at the centre spot. Define goal orientation in `field-specs` only.
- Student-facing angles follow Jason: degrees, **0 = robot front, clockwise-positive**,
  [0, 359]. Sim-internal yaw is radians, CCW-positive about +Y. Convert in one place
  (`packages/protocol/angles.ts`).

### Code
- TypeScript `strict`. No `any` in `packages/*`. Prefer pure functions and plain data.
- Hot loops (physics step, sensors, snapshot packing) must not allocate per tick.
- `firmware/`: C++17, `-fno-exceptions -fno-rtti`, compiled by `@rcj/compiler` with the same
  flags as student code.
  - `Arduino.h` must stay light (no libc++ headers) so sketch compiles stay fast.
  - Keep `robot_host.h` in sync with `@rcj/protocol` `robot-abi.ts`. A test enforces it.
- **Licensing:**
  - The project is open source under the **MIT License** (`LICENSE`). Everything we write is MIT;
    dependencies must be MIT-compatible (see §6). Third-party documents in `docs/rules/` and
    `docs/hardware/` keep their owners' terms (listed in the README).
  - Don't copy Arduino core sources (LGPL) into `firmware/`. Re-implement the API surface.
  - The Jason author (the project owner) has approved using the Jason API under this
    project's licence, so the Jason API and its motion maths may be reproduced.

### Physics fidelity
- Every physics parameter (friction, restitution, rolling resistance, motor speed/force
  limits, masses, kicker impulse, dribbler torque) lives in data, never as magic numbers in `sim-core`.
- **Motors are ideal and linear** (owner decision):
  - Commanded value `spd` ∈ [−255, 255] gives a target wheel surface speed
    `v = spd/255 · v_max`, where `v_max = rpm_noload · π · 0.05 m / 60` = 980 rpm → **2.57 m/s**.
  - Each wheel is a velocity servo that applies force at its contact point along the drive
    direction to reach `v`.
  - The force is capped by the motor torque limit (0.8 N·m gearbox max → 32 N at the rim) and by
    traction (μ·N). Traction is normally the binding limit.
  - The roller axis has low friction.
  - The caps keep pushing and collisions physical. No torque–speed droop or battery sag is modelled.
- **Rolling resistance:** Rapier has none, so `sim-core` applies carpet loss explicitly as a
  deceleration a = c₀·g + k·v. Both terms are per ball (A11), calibrated to the owner's
  bump observation.
- **Wedge:** model it (incline at the exterior wall, none inside goals in 2026), so balls roll back.
- **Robot body:** the chassis is a dynamic body with tilt locked. It rests on a frictionless
  skid layer, so only the wheel model propels it.
- **Front notch:** built so a held ball enters the convex hull by exactly the rule set's
  capture depth (2018: 3.0 cm, 2026: 1.5 cm) and rests against the back plate.
- **Kicker:** fixed **impulse** (not fixed speed), fired on the rising edge of the command once
  recharged, if the ball is in front of the plunger.
  - Launch speed = impulse / ball mass. The robot takes the recoil.
  - The impulse is TBC by the owner. The default (A21) passes the 2026 kicker-power test with both balls.
- **Dribbler:**
  - The drum's contact point is **45° above the ball centre** when the ball sits fully in the
    capture zone, so the drum height depends on the selected ball. It is derived in `field-specs`.
  - The drum is compliantly mounted: a Rapier **sensor**, so bumped balls rebound off the back plate.
    When powered, `sim-core` applies moving-surface friction itself: backspin, capped by μ × preload.
    An unpowered drum free-wheels (A22).
  - **Keep μ < 1:** at a 45° contact, μ ≥ 1 lets the drum pull the ball in without limit.
- **Integration:** ball CCD on, physics at ≥ 500 Hz by default (configurable), render interpolated.

### Robot programs
- **Compile gate** (owner requirement, enforced in `apps/web/src/programs/programStore.ts`).
  - The simulation runs only while every robot on the field runs code compiled from its current
    source. Otherwise **Run/Step are disabled** and a running sim is paused (code edited,
    uncompiled robot deployed).
  - The Sim row's **Compile** button compiles every robot on the field that needs it.
  - In development mode a compiled program is loaded straight away and waits on the paused
    sim; in a match it starts on the whistle.
  - To keyboard-drive a robot, stop its program in the code panel.
- **Virtual time.** Every host call charges virtual time to the robot's clock
  (`packages/robot-runtime/src/costs.ts`, A23). Each `loop()` pass costs 10 µs. `millis()` is
  time since the program started.
- **Lockstep.** A running program owns its robot's actuators; keyboard commands for that slot
  are ignored. The sim worker waits for programs (see docs/tech-stack.md §2.3), never
  indefinitely.
- **Testing.** Headless end-to-end tests compile real sketches and run them single-threaded with
  `DirectChannel` against `SimWorld` (`packages/robot-runtime/src/e2e.test.ts`). Prefer these
  over browser tests for behaviour.

### Sensors
- **Where they live.** Models are in `packages/sensors` (pure; they see the world through
  `SensorWorld`). Each deployed robot has a `SensorSuite` that `SimWorld` steps after every
  physics step.
- **Sampling.** Each sensor samples at its own rate with sample-and-hold. Programs read the
  latest frame, so readings never depend on how often a sketch polls. Noise and calibration
  spread are seeded per slot.
- **Physics.** IR occlusion and ultrasonic echoes use Rapier ray casts that exclude the observing
  robot and sensor colliders.
- **Calibration.** The IR model is tuned to the owner's Jason sketch thresholds (held ball
  avg > 70). Keep `packages/sensors/src/ir.test.ts` targets in sync if you retune it.
- **Grayscale:**
  - Samples the 2D marking map from `field-specs`, never rendered pixels.
  - Returns 10-bit `analogRead` values: white line **≥ 512**, green carpet **< 512**. Black
    markings (2018 penalty lines, centre circle, neutral spots) read below green.
- **IR:** both balls currently use the same emission model. The modulation difference (stepped
  vs plain bursts) is recorded in `BallSpec` for a future refinement.

### Referee and match
- **Match flow** (`packages/referee/src/match.ts`) is a pure reducer:
  `(state, event, ruleSet) → (state, commands)`.
  - It runs in the sim worker on simulation time, so the clock and half ends are deterministic.
  - Commands: `placeForKickoff`, `haltRobots`, `releaseRobots`, and `zeroGyros` at every
    kick-off (each half, after a goal, neutral): every team robot's heading 0 = facing the goal
    its team attacks (owner requirement). In a match, program restarts do not re-zero the MPU.
  - Team robots are held idle outside play. On the whistle the main thread restarts each team
    robot's last compiled program from `setup()`; every stoppage stops them.
- **Referee** (`packages/referee/src/referee.ts`, geometry in `geometry.ts`) is pure too:
  `stepReferee(view, state, match)` (auto) and `applyHumanCall(view, state, match, call)` (human)
  return `RefereeCommand`s (`removeRobot`, `placeRobot`, `placeBall`) plus `MatchEvent`s (goal,
  neutral kick-off) for the match reducer.
  - Both paths go through one **executor** (penalise, return, move the ball, pushing, lack of
    progress, multiple defence), so a human call and an automatic call have the same effect.
  - Each rule branches on the rule set where 2018 and 2026 differ, and cites its section in the
    log text and comments. Tests run per rule set (`referee.test.ts`), plus a 2v2 soak test
    against `SimWorld` (`soak.test.ts`) that guards against call spam and checks determinism.
  - In **auto** mode the sim worker also blows the whistle 2 s after each kick-off placement;
    the human can only pause. In **human** mode detectors are off and the referee panel is the only source.
- Judgement calls (pushing, "substantially affects play", damaged robot, lack-of-progress
  count, pushed out) use the heuristics in `params.ts` (A29).
- Every decision is a timestamped log entry shown in the UI, including goals the human referee
  calls (`refereeOnHumanGoal`). At full time the match record (config, referee mode, sketch
  SHA-256s, log, score; `MatchRecordSchema` v1) is saved with the match's replay and can be
  downloaded (`apps/web/src/storage/matchRecords.ts`).

### Referee sounds (match mode)
- `apps/web/src/audio/`: whistles synthesized with Web Audio (`sounds.ts`), calls spoken with the
  Web Speech API, preferring on-device voices. No audio files, no service.
- `cues.ts` (pure, unit-tested) maps match changes to whistles (play on, goal, half-time, full
  time) and referee decisions to spoken calls (penalty and ball calls; goals are whistled only).
  Out of bounds is "Number 2 out", pushed out is "Pushed out", and multiple defence is "Double
  defense". Lack of progress is counted down ("Lack of progress in 3", "2", "1", then the call)
  from `lackOfProgressDueAt`, which the automatic referee reports in its snapshot; the count runs
  in sim time and stops if the stalemate breaks.
- Main thread only: sounds never touch the simulation. Silent in development mode and replays.
  On/off and volume are remembered in localStorage. Dev/E2E builds log cues to
  `window.__rcjSounds`.

### Files, storage and replays
- **Schemas** for every file live in `packages/protocol`: `records.ts` (`MatchRecordSchema`,
  `WorkspaceSchema`) and `replay.ts` (`ReplayFileSchema`, frame layout, recorder, sampler).
  Imports are validated with zod and refused with a readable reason.
- **Storage** goes through the `Storage` interface (`apps/web/src/storage/storage.ts`, §2.1). The
  only implementation is IndexedDB (`localStorage.ts`): sketches, match records, replays.
- **Replays** are recorded frames, not re-simulation. The main thread records every snapshot's
  head (ball, robots) plus the match state at up to 30 Hz of sim time, keeping the last 30
  minutes (`apps/web/src/replay/recorder.ts`).
  - While a replay is open the renderer reads `frames()` (`apps/web/src/sim/frames.ts`) instead
    of the live snapshots; the simulation is paused, and field interactions are off.
  - Sensor data is not recorded (no sensor overlay in replays).
  - The frame layout follows snapshot layout v3; bump the replay `schemaVersion` if the snapshot
    head changes.

---

## 5. Commands

```bash
pnpm install
pnpm dev                 # Vite dev server with COOP/COEP headers (SharedArrayBuffer)
pnpm build               # typecheck + static site → apps/web/dist
pnpm preview             # serve the production build (same headers)
pnpm test                # Vitest: headless unit + physics scenario tests (packages/*)
pnpm test:e2e            # Playwright vs the dev server (uses local Google Chrome; PW_BUNDLED_CHROMIUM=1 for Playwright's Chromium)
pnpm test:e2e:preview    # same tests against the production build (vite preview)
pnpm lint && pnpm typecheck
```

E2E screenshots land in `test-results/screenshots/` (git-ignored). Look at them after visual changes.

**Deploy** (Cloudflare Workers static assets, `wrangler.jsonc`; live at
https://smokeless.yhchoi.top):
- **CI:** GitHub Actions (`.github/workflows/ci.yml`) checks pull requests into `main` (and runs
  on demand from the Actions tab): lint, typecheck and unit tests, plus the E2E tests against the
  dev server and the production build (Playwright's Chromium, 1 worker, one retry). Failed E2E
  runs upload `test-results/` as an artifact. Plain branch pushes are not checked. Pull requests
  that only touch non-source files (`docs/`, `CLAUDE.md`, `README.md`, `LICENSE`) skip CI.
- **CD:** Cloudflare Workers Builds deploys every push to `main`. It only builds and deploys
  (owner decision): build command `pnpm build` (production and previews), deploy command
  `pnpm exec wrangler deploy`. Node comes from `.node-version`. It does not wait for CI, so
  merge to `main` only once the pull request's checks are green.
- **Previews:** other branches deploy with `wrangler preview` (needs the `previews` block in
  `wrangler.jsonc`) to `https://<branch>-smokeless.yhchoi.workers.dev`, e.g.
  `feat/sound-effects` → `feat-sound-effects-smokeless.yhchoi.workers.dev`. Production is
  untouched. Changes to preview settings only apply after a production deploy.
- Manual deploy, if ever needed:
  ```bash
  pnpm exec wrangler login                                  # once
  CLOUDFLARE_ACCOUNT_ID=<account id> pnpm deploy:cf          # build + upload
  ```
- The account ID stays out of the repo; pass it in the environment.
- Cloudflare refuses files over 25 MiB. The build splits bigger assets (the compiler's LLVM
  wasm and sysroot) into parts (`apps/web/splitAssets.ts`); `src/compile/splitFetch.ts` joins
  them in the compiler worker. Headers come from `apps/web/public/_headers`.
- **Caching:** every file keeps Cloudflare's default (`max-age=0, must-revalidate` + ETag).
  Don't add a long-lived `Cache-Control` to `/assets/*`: `_headers` rules can't tell a 404 from
  a 200, so a 404 for a hashed file during a deploy would be cached for as long as the real
  file. Static asset requests are free and unlimited, so this costs only one 304 per file per load.
  `not_found_handling` is `none` (no SPA fallback), so a missing file is a 404, not HTML.
- **Security headers** (`apps/web/public/_headers`): CSP, HSTS, X-Frame-Options and the rest.
  `vite.config.ts` reads the same file, so `pnpm preview` serves them too (without HSTS and
  `upgrade-insecure-requests`, which would break plain-HTTP localhost) and `pnpm test:e2e:preview`
  runs under the CSP. The dev server leaves the CSP out (React Refresh needs inline scripts).
  - The CSP allows only `'self'`. Anything new that fetches `data:`/`blob:` URLs, loads from
    another origin or uses `eval` must update the policy. Vite never inlines `.wasm` as `data:` URLs.

`SharedArrayBuffer` requires cross-origin isolation:
- Serve `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`.
- On hosts that can't set headers (e.g. GitHub Pages), use `coi-serviceworker`.

---

## 6. Working agreements for Claude

- **Browser-only.** Don't introduce server-side components, server-only dependencies or
  network calls at run time. If a feature seems to need a server, raise it with the owner first.
- Before adding a dependency, check §3. Prefer well-maintained MIT/Apache/BSD libraries.
  Flag GPL/LGPL.
- **Robot API:** follow docs/robot-api.md. Don't invent API functions. Propose additions
  to the owner first.
- **Rule values:** cite the source, or mark `// ASSUMPTION(Ax):` and add the value to docs/assumptions.md.
- **Testing:** every physics, sensor or referee change needs a headless scenario test, run
  against **both** rule sets where the rule differs (e.g. "2026: robot touching a wall → out
  of bounds within 1 tick"; "2018: robot fully beyond the white line → out of bounds").
- **Architecture:** keep `sim-core`/`sensors`/`referee` free of rendering and UI imports. Enforce it
  with ESLint `no-restricted-imports`.

### Git
- Remote: `origin` → https://github.com/YH-Choi-001/smokeless.git. The default branch is **`main`**.
- **Never work directly on `main`.** Before contributing code, create or switch to a feature branch
  and merge through a pull request. The only exceptions: the owner explicitly says to work on `main`,
  or the work is testing CI/CD on `main` itself.
- **Semantic commit messages** ([Conventional Commits](https://www.conventionalcommits.org/)):
  `<type>(<scope>): <imperative summary>`.
  - **Types:** `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `build`, `ci`, `chore`, `style`.
  - **Scopes:** the package or area, e.g. `protocol`, `field-specs`, `sim-core`, `sensors`, `referee`,
    `robot-runtime`, `compiler`, `firmware`, `web`, `docs`, `deps`.
  - **Breaking changes:** `!` after the type/scope plus a `BREAKING CHANGE:` footer.
- Keep commits focused: one logical change each, with tests passing at every commit.
