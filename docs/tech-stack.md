# Tech stack: rationale, alternatives, risks

Constraints:
1. **The whole product runs in the browser.** It ships as a static site with no backend. A
   server for gameplay records may come later (CLAUDE.md §2.1).
2. **Reuse mature open-source components.** Write custom code only for the domain: RCJ rules,
   sensor models, omni-drive, the Jason API runtime.

## 1. Summary

| Layer | Choice | License | Why |
|-------|--------|---------|-----|
| Language | TypeScript (strict) | Apache-2.0 | Shared types across UI, workers, Node tests |
| Build / dev server | Vite | MIT | Fast HMR. Workers and WASM are first-class. Easy COOP/COEP headers |
| Monorepo | pnpm workspaces | MIT | Enforces the headless-core / UI boundary |
| UI | React 19, Zustand | MIT | Ecosystem (R3F, Monaco, Radix) |
| Components / styling | Radix UI (via shadcn/ui), Tailwind CSS | MIT | Accessible controls without a heavy kit |
| Rendering | three.js + @react-three/fiber + @react-three/drei | MIT | Largest WebGL ecosystem. `OrbitControls`, `OrthographicCamera`, `Text`, `Line` |
| Physics | **Rapier 3D**, `@dimforge/rapier3d-deterministic-compat` | Apache-2.0 | Rust→WASM, fast, CCD, cross-platform determinism, runs in Workers and Node |
| Referee / match flow | Pure TypeScript reducers (`@rcj/referee`) | — | `(state, event) → (state, commands)`: deterministic, trivially testable, runs in the sim worker. ~~XState~~ not needed so far (phase 5); reconsider if per-robot penalty states grow complex |
| **C++ compiler (in browser)** | **`@yowasp/clang`** (LLVM Clang + LLD compiled to WASM) | ISC (+ LLVM Apache-2.0 w/ exception) | Full modern C++ in the browser with no server. Targets WebAssembly directly |
| Firmware sysroot / runtime build | Bundled with `@yowasp/clang` (wasi-libc, libc++, crt for `wasm32-wasip1`) | — | No separate SDK needed. The firmware runtime is compiled by the same toolchain on first use and cached per session. ~~wasi-sdk~~ dropped in phase 3 | wasi-libc + libc++ and the prebuilt runtime lib (Arduino core subset, Jason) shipped as static assets |
| WASI host in browser | Own minimal shim (`packages/robot-runtime/src/wasi.ts`) | — | Only what robot programs import: stdout → Serial, virtual-time clock, deterministic random, everything else ENOSYS. Smaller than `@bjorn3/browser_wasi_shim` | `wasm32-wasi` modules |
| `.ino` preprocessing | Own brace-depth-aware scanner (`packages/compiler/src/preprocess.ts`) | — | Generates Arduino-style auto-prototypes. Heuristic like the Arduino IDE's ctags step, without shipping a WASM grammar. ~~tree-sitter~~ dropped in phase 3 | prototypes and keep line mapping exact |
| Code editor | Monaco (`@monaco-editor/react`) | MIT | VS Code editing experience. Clang diagnostics become markers |
| Persistence | Dexie (IndexedDB). Cache Storage / OPFS for the toolchain | Apache-2.0 | Workspaces, sketches, match records. Toolchain cached after the first load |
| Config / validation | zod | MIT | Runtime validation + TS types + versioned JSON |
| Seeded RNG | pure-rand | MIT | Deterministic, splittable streams (one per sensor) |
| Cross-origin isolation on static hosts | coi-serviceworker | MIT | Enables `SharedArrayBuffer` where response headers can't be set |
| Tests | Vitest, Playwright, GoogleTest (native, `firmware/`) | MIT / Apache-2.0 / BSD-3 | — |
| Lint / format | ESLint + Prettier, clang-format | MIT / Apache-2.0 | — |

## 2. Key decisions

### 2.1 Physics: **Rapier**
| Option | Verdict |
|--------|---------|
| **Rapier** ✅ | Deterministic build, CCD, small fast WASM, clean JS API, same engine in Node and the browser. No rolling resistance or omni-wheel model, but we write both ourselves anyway |
| Jolt (`jolt-physics`) | Very robust contacts, but bigger bundle, rawer bindings and a weaker web determinism story. **Fallback** behind our `PhysicsWorld` interface |
| Havok (`@babylonjs/havok`) | Excellent solver, but tied to Babylon |
| cannon-es | Too weak (no CCD, poorer contacts) |
| MuJoCo WASM | Great robotics contacts, but the browser integration is immature and heavy |

Custom on top of Rapier:
- **Omni-drive**: 4 wheels at 45°/135°/225°/315°.
  - **Ideal linear motors** (owner decision): command `spd` (±255) → target wheel rim speed `spd/255 · v_max` (GM25-370 1:20, Ø 5 cm wheel).
  - Each wheel is a velocity servo: force at the wheel contact point along the drive direction, capped by a motor force limit and by traction (μ·N). The caps keep pushing physical.
  - Lateral roller friction along the wheel axis is low.
