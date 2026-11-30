# Assumptions register

Values the rules don't specify. Each entry matches an `// ASSUMPTION(Ax):` comment in code.

| ID | Item | Value | Source / status | Used in |
|----|------|-------|-----------------|---------|
| A1 | Large pulsed IR ball (74 mm) mass | **100 g** | Owner decision (2026-11-30) | field-specs/balls |
| A2 | IR golf ball (42 mm) mass | **58 g** | Owner decision (2026-11-30, "~58 g") | field-specs/balls |
| A3 | Grayscale channel numbering | ch **0** = front, clockwise, 11.25° apart | Owner decision | sensors/grayscale |
| A4 | Grayscale output | `analogRead`, 10-bit. White ≥ **512** > green. Black < green | Owner decision. "Black below green" is an inference | sensors/grayscale |
| A5 | GM25-370 12 V 1:20 no-load speed | **980 rpm** → v_max = **2.57 m/s** at the wheel rim (Ø 5 cm) | Seller spec sheet ([docs/hardware/chr-gm25-370](hardware/chr-gm25-370/README.md)), confirmed by the owner | field-specs/robot |
| A6 | Kicker impulse | Minimal value that passes the active rule set's kicker-power test | **TBC by owner** | sim-core/kicker |
| A7 | Motor force cap | Torque capped at **0.8 N·m** (gearbox max load) → 32 N per wheel. Traction (μ·N ≈ 2.6 N per wheel) is normally the binding limit | Gearbox limit from the seller sheet. Stall torque is only estimated (1.0–1.5 N·m) | sim-core/drive |
| A8 | Motor response | Ideal linear: speed ∝ command, no voltage sag or torque–speed droop | Owner decision | sim-core/drive |
| A9 | Dribbler drum position | Contact point 45° above the ball centre with the ball fully in the capture zone. Derived per ball and rule set | Owner decision | field-specs/robot |
| A10 | Contact materials (friction / restitution) | carpet 0.9 / 0.1, wall 0.3 / 0.6, goal 0.3 / 0.5, ball 0.5 / 0.6 (Rapier averages pairs) | Guesses. Calibrate with bounce and roll tests on a real field | field-specs/physics-materials |
| A11 | Ball rolling resistance on carpet | c_rr = 0.03 (≈ 0.29 m/s² deceleration) | Guess. Calibrate with roll-out distance tests | field-specs/physics-materials |
| A12 | Wall thickness | 2 cm | Not specified. Only affects rendering and the collider's outside face | field-specs/fields |
| A13 | Goal panel thickness | 1 cm | Not specified | field-specs/fields |
| A14 | Goal roof | Closed top (roof panel) | "Box shaped" read as closed on top. Confirm with a real goal | field-specs/fields |
| A15 | "Thin black marker" line width (centre circle) | 3 mm | Not specified | field-specs/fields |
| A16 | Goal colour per end | Yellow at +X, blue at −X | Arbitrary convention. Teams choose ends at the coin toss | field-specs/fields |
| A17 | Goal mouth position | Goal inner space starts at the inner edge of the boundary line (the line lies inside the goal) | F2026 build guide "the white line should be inside the goal". R2018 §4.4 posts/cross-bar over the line | field-specs/geometry |
