# Robot hardware profile and student API

Status: **agreed with the owner**, except items marked **TBC**. The API is derived from the
*Jason* library (`JM9_XRCU_Board/stm32/libraries/Jason`). The author is the project owner,
who approved reproducing the API under this project's licence.

Scope: the Jason API (minus EEPROM config, monitor and camera) plus the standard Arduino core.
`Ain.h`, `Monitor`/`display` and `Buttons` are **not** provided.

---

## 1. Hardware profile (fixed for every simulated robot)

Robot frame: origin at the robot centre on the floor. **+y = front** (kicker side),
**+x = right**. Angles in degrees, **0° = front, clockwise-positive** (Jason convention).

| Part | Spec |
|------|------|
| Chassis | Cylinder, **Ø 21 cm**, **17 cm** tall excluding the handle, **1050 g** total. Within the 2018 limits (Ø 22, h 22, 1100 g) and the 2026 limits (Ø 22, h 22, 1500 g) |
| Drive | **4 omni-wheels**, **Ø 5 cm**, one motor each, mounted at 45°, 135°, 225° and 315° (on the lines y = x and y = −x). Opposite motors form a pair that drives along one diagonal axis only |
| Motors | **Chihai GM25-370, 12 V, 1:20 gearbox**. **Ideal linear model:** wheel surface speed = `spd/255 · v_max`, with `v_max = rpm_noload · π · 0.05 / 60`. With `rpm_noload` = **980**, `v_max` = **2.57 m/s**. Torque is capped at 0.8 N·m (gearbox limit) and force by traction. Spec sheet: [docs/hardware/chr-gm25-370](hardware/chr-gm25-370/README.md) |
| Battery | **3S Li-Po**, 12.6 V max. Informational only: the linear motor model ignores voltage sag |
| Motor indices | `LF = 0`, `RF = 1`, `RB = 2`, `LB = 3` (Jason `mtr_idx_t`) |
| Motor sign | From Jason `rect_ctrl`: LF/RB drive along the (+x, +y) diagonal, and RF/LB along (+x, −y). Positive speed on all four motors rotates the robot **clockwise** |
| Kicker | Front-mounted solenoid with extend and retract. Modelled as a fixed impulse to the ball (default 0.375 N·s, **owner TBC**), 15 mm stroke, 0.5 s recharge (A21) |
| Dribbler | Front-mounted rotating drum. When the ball sits fully inside the capture zone, the drum touches the ball **45° above the ball's centre**. Capture-zone depth comes from the active rule set: 3.0 cm (2018) or 1.5 cm (2026). The drum's position therefore depends on the selected ball (74 or 42 mm) |
| Grayscale | **32** downward-facing sensors on a **Ø 16 cm** circle, 11.25° apart. **Channel 0 at the front, numbering clockwise** (ch k is at 11.25·k°) |
| IR ring | **12** horizontal photodiodes on a **Ø 12 cm** circle, 30° apart. **Channel 1 at the front, numbering clockwise** (from Jason's `get_ir_max_idx` diagram) |
| Ultrasonic | **4** sensors: front, right, back, left, each **7 cm** from the centre, pointing outward. Range 0–400 cm |
| IMU | **MPU-6050** at the robot centre. Gyro-integrated yaw (DMP), so it drifts and is relative to the last reset, not to magnetic north |

## 2. Student-facing API

Sketches `#include <Jason.h>`, which provides the global `Jason robot;` and the
Arduino core subset.

### 2.1 Motion
| Function | Semantics |
|----------|-----------|
| `void set_motor_spd(uint8_t mtr_idx, int16_t spd)` | Clamped to [−255, 255]. Sets the target wheel speed linearly |
| `void polar_ctrl(int16_t angle, int16_t spd, int16_t rotation)` | Jason maths: LF = sin(angle+45°)·spd + rot, RF = sin(angle−45°)·spd + rot, RB = −LF_lin + rot, LB = −RF_lin + rot |
| `void rect_ctrl(int16_t spd_x, int16_t spd_y, int16_t rotation)` | Jason maths: LF_lin = (x+y)·0.707, RF_lin = (x−y)·0.707 |
| `bool move_to(side1, dist1, side2, dist2, target_heading=0, rotation_kp=1.2, spd=100, threshold=1)` | Jason algorithm, using the ultrasonic sensors and heading |

### 2.2 IR ball (compound eye, 12 channels)
| Function | Range |
|----------|-------|
| `int16_t get_ir_max_val()` | [0, 255] |
| `int16_t get_ir_avg_val()` | [0, 255] |
| `int8_t get_ir_max_idx()` | [1, 12] |
| `int16_t get_ir_ball_angle()` | [0, 359]. **361** when no ball is seen (Jason behaviour) |

The simulator models each photodiode's received intensity from:
- distance (inverse-square)
- the selected ball's emission profile and modulation
- the diode's angular sensitivity
- occlusion by robots (ray casts)

It then derives the max, average, index and angle values the way the compound-eye module does.

### 2.3 Ultrasonic
| Function | Semantics |
|----------|-----------|
| `int16_t get_uts_dist(uint8_t side)` | cm, [0, 400]. **888** on error or no echo (Jason default) |
| `void enable_uts(uint8_t side)` / `void disable_uts(uint8_t side)` | — |
| `side_t` | `front = 0`, `left = 1`, `right = 2`, `back = 3`. ⚠️ Not in clockwise order |

The model covers beam cone width, first echo, min/max range, the measurement time charged to the
robot's virtual clock, and noise.

### 2.4 Heading (MPU-6050)
| Function | Semantics |
|----------|-----------|
| `int16_t get_heading()` | [0, 359], clockwise-positive, relative to the last reset |
| `void reset_heading()` | Current yaw becomes 0 |
| `int16_t get_rotation_spd(int16_t target_heading = 0)` | [−180, 180] = −(heading − target), wrapped |

**Where 0 is.** In development mode the MPU zeroes when the program starts (power-on): 0 is the
way the robot faced then. **In a match, before the kick-off of each half, every team robot's
MPU is zeroed facing the goal its team attacks** (owner requirement), whatever way the robot
actually faces. Sides swap at half-time, so 0 always means "towards the opponent". Restarting
the program on later whistles (after a goal) keeps that zero and its drift.
`reset_heading()` still makes the current yaw 0 on top of this.

### 2.5 Kicker and dribbler
| Function | Semantics |
|----------|-----------|
| `void set_kicker_state(bool state)` / `bool get_kicker_state()` | Extend or retract the solenoid. It only kicks if the ball is within reach of the plunger |
| `void set_dribbler_spd(int16_t spd)` | 0–255 (`analogWrite` semantics). Backspin on a ball touching the drum |

### 2.6 Grayscale: standard `analogRead`
| Function | Semantics |
|----------|-----------|
| `int analogRead(uint8_t ch)` | ch ∈ [0, 31] (`A0`…`A31` are aliases for 0…31). **10-bit**, 0–1023 |
| Threshold | **512** separates the white line (≥ 512) from the green carpet (< 512). Black markings (2018 penalty lines, centre circle, neutral spots) read below green |

The sensor value comes from the marking under the sensor's footprint. A sensor straddling an edge
reads a blend of the materials it covers. Seeded per-sensor offset and noise are added.

### 2.7 Lifecycle
- `robot.begin()` must be called in `setup()`. Until then, sensor reads return their Jason defaults (e.g. 888, 361) and motors stay off.
- `robot.end()` is a no-op.

### 2.8 Deliberately **not** provided
- `load_saved_info()` and `store_saved_info()`.
- Every `set_/get_*_port`, `*_addr`, `*_baud`, `*_pin` and `set_uts_mode` / `get_uts_mode`.
- `gs()` (empty in Jason).
- Monitor: `clear_mon`, `set_cursor`, `robot.print`/`write`, `display`.
- Buttons, and `Ain.h` (`analog_read_*`, calibration).
- Camera getters (`get_orange_ball_*`, `get_*_goal_*`).
- `JM9_packer` / `JM9_unpacker`, and inter-robot communication.

Sketches that use these fail to compile, with a clear diagnostic.

### 2.9 Arduino core subset
- Time: `millis`, `micros`, `delay`, `delayMicroseconds`.
- Maths: `map`, `constrain`, `min`, `max`, `abs`, `sq`, `random`, `randomSeed`, `DEG_TO_RAD`, `RAD_TO_DEG`, `PI`.
- Text and I/O: `String`, `Print`/`Printable`, `F()`, `Serial` (writes to the per-robot console in the UI).
- I/O: `analogRead`. `pinMode`/`digitalRead`/`digitalWrite`/`analogWrite` exist but only drive the kicker and dribbler internally.

All timing is virtual sim time (see CLAUDE.md, "Robot programs"). Sketch compute between API
calls is free. Each API call and each `loop()` pass costs virtual time (A23).

### 2.12 Sensor models (phase 4; `packages/sensors`)
Every sensor samples at its own rate and holds its value, so readings depend only on simulation
time. Noise and calibration spread are seeded per robot slot, so runs are deterministic.

| Sensor | Behaviour | Rate |
|---|---|---|
| IR ring | Calibrated to Jason sketch thresholds: held ball avg ≈ 78–88 / max ≈ 255; 1 m ahead max ≈ 84; across the field max ≈ 24, avg > 0. Bearing within ±2° (vector sum of the 12 channels). Robots in the way attenuate the signal to 5 % (A24) | 200 Hz |
| Ultrasonic | First echo within a ±10°/±6° beam, from 7 cm off-centre at 10 cm height. Sees walls, robots and goals (a 10 cm goal is inside the beam), not the floor. 888 when there is no echo or the sensor is disabled (A25) | 30 Hz |
| MPU-6050 | Yaw relative to power-on (program start; in a match: facing the opponent at each half's kick-off), clockwise-positive, ≈ 0.6°/min seeded drift, 0.1° noise (A26) | 100 Hz |
| Grayscale (`analogRead`) | 4 mm footprint on the marking map: green ≈ 300, white ≈ 820, black ≈ 120, ±20 offset and ±3 % gain per sensor, ±6 noise. The ball under a sensor reads grey 450 / orange 600 (A27) | every step |

## 3. Open items
1. **Kicker impulse/strength:** TBC by the owner. The default 0.375 N·s (A21) passes the 2026
   kicker-power test with both balls.