- **Ball**: rolling resistance and spin damping on carpet. Collisions with the wedge, walls, goal back walls and the 2018 goal cross-bar.
- **Kicker**:
  - A plunger is a kinematic body with stroke and speed profile, or an impulse applied when the ball is within the plunger's reach.
  - Recharge time between kicks.
  - Calibrated so the robot passes the edition's kicker-power test, which can be run as an automated scenario.
- **Dribbler**: backspin torque on a ball touching the drum, plus contact friction. The referee flags a ball that penetrates the convex hull deeper than the edition's capture-zone limit.
- **Contact materials**: per-pair friction and restitution via collision groups and contact hooks.

### 2.2 Rendering: **three.js + React Three Fiber**
- **2D view**: the same scene with an `OrthographicCamera` straight down, plus overlays (heading arrows, sensor rays/footprints, IR intensity ring, ball trail).
- **3D view**: drei `OrbitControls` with presets (broadcast, behind-goal, follow-robot).
- **One field**, switchable between development and competition mode. The mode changes the overlays and panels, not the renderer.
- **Field meshes** are procedural, built from `field-specs`: carpet with a marking texture generated from the same 2D map the grayscale sensors use, plus walls, wedges, goals and 2018 landmarks.

### 2.3 Running student C++ **in the browser**
| Option | Verdict |
|--------|---------|
| **clang + lld compiled to WASM (`@yowasp/clang`)** ✅ | Real C++17/20, real diagnostics, no server. Cost: a large one-time download (the npm package is ~104 MB unpacked), cached afterwards |
| Emscripten in the browser | Not feasible (needs Python/Node toolchain) |
| Server-side compile | Rejected: violates the browser-only constraint |
| Wasmer-packaged clang (`@wasmer/sdk`) | Viable alternative if YoWASP has gaps. Adds a runtime dependency on the Wasmer registry |
| C/C++ interpreters (JSCPP, PicoC), tcc/chibicc | Incomplete C++ (classes, overloads, `String`, templates). Rejected |
| AVR emulation (avr8js) | Wrong MCU (the board is STM32), and every peripheral would need emulation. Rejected |

**Compile pipeline** (compiler worker, `packages/compiler`), as built in phase 3:
1. **Preprocess the `.ino`** with a small scanner:
   - prepend `#include <Arduino.h>`
   - generate prototypes for top-level free functions, as the Arduino IDE does
   - emit `#line` directives so diagnostics point at the student's own lines
2. **Runtime.** On first use, compile the firmware runtime (`firmware/src/*.cpp`) to object files
   and keep them for the session. About 1 s once the toolchain is loaded.
3. **Compile and link** the sketch with
   `clang++ --target=wasm32-wasip1 -std=gnu++17 -Os -fno-exceptions -fno-rtti` against those objects.
   - `-Wl,--stack-first -Wl,-z,stack-size=65536` makes a stack overflow trap instead of
     silently corrupting globals.
   - Robot I/O functions are WASM **imports** from module `robot`
     (`firmware/include/robot_host.h`).
4. **Diagnostics.** Parse clang/wasm-ld output into structured diagnostics, shown as Monaco markers.
   Typical warm compile: ≈ 0.2 s.

**First-load strategy**:
- The toolchain (~100 MB: `llvm.core.wasm` + sysroot tar) downloads when the code panel first
  opens, with a progress bar.
- Vite emits it as hashed static assets, so it is HTTP-cached afterwards.
- Later options: Cache Storage/OPFS, brotli.

**Execution model** (robot workers):
- One worker per deployed robot.
- `_start` runs `setup(); for(;;) loop();` from the runtime's `main`.
- **I/O.** Robot imports read sensor values from, and write actuator commands to, a per-robot
  `SharedArrayBuffer` block (layout in `packages/protocol`).
- **Virtual time.**
  - Each import charges cost to the robot's virtual clock: compound-eye I²C read, ultrasonic ping,
    `analogRead`, MPU read.
  - `delay()` advances the clock explicitly.
  - When the robot's clock is ahead of sim time, the worker blocks on `Atomics.wait` until the sim
    worker `Atomics.notify`s after stepping.
- **Lockstep** (`packages/robot-runtime/src/sab.ts`).
  - The sim steps only once every attached program is parked ahead of sim time. So a program's
    commands always land on the same step: runs are deterministic.
  - A program that doesn't park within 200 ms of wall time (3 s at start-up) is flagged
    "unresponsive" and no longer waited for, so the simulation keeps running. Its outputs hold
    their last value.
  - Example cause: `while (1) {}` with no host calls.
