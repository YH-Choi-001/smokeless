# Smokeless

[![CI](https://github.com/YH-Choi-001/smokeless/actions/workflows/ci.yml/badge.svg)](https://github.com/YH-Choi-001/smokeless/actions/workflows/ci.yml)
[![CD](https://img.shields.io/github/check-runs/YH-Choi-001/smokeless/main?nameFilter=Workers%20Builds%3A%20smokeless&label=CD)](https://github.com/YH-Choi-001/smokeless/commits/main)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

RCJ Soccer Simulator. Open source under the [MIT License](LICENSE).

**Try it: <https://smokeless.yhchoi.top>** (a recent desktop Chrome, Edge or Firefox).

A browser-only 3D simulator for RoboCup Junior Soccer Lightweight / Infrared. Students
program robots in Arduino C++ against the Jason robot API.

- Project brief, architecture and conventions: [CLAUDE.md](CLAUDE.md)
- Stack: [docs/tech-stack.md](docs/tech-stack.md) · Robot API: [docs/robot-api.md](docs/robot-api.md)
- Rules digest: [docs/rules/README.md](docs/rules/README.md) · Assumptions: [docs/assumptions.md](docs/assumptions.md)

## Getting started

```bash
pnpm install
pnpm dev        # http://localhost:5173
pnpm test       # unit + headless physics tests
pnpm test:e2e   # browser smoke test (needs Google Chrome)
```

## Status

Phases 1–7 are done:
- 2018 and 2026 fields generated from cited spec data.
- Rapier physics for the ball, walls, wedges and goals.
- Simulation in a Web Worker, with 2D/3D views.
- Large and golf IR balls.
- Up to 4 robots: Ø 21 cm chassis with a capture-zone-compliant notch, 4-omni-wheel drive,
  kicker and dribbler.
- Keyboard test driver: W/A/S/D/Q/E, Space to kick, F for the dribbler.

- Arduino C++ sketches with the Jason API, compiled **in the browser** by Clang running as
  WebAssembly. Each sketch runs in its own worker, in deterministic lockstep with the physics.
  Monaco editor, Serial monitor, sketches saved locally.

- Sensor models: 12-channel IR ring, 4 ultrasonics, MPU-6050 with drift, and 32 grayscale
  sensors, all deterministic, with a debug overlay.

- Development and competition modes, rule-set choice, teams (1v0…2v2), match setup, kick-offs,
  half-time side swap, a scoreboard and countdown timers. Programs start on the referee's whistle.
- The simulation runs only when every robot on the field has compiled code: **Compile** (Sim row)
  compiles them all, and Run stays disabled until it succeeds.

- A referee for the 2018 or 2026 rules: **Auto** (calls everything, whistles kick-offs; you can
  only pause) or **Human** (you make every call from the referee panel; double-click the field to
  place the ball, Shift+double-click to place the selected robot). Penalties with countdowns, a
  decision log, and a downloadable match record saved locally at full time.

- Replays: **Last 10 s** or **Whole session** (the last 30 minutes are always recorded), with a
  scrubber, play speed, and jumps to goals and referee decisions. Finished matches are saved with
  their replay under **History**; replays download and open as files.
- Camera presets in 3D (side, top, behind either goal, follow the ball or the selected robot).
  Simulation speed up to 8×, with a notice when the computer cannot keep up.
- Referee sounds in match mode: whistles (play on, goal, half-time, full time) and spoken calls
  ("Robot 2, out of bounds", "Lack of progress"…) using the browser's own voices; on/off and
  volume in the match panel.
- **Export / Import** a workspace (the four sketches and the whole setup) as one JSON file.

## License

Smokeless is open source under the [MIT License](LICENSE). Contributions are welcome.

- The Jason robot API in `firmware/` is reproduced with its author's permission under the same
  licence.
- The Arduino API surface is re-implemented; no Arduino core (LGPL) source is included.
- Runtime dependencies are under MIT, Apache-2.0, BSD-3-Clause, ISC and MPL-2.0/Apache-2.0
  licences (`pnpm licenses list --prod`).

### Third-party material

These files are kept for reference and are **not** covered by the MIT License. They remain the
property of their owners:

- `docs/rules/`: RoboCupJunior Soccer rules and specifications (2018 draft, 2026), © the
  RoboCupJunior Soccer committee.
- `docs/hardware/chr-gm25-370/*.jpg|webp`: the motor seller's specification sheet and drawing.
