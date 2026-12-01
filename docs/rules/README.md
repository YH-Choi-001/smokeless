# Rule sources and extracted values

Every value in `packages/field-specs` and `packages/referee` must cite one of the sources
below by file and section (e.g. `// 2026 rules §2.8.1`, `// 2026 field spec §Penalty areas`).
This page lists the values already extracted. Treat it as an index, not as a source of truth:
if this page and a source disagree, the source wins.

## Files

| File | What it is | Provenance |
|------|------------|------------|
| `2018/rcj-soccer-rules-2018-draft-2017-12-16.pdf` | 2018 Soccer **rules**, *draft as of 16 Dec 2017*. **The project's 2018 source** (owner approved, 2026-11-30) | Mirror at ucsp.edu.pe (the official junior.robocup.org copy is no longer online) |
| `2026/rcj-soccer-rules-2026.pdf` | 2026 Soccer rules, final as of 3 Jun 2026 | Supplied by project owner |
| `2026/field_specification.adoc` | 2026 field specification (referenced by rules §3.7) | `robocup-junior/soccer-rules` @ `1ab3ed371a` (2026-06-03) |
| `2026/ball_specification.adoc` | Ball specification (74 mm pulsed ball, passive golf ball) | `robocup-junior/soccer-rules` @ `bc29b4460d` |
| (external) | New 42 mm IR golf ball: hardware and modulation | https://github.com/robocup-junior/ir-golf-ball |

## Field geometry

| Item | 2018 (draft) | 2026 |
|------|--------------|------|
| Playing field (inside the outer edge of the white line) | 122 × 183 cm (§4.2) | 158 × 219 cm (field spec §Dimensions) |
| Boundary white line | 20 mm, part of the playing field (§4.2, §4.5) | 20 mm ±10 %, part of the playing field |
| Outer area beyond the white line | 30 cm (§4.2) | 12 cm |
| Total incl. outer area | 182 × 243 cm (§4.2) | 182 × 243 cm |
| Wedge at the exterior wall | 10 cm base, 2 cm rise (§4.2) | 10 cm base, 2 ±1 cm rise. **No wedge inside the goal** |
| Walls | 22 cm high, matte black (§4.3) | 22 cm high, matte black |
| Wall landmarks | 12 h × 21 w cm, green/red behind the blue goal corners, cyan/magenta behind the yellow goal corners, a combination at the centre of each long wall (§4.3, exact layout in the field diagrams) | none |
| Goals (inner space) | 60 w × 10 h × 7.4 d cm, box. **2 cm cross-bar** on top, exactly over the white line. Interior yellow/blue, exterior black (§4.4) | 60 w × 10 h × 7.4 d cm, box. Posts over the white line. Interior yellow/blue (blue should be a brighter shade). No cross-bar mentioned |
| Penalty area | 30 cm deep × 90 cm wide, **black** 20 mm line, line is part of the area (§4.8) | 25 cm deep × 80 cm wide, **rounded front corners r = 15 cm** (inner line r = 13 cm), **white** 20 mm line, line is part of the area |
| Centre circle | Ø 60 cm, thin black line (§4.7) | Ø 60 cm, thin black line |
| Neutral spots | 5: centre, plus 4 that are 45 cm from the short edge and aligned with the goal posts, i.e. x = ±30 cm (§4.6) | 5: centre, plus 4 that are 45 cm from the short edge and aligned with the sides of the penalty areas, i.e. x = ±40 cm. Ø 1 cm |
| Carpet | dark green (§4.5) | green, ideally darker shade |

## Robot limits (Lightweight / Infrared)

| | 2018 (draft §8.2.1) | 2026 (§6.2.A.1) |
|-|------|------|
| Diameter | 22.0 cm | 22.0 cm |
| Height | 22.0 cm (the handle and top marker may exceed it) | 22.0 cm |
| Weight | 1100 g | 1500 g |
| Ball-capturing zone (depth into the convex hull) | 3.0 cm | 1.5 cm |
| IR-emitting parts | Must not emit IR (§3.2) | ToF, LiDAR and IR LEDs not allowed (§6.2.B.1) |

## Balls

| | Large pulsed IR ball ("grey") | IR golf ball ("orange") |
|-|------|------|
| Diameter | 74 mm (ball spec §Diameter) | 42 mm (2026 rules §3.8.1) |
| Mass | Not in the spec. **100 g**, owner decision (`ASSUMPTION(A1)`) | Not in the rules. **58 g**, owner decision (`ASSUMPTION(A2)`) |
| Carrier | 40 kHz, 920–960 nm | 40 kHz |
| Modulation | 1.2 kHz stepped: 8 pulses at full, 4 at ¼, 4 at 1/16, 4 at 1/64, then ~346 µs off (ball spec §Modulation) | 8 × 40 kHz pulses, then off, period 1.2 kHz (ir-golf-ball README) |

