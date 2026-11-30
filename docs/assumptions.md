# Assumptions register

Values the rules don't specify. Each entry matches an `// ASSUMPTION(Ax):` comment in code.

| ID | Item | Value | Source / status | Used in |
|----|------|-------|-----------------|---------|
| A1 | Large pulsed IR ball (74 mm) mass | **100 g** | Owner decision (2026-11-30) | field-specs/balls |
| A2 | IR golf ball (42 mm) mass | **58 g** | Owner decision (2026-11-30, "~58 g") | field-specs/balls |
| A3 | Grayscale channel numbering | ch **0** = front, clockwise, 11.25° apart | Owner decision | sensors/grayscale |
| A4 | Grayscale output | `analogRead`, 10-bit. White ≥ **512** > green. Black < green | Owner decision. "Black below green" is an inference | sensors/grayscale |
| A5 | GM25-370 12 V 1:20 no-load speed | **980 rpm** → v_max = **2.57 m/s** at the wheel rim (Ø 5 cm) | Seller spec sheet ([docs/hardware/chr-gm25-370](hardware/chr-gm25-370/README.md)), confirmed by the owner | field-specs/robot |
| A6 | Kicker impulse | See A21 (0.375 N·s default) | **TBC by owner** | field-specs/robot |
| A7 | Motor force cap | Torque capped at **0.8 N·m** (gearbox max load) → 32 N per wheel. Traction (μ·N ≈ 2.6 N per wheel) is normally the binding limit | Gearbox limit from the seller sheet. Stall torque is only estimated (1.0–1.5 N·m) | sim-core/drive |
| A8 | Motor response | Ideal linear: speed ∝ command, no voltage sag or torque–speed droop | Owner decision | sim-core/drive |
| A9 | Dribbler drum position | Contact point 45° above the ball centre with the ball fully in the capture zone. Derived per ball and rule set | Owner decision | field-specs/robot |
| A10 | Contact materials (friction / restitution) | carpet 0.9 / 0.1, wall 0.3 / 0.6, goal 0.3 / 0.5, robot bumper 0.4 / 0.2. Field surfaces combine restitution with **min**, so their own value caps every bounce. Ball↔robot restitution is per ball (`BallSpec.robotRestitution`, 0.4 for both) | Friction values are guesses. Bounce values are tied to the owner's bump observation (see A11) | field-specs/physics-materials, balls |
| A11 | Ball rolling loss on carpet | Deceleration **a = c₀·g + k·v**. Large ball: c₀ = **0.06**, k = **3.7 /s**. Golf ball: c₀ = **0.10**, k = **0.6 /s** | Calibrated 2026-11-30 against the owner's observation: a full-speed robot (2.57 m/s) hits a resting ball with its hull and brakes, leaving it at most ≈ 20 cm (large) / ≈ 120 cm (golf) ahead of the hull (sim-core test). The speed term k models the carpet pile absorbing more energy from fast balls. c₀ < 0.14 keeps the wedge returning a resting ball. **Side effect:** a kicked large ball travels only ≈ 0.7 m at the default kick | field-specs/balls |
| A12 | Wall thickness | 2 cm | Not specified. Only affects rendering and the collider's outside face | field-specs/fields |
| A13 | Goal panel thickness | 1 cm | Not specified | field-specs/fields |
| A14 | Goal roof | **Open top** (2018 keeps its 2 cm cross-bar) | Revised in phase 2. The 2026 App. A kicker test puts a 17 cm robot inside a goal touching its back wall, impossible under a 10 cm roof. R2018 §4.4's cross-bar exists "to prevent robots from entering", which would be redundant with a roof | field-specs/fields |
| A15 | "Thin black marker" line width (centre circle) | 3 mm | Not specified | field-specs/fields |
| A16 | Goal colour per end | Yellow at +X, blue at −X | Arbitrary convention. Teams choose ends at the coin toss | field-specs/fields |
| A17 | Goal mouth position | Goal inner space starts at the inner edge of the boundary line (the line lies inside the goal) | F2026 build guide "the white line should be inside the goal". R2018 §4.4 posts/cross-bar over the line | field-specs/geometry |
| A18 | Robot front notch | Notch width = ball Ø + 2 × 4 mm. Back plate (and kicker face) at exactly the rule set's capture depth behind the hull edge | Robot built to the rule limit. Owner to confirm the real notch width | field-specs/robot |
| A19 | Robot collision/mass layout | 4 mm frictionless skid layer under the body, CoM 5 cm high, uniform-cylinder inertia, tilt locked | Not specified | field-specs/robot, sim-core/robot |
| A20 | Drive model | Wheel contact radius 7.5 cm, traction μ = 1.0, free-roller-axis μ = 0.05, servo time constant 20 ms | Not specified. Gives ≈ 6.9 m/s² max forward acceleration | field-specs/robot |
| A21 | Kicker | Impulse **0.375 N·s** (→ 3.75 m/s large ball, 6.5 m/s golf ball), stroke 15 mm, recharge 0.5 s | The golf ball reaches the far goal and passes the 2026 kicker-power test. With A11's heavy large-ball loss, the large ball stops after ≈ 0.7 m (it would need ≈ 10 m/s to cross the 2026 field). Owner TBC | field-specs/robot |
| A22 | Dribbler drum | Ø 16 mm, max surface speed 3 m/s, μ = 0.5, 2 N compression preload, grips within 2 mm of the ball. **Compliant mount**: the drum is a physics sensor, so bumped balls rebound off the back plate. **Unpowered drum free-wheels** (no grip) | μ < 1 required for stability at a 45° contact. Calibrate against a real dribbler | field-specs/robot, sim-core/world |
| A23 | Robot program timing | Host-call costs: `millis`/`micros` 1 µs. Compound-eye and ultrasonic reads 300 µs (I²C). MPU heading 400 µs. `analogRead` 10 µs. Motor command 5 µs. Serial 10 µs/byte. Each `loop()` pass 10 µs. Computation between host calls takes no virtual time. Stack 64 KiB | Approximates an STM32 on the XRCU board. Refine with timings measured on real hardware | robot-runtime/costs, firmware/main |
| A24 | IR ring model | Diodes 3.5 cm high. cos² lobe measured to the ball's nearest edge. Value = 80 + 30·ln(lobe/d²), clamped 0–255. Occluded ×0.05. Noise 1.5. 200 Hz. Same emission for both balls | Calibrated to the owner's sketch thresholds (held avg > 70 = captured, ball found field-wide). Retune against a real compound eye | sensors/params, ir |
| A25 | Ultrasonic model | Transducers 10 cm high. 5-ray beam (±10° yaw, ±6° pitch). Echo needs incidence < 50° and a non-floor surface. 30 Hz, 0.5 cm noise, 2–400 cm. No cross-talk between sensors | Typical RCWL/HC-SR04 behaviour | sensors/params, ultrasonic |
| A26 | MPU-6050 model | Yaw relative to power-on (program start). Bias drift ~ N(0, 0.01 °/s) per robot. 0.1° noise. 100 Hz | Typical DMP drift after calibration | sensors/params, suite |
| A27 | Grayscale model | Green 300, white 820, black 120. Ball grey 450 / orange 600. Per-sensor offset σ 20, gain σ 3 %, noise σ 6. 4 mm footprint | Owner's threshold 512 separates white from green. The orange ball reading near 600 can look like a line, as with real red-LED sensors | sensors/params, grayscale |