- **Serial.** `Serial` output goes to a ring buffer and then the per-robot console UI.
- **Asyncify** is not used: it bloats code and slows loops, and Atomics give the same semantics.

### 2.4 Referee: **pure reducers**
- **Match flow** (built in phase 5): `setup → kickoff → playing ⇄ kickoff (after a goal) → halftime → kickoff (2nd half) → … → finished`. It covers the clock (countdown or count-up), score, side swap, second-half kick-off and the 2018 10-goal end; 2026 trims the final score instead.
- **Referee** (built in phase 6, `referee.ts`): penalties (`outOfBounds` / `damaged` with a countdown, removed from the field, returned to a free neutral spot by the rule set's choice), goals, pushed out, pushing, multiple defence, lack of progress, the 2018 goalie, goal-entry and out-of-reach rules, and unresponsive programs as damaged robots.
- **Rule sets**: 2018 and 2026 are both implemented, and the user picks one (default = field edition). Rule detectors are pure functions over a `RefereeView` built from the snapshot.
- **Mode toggle**:
  - **Auto**: detectors feed events, and the UI only offers pause/resume.
  - **Human**: detectors are off, and the UI referee panel is the only event source.
  - Both paths emit the same commands to the executor.

### 2.5 Sensor models (`packages/sensors`)
| Sensor | Model |
|--------|-------|
| IR ring (12) | Per diode: inverse-square intensity × cos² lobe measured to the ball's nearest edge (an extended source up close) × occlusion (Rapier ray cast). Log response, `V1 + G·ln(I)`, clamped 0–255: the pulsed ball's stepped intensities make pulse width ∝ log intensity. Max/avg/idx, and the bearing as the vector sum of channels (361 = no ball). 200 Hz sample-and-hold |
| Ultrasonic (4) | 5 rays across the beam (centre, ±10° yaw, ±6° pitch). First echo among hits that are not floor-like and within 50° incidence. 2–400 cm, 888 if none or disabled, 30 Hz |
| MPU-6050 | Chassis yaw relative to power-on + seeded constant bias drift + noise, 100 Hz. `reset_heading` is handled in the firmware |
| Grayscale (32) | 5-point footprint on the marking map (the ball, if under it) → reflectance → per-sensor offset/gain + noise → 10-bit `analogRead` (white ≥ 512 > green > black) |

Sensors are stateful per robot (`SensorSuite`) and stepped inside `SimWorld`, so what a program
reads depends only on sim time, never on how often it polls (deterministic). Debug values travel
in the snapshot's sensor block for the overlay.

## 3. Risks and mitigations
| Risk | Mitigation |
|------|-----------|
| Toolchain download size and first-compile latency | Lazy load on opening the code panel, progress UI, HTTP caching. The runtime is compiled once per session. Later: Cache Storage/OPFS, brotli |
| YoWASP clang gaps | Resolved: its bundled `wasm32-wasip1` sysroot includes libc++. Fallback: Wasmer clang |
| Collision realism (pushing, bumpers, dribbler) | Every tunable lives in data. Build calibration scenes and compare against real measurements. Jolt fallback behind the physics interface |
| Cross-origin isolation on static hosting | Prefer hosts with custom headers (Cloudflare Pages / Netlify `_headers`), else coi-serviceworker. Self-host all assets |
| Up to 4 robot workers + physics on low-end school laptops | Adaptive physics rate. Benched robots run no worker. Headless fast-forward without rendering |
| Incomplete 2018 source (draft rules) | Values cite the draft. Replace them when the final 2018 rules are found. Tracked in `docs/rules/README.md` |

## 4. Phased delivery (suggested)
1. **Skeleton** ✅: monorepo; Vite + R3F; 2026 and 2018 fields from spec; Rapier world with ball, walls, wedges and goals; 2D/3D toggle.
2. **Robot body** ✅: omni-drive model, keyboard test driver, kicker, dribbler, collisions, calibration scenes.
3. **Toolchain** ✅: firmware runtime (Arduino core subset + Jason), in-browser clang compile and link, robot workers, lockstep virtual time, Serial console, Monaco editor, sketches saved in IndexedDB.
4. **Sensors** ✅: IR ring, ultrasonic, MPU, 32 grayscale, with debug overlays.
5. **Slots and modes** ✅: 4 robot slots, development/competition mode switch, rule-set choice, team assignment (1v0…2v2), match setup (halves, break, timers, coin toss), kick-off placement, whistle-started programs, scoreboard.
6. **Referee** ✅: 2018 and 2026 rule sets (user-selectable), auto/human toggle, timers, penalties, match records.
7. **Polish** ✅: replays (flight recorder, scrubbing, markers, files, saved with each match), camera presets, sim speed up to 8× with a "can't keep up" notice, workspace import/export, match history, all storage behind the `Storage` interface (ready for a future records server).
