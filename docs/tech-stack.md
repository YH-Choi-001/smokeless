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
| Referee state machines | XState v5 | MIT | Explicit, testable, visualisable game and penalty states |
| **C++ compiler (in browser)** | **`@yowasp/clang`** (LLVM Clang + LLD compiled to WASM) | ISC (+ LLVM Apache-2.0 w/ exception) | Full modern C++ in the browser with no server. Targets WebAssembly directly |
| Firmware sysroot / runtime build | **wasi-sdk** (CI / dev machine only) | Apache-2.0 w/ LLVM exception | Builds wasi-libc + libc++ and the prebuilt runtime lib (Arduino core subset, Jason) shipped as static assets |
| WASI host in browser | `@bjorn3/browser_wasi_shim` | MIT / Apache-2.0 | Minimal WASI (stdout, clock stubs) for `wasm32-wasi` modules |
| `.ino` preprocessing | `web-tree-sitter` + `tree-sitter-cpp` | MIT | Parses sketches to generate Arduino-style auto prototypes and keep line mapping exact |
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

**Compile pipeline** (compiler worker):
1. **Preprocess the `.ino`** with tree-sitter-cpp:
   - prepend `#include <Arduino.h>`
   - generate prototypes for top-level functions, as the Arduino IDE does
   - emit `#line` directives so diagnostics map back to the student's lines
2. **Compile** with `clang++ --target=wasm32-wasi -std=gnu++17 -Os -fno-exceptions -fno-rtti`.
   Use the shipped **sysroot** (wasi-libc + libc++ headers/libs) and the **firmware headers**
   (`Arduino.h`, `Jason.h`).
3. **Link** with `wasm-ld` against the prebuilt `libjasonsim.a` (built in CI with
   wasi-sdk). Robot I/O functions become WASM **imports** from module `robot`.
4. **Cache** the `.wasm` in IndexedDB keyed by `sha256(source + runtime version + flags)`.
   Map clang diagnostics into Monaco markers.

**First-load strategy**:
- Lazy-load the toolchain when the editor first compiles, with a progress UI.
- Store it in Cache Storage or OPFS with a versioned key.
- Serve compressed (brotli) from the same origin.
- Optionally pre-warm in a background worker after first paint.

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
- **No waiting on robots.** The sim never blocks on a robot. A sketch that doesn't yield in N ms of
  wall time is flagged "unresponsive", and its outputs hold their last value.
- **Serial.** `Serial` output goes to a ring buffer and then the per-robot console UI.
- **Asyncify** is not used: it bloats code and slows loops, and Atomics give the same semantics.

### 2.4 Referee: **XState v5**
- **Match machine**: `setup → kickoff → playing ⇄ stoppage(goal | lackOfProgress | pushing | multipleDefense | neutralRestart | paused) → halftime → … → finished`.
- **Per-robot machine**: `active → outOfBounds(timer) | damaged(timer) → awaitingReentry → active`.
- **Rule sets**: 2018 and 2026 are both implemented in full, and the user picks one (default = field edition). Rule detectors are pure functions over snapshots.
- **Mode toggle**:
  - **Auto**: detectors feed events, and the UI only offers pause/resume.
  - **Human**: detectors are off, and the UI referee panel is the only event source.
  - Both paths emit the same commands to the executor.
- **Dev tooling**: `@statelyai/inspect` for visualising the machines during development.

### 2.5 Sensor models (`packages/sensors`)
| Sensor | Model |
|--------|-------|
| IR ring (12) | Per-diode intensity from inverse-square distance, the ball's emission and modulation profile (stepped 74 mm vs plain-burst 42 mm golf ball), angular sensitivity and occlusion ray casts. The compound-eye maths then derives max, avg, idx and angle (361 = no ball) |
| Ultrasonic (4) | Rapier cone/shape cast, first echo, beam width, 0–400 cm, 888 on no echo, ping-time cost, noise |
| MPU-6050 | Integrated chassis yaw plus bias drift and noise, update rate. Reset semantics. Clockwise-positive degrees |
| Grayscale (32) | Sample the marking map under each sensor footprint, apply a per-sensor response curve with calibration variance and noise, output a 10-bit `analogRead` value (white ≥ 512 > green; black < green) |

## 3. Risks and mitigations
| Risk | Mitigation |
|------|-----------|
| Toolchain download size and first-compile latency | Lazy load, persistent cache, progress UI, brotli. Prebuild the runtime lib so the browser only compiles the student's file |
| YoWASP clang lacks the libc++ / wasi sysroot we need | Ship our own sysroot built with wasi-sdk. Fallback: Wasmer clang |
| Collision realism (pushing, bumpers, dribbler) | Every tunable lives in data. Build calibration scenes and compare against real measurements. Jolt fallback behind the physics interface |
| Cross-origin isolation on static hosting | Prefer hosts with custom headers (Cloudflare Pages / Netlify `_headers`), else coi-serviceworker. Self-host all assets |
| Up to 4 robot workers + physics on low-end school laptops | Adaptive physics rate. Benched robots run no worker. Headless fast-forward without rendering |
| Incomplete 2018 source (draft rules) | Values cite the draft. Replace them when the final 2018 rules are found. Tracked in `docs/rules/README.md` |

## 4. Phased delivery (suggested)
1. **Skeleton**: monorepo; Vite + R3F; 2026 and 2018 fields from spec; Rapier world with ball, walls, wedges and goals; 2D/3D toggle.
2. **Robot body**: omni-drive model, keyboard test driver, kicker, dribbler, collisions, calibration scenes.
3. **Toolchain**: firmware runtime + sysroot (wasi-sdk), in-browser clang compile and link, robot workers, virtual time, Serial console.
4. **Sensors**: IR ring, ultrasonic, MPU, 32 grayscale, with debug overlays.
5. **Slots and modes**: 4 robot slots, deploy to the field or bench, development/competition mode switch, team assignment (1v0…2v2), ball choice.
6. **Referee**: 2018 and 2026 rule sets (user-selectable), auto/human toggle, timers, penalties, match records.
7. **Polish**: replays, camera presets, sim speed control, workspace import/export (ready for a future records server).