The simulator lets you choose either ball on either field edition.

## Rule sets
The referee implements **both** rule sets in full (`packages/referee/src/rules-2018/` and
`rules-2026/`). The user chooses one; it defaults to the field edition. The table below lists
every behaviour that must differ between them.

## Gameplay rules: differences the referee must model

| Topic | 2018 (draft) | 2026 |
|-------|--------------|------|
| Match length | 2 × 10 min, 5 min break, clock never stops (§1.1) | 2 × 10 min, 5 min break (§2.1.1) |
| 10-goal difference | **Game ends** immediately (§1.1) | Final score **trimmed** to a 10-goal difference (§2.1.3) |
| Kick-off | Own half, halted. Defending team ≥ 30 cm from the ball (§1.3) | Same (§2.3). **Neutral kick-off**: all robots ≥ 30 cm (§2.3.A) |
| Goal | Ball strikes or touches the back wall of the goal (§1.6) | Same (§2.4.1) |
| Robot out of bounds | **Entire body beyond the white line** (§1.10) | **Touches a wall, or completely inside a penalty area** (§2.6.1, §2.8.1) |
| Out-of-bounds penalty | 1 min from removal. Return early at kick-off. Goals by the penalised team while the robot is still on the field don't count. Returned to the nearest unoccupied neutral spot, not aiming at the ball (§1.10) | 1 min. Return early at kick-off. Same goal-annulment rule. Returned to the unoccupied neutral spot **furthest from the ball, facing its own goal** (§2.8) |
| Pushed out | Referee may waive the penalty (§1.10) | Referee calls "pushed out" and waives it (§2.8.4) |
| Ball leaves the field | Bounces back, or "out of reach" after a count (usually 5): ball to the nearest unoccupied neutral spot (§1.10). Out of reach only **behind a goal** (owner, 2026-12-01): elsewhere in the outer area a well-designed robot reaches it with up to 3/4 of its body over the line, so a ball stuck there is lack of progress | The robot that moved it beyond the walls or above them is **deemed damaged** (§2.5.4) |
| Goalie | First robot to move completely inside its own penalty area, until any part of it leaves (§1.7, read literally: owner, 2026-11-30). A teammate already completely inside takes over only after leaving and re-entering (owner, 2026-11-30) | No goalie concept (robots may not be fully inside) |
| Pushing | Attacker and goalie touch, and one of them touches the ball: ball to the **nearest** unoccupied neutral spot. A goal from it doesn't count (§1.8) | Attacker and defender touch with at least one partly inside the penalty area, and one of them touches the ball: ball to the **furthest** unoccupied neutral spot. A goal from it doesn't count (§2.6.3–4) |
| Multiple defence | > 1 defender partly in its own penalty area and **substantially affecting** play: the robot farther from the ball goes to the nearest neutral spot. Repeated: to the other side. 3 times: damaged (§1.12) | 2 robots of one team at least partly in **their own** penalty area (only the defending team; attackers in the opponent's area are never called, owner clarification 2026-11-30): the robot further from the ball goes to the **furthest** unoccupied neutral spot immediately. Repeated: may be damaged. Pushing is resolved first (§2.6.2, §2.6.5) |
| Lack of progress | After a count (usually **5**): ball to the nearest unoccupied neutral spot (§1.9) | After a count (usually **3**): same (§2.7) |
| Lack of progress: when (owner, 2026-11-30, both rule sets) | A stalemate for a couple of seconds: the ball stays still (unreachable, or held without progress), or two or more robots (or a robot against a wall) press on it with nearly opposite forces so it barely moves | Same |
| Pushing: "touch each other" (owner, 2026-11-30, both rule sets) | Includes touching through the ball: attacker and defender both touching it. The rule stops teams winning by out-pushing opponents with stronger (more expensive) motors | Same |
| Entering the goal | Entering the goal 3× in 20 s: damaged (§3.5) | — |
| Damaged robot | Off ≥ 1 min or until the next kick-off. Returned like out-of-bounds. All robots out: neutral kick-off (§1.11) | Off ≥ 1 min or until the next kick-off. Returned to the furthest unoccupied neutral spot, facing its own goal (§2.9) |
| Both robots of a team damaged at kick-off | Play paused, +1 goal per 30 s for the other team (§1.11) | Same (§2.9.5) |
| Must approach the ball | — | Any robot must approach and touch the ball on the nearest neutral spot before lack of progress is called (§2.5.5) |
| Kicker power test | Kicker Power Measuring Device (App. C) | Kick from inside one goal: the ball must not return to hit that goal's back wall after bouncing off the far goal (App. A) |
