# Smokeless - A RoboCup Junior Infrared Soccer Simulator

This project is **NOT** officially supported by the RCJ Soccer Committee.

[![CI](https://github.com/YH-Choi-001/smokeless/actions/workflows/ci.yml/badge.svg)](https://github.com/YH-Choi-001/smokeless/actions/workflows/ci.yml)
[![CD](https://img.shields.io/github/check-runs/YH-Choi-001/smokeless/main?nameFilter=Workers%20Builds%3A%20smokeless&label=CD)](https://github.com/YH-Choi-001/smokeless/commits/main)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Website](https://img.shields.io/website?url=https%3A%2F%2Fsmokeless.yhchoi.top&label=smokeless.yhchoi.top)](https://smokeless.yhchoi.top)
[![Last commit](https://img.shields.io/github/last-commit/YH-Choi-001/smokeless/main)](https://github.com/YH-Choi-001/smokeless/commits/main)

RCJ Soccer Simulator. Open source under the [MIT License](LICENSE).

**Try it at [smokeless.yhchoi.top](https://smokeless.yhchoi.top/)** (a recent desktop Chrome, Edge or Firefox).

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

- Sensor models: 12-channel IR ring, 4 ultrasonics, MPU-6050, and 32 grayscale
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

## Contributing

Contributions are welcome, whether you are a student, a coach, a referee or a developer.

**Issues.** [Open an issue](https://github.com/YH-Choi-001/smokeless/issues) to report a bug,
point out where the simulator differs from a real robot, field or rule, or suggest a feature.
For a bug, include the steps to reproduce it and, if you can, the exported workspace or match
record. For a rules or dimensions problem, cite the rule section.

**Pull requests.** Fork the repository, create a branch from `main`, and open a
[pull request](https://github.com/YH-Choi-001/smokeless/pulls) against `main`. Before you open it:

- Run `pnpm lint && pnpm typecheck && pnpm test` (and `pnpm test:e2e` for UI changes). CI runs
  the same checks on every pull request.
- Write commit messages in the [Conventional Commits](https://www.conventionalcommits.org/)
  style, e.g. `fix(referee): ...` or `feat(web): ...`.
- Add a headless test for any physics, sensor or referee change, run against both the 2018 and
  2026 rule sets where they differ.
- Cite the source for every rule value, dimension or threshold. Values the rules don't give go
  in [docs/assumptions.md](docs/assumptions.md).
- Propose changes to the student-facing robot API in an issue first.

[CLAUDE.md](CLAUDE.md) has the full architecture and conventions. By contributing, you agree
that your contribution is licensed under the project's [MIT License](LICENSE).

## License

Smokeless is open source under the [MIT License](LICENSE). Contributions are welcome (see [Contributing](#contributing)).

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

## Background

> When I participated in RCJ Soccer, my hardware teammates often worked until the last minute,
> leaving little time for software teammates to develop programs and try out different strategies.
> Due to poor soldering skills, the robots were literally smoke machines, and sometimes explosives.
> I dreamt of having a hardware-abstracted platform to test different strategies,
> especially inter-robot communication.
> 
> The RCJ Soccer Committee did roll out a Webots-based simulation platform for playing soccer
> during the pandemic, but the field size, robot kinematics, sensor values, and the rules are
> quite different from the real ones.
> My team also hit an _"it works on my machine"_ problem in Webots: on our computers the Webots yaw
> increased clockwise, but on the International Committee's it increased anticlockwise.
> We felt Webots was not a very good platform for the RCJ Soccer community.
> 
> My team was from [CSWCSS](https://cswcss.edu.hk), a secondary school in Hong Kong.
> Our school purchased commercial robots from a [local STEM company](https://peanutkingsolution.com)
> for junior students to participate in the Standard Platform of the [Hong Kong regional selection](https://linktr.ee/hkuecerl).
> From my perspective, these commercial robots had <abbr title="a.k.a. design flaws"><em>bad design decisions</em></abbr>,
> and one flaw even produced severe white smoke during a match in the regional selection.
> The other flaws, such as compass magnetic interference and ball-finder sunlight interference,
> also discourage juniors from developing an interest in robotics.
> 
> For these three reasons, I decided to build a simple yet consistent simulator for RCJ Infrared Soccer,
> and [here it is](https://smokeless.yhchoi.top).
> That's also how I came up with the project name _Smokeless_.
> 
> This project would not have been possible without the power of LLMs and agentic coding.
> 
> — [_Y. H. Choi_](https://yhchoi.top)
