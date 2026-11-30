# RCJ Soccer Simulator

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

Phase 1 (scaffold) is done:
- 2018 and 2026 fields generated from cited spec data.
- Rapier physics for the ball, walls, wedges and goals.
- Simulation in a Web Worker.
- 2D/3D views.
- Large and golf IR balls.

Robots come in phase 2.
