# Chihai CHR-GM25-370 gear motor (drive motor)

Source: seller spec sheet and dimension drawing supplied by the project owner (2026-11-30),
in Simplified Chinese:
- [specifications-zh.jpg](specifications-zh.jpg)
- [dimensions-zh.webp](dimensions-zh.webp)

The sheet is titled **CHR-GM25-BK370** (permanent-magnet DC gear motor). The owner refers to
the motor as GM25-370. **The robot uses the 12 V, 1:20 variant.**

## 12 V table (input motor 20 000 rpm, max power 26 W)

| Ratio | 1:4.4 | 1:10 | **1:20** | 1:34 | 1:45 | 1:57 | 1:75 | 1:100 | 1:125 | 1:217 | 1:478 |
|-------|------:|-----:|------:|-----:|-----:|-----:|-----:|------:|------:|------:|------:|
| No-load current (mA) | ≤600 | ≤600 | **≤600** | ≤600 | ≤600 | ≤600 | ≤600 | ≤600 | ≤600 | ≤600 | ≤600 |
| No-load speed (rpm) | 4500 | 2000 | **980** | 580 | 440 | 350 | 260 | 200 | 160 | 90 | 40 |
| Rated torque (kg·cm) | 0.5 | 1.1 | **2.3** | 3.50 | 4.50 | 6.00 | 7.00 | — | — | — | — |
| Rated torque (N·m) | 0.05 | 0.10 | **0.21** | 0.34 | 0.44 | 0.59 | 0.69 | — | — | — | — |
| Rated speed (rpm) | 3500 | 1580 | **780** | 460 | 350 | 275 | 210 | 160 | 130 | 75 | 37 |
| Rated current (A) | ≤2.7 | ≤2.7 | **≤2.7** | ≤2.7 | ≤2.7 | ≤2.7 | ≤2.7 | ≤2.7 | ≤2.7 | ≤2.7 | ≤2.7 |
| Stall current (A) | ≤16.0 | ≤16.0 | **≤16.0** | ≤16.0 | ≤16.0 | ≤16.0 | ≤16.0 | ≤16.0 | ≤16.0 | ≤16.0 | ≤16.0 |

**Max allowable load on the gearbox: 8.0 kg·cm (0.8 N·m)**. Above this the gears may break.
The sheet also tells customers to use a power supply rated **≥ 10 A**, because of the motor's
high power and current.

## 6 V table (input motor 10 000 rpm, max power 8.0 W). For reference only

| Ratio | 1:4.4 | 1:10 | 1:20 | 1:34 | 1:45 | 1:57 | 1:75 | 1:100 | 1:125 | 1:217 | 1:478 |
|-------|------:|-----:|-----:|-----:|-----:|-----:|-----:|------:|------:|------:|------:|
| No-load current (mA) | ≤320 | ≤320 | ≤320 | ≤320 | ≤320 | ≤320 | ≤320 | ≤320 | ≤320 | ≤320 | ≤320 |
| No-load speed (rpm) | 2250 | 1000 | 490 | 280 | 220 | 175 | 130 | 100 | 80 | 45 | 20 |
| Rated torque (kg·cm) | 0.3 | 0.60 | 1.2 | 2.0 | 2.7 | 3.5 | 4.5 | 6.0 | — | — | — |
| Rated torque (N·m) | 0.03 | 0.06 | 0.12 | 0.20 | 0.27 | 0.34 | 0.44 | 0.59 | — | — | — |
| Rated speed (rpm) | 1750 | 790 | 390 | 230 | 175 | 135 | 100 | 80 | 60 | 37 | 18 |
| Rated current (A) | ≤1.4 | ≤1.4 | ≤1.4 | ≤1.4 | ≤1.4 | ≤1.4 | ≤1.4 | ≤1.4 | ≤1.4 | ≤1.4 | ≤1.4 |
| Stall current (A) | ≤8.0 | ≤8.0 | ≤8.0 | ≤8.0 | ≤8.0 | ≤8.0 | ≤8.0 | ≤8.0 | ≤8.0 | ≤8.0 | ≤8.0 |
| Gearbox length L (mm) | 19 | 19.0 | 19.0 | 21.0 | 21.0 | 23.0 | 23.0 | 23.0 | 25.0 | 25.0 | 27.0 |
| Hall pulses per output rev | 66.0 | 139.5 | 300.0 | 510.0 | 675.0 | 855.0 | 1125.0 | 1500.0 | 1875.0 | 3255.0 | 7170.0 |

Max allowable load: 8.0 kg·cm (0.8 N·m).

## Dimensions (mm)

- **Gearbox:** Ø 25.
- **Motor can:** Ø 24.4, body length 29.3, rear terminal/cap 7.5, rear boss Ø 8.
- **Output shaft:** Ø 4 D-shaft, 12 mm long (8.0 mm D-flat; 2.5 mm collar step); bearing boss Ø 7.
- **Mounting:** 2 × M3 tapped holes on the gearbox face, 17 mm apart. A 3.5 mm dimension below the shaft is probably the shaft's offset from the gearbox axis; check the drawing before modelling it.
- **Gearbox length L by ratio** (from the drawing's table):

| L | Ratios |
|---|--------|
| 19.0 | 4.4 / 10 / **20** |
| 21.5 | 34 |
| 24.0 | 45 / 57 |
| 26.5 | 75 / 100 |
| 29.0 | 125 / 217 / 478 |

The drawing's L values differ slightly from the 6 V table's (e.g. 21.5 vs 21.0). It doesn't matter for 1:20, where both say 19.0.

## Derived simulation parameters (12 V, 1:20, Ø 5 cm wheel)

| Quantity | Value | Derivation |
|----------|-------|------------|
| Max wheel rim speed `v_max` (`spd = ±255`) | **2.57 m/s** | 980 rpm · π · 0.05 m / 60. Ideal linear model (A8) uses the no-load speed |
| Rim speed at rated load | 2.04 m/s | 780 rpm. Reference only |
| Torque constant (estimate) | ≈ 0.10 N·m/A | 0.21 N·m / (2.7 − 0.6) A |
| Stall torque (estimate) | ≈ 1.0–1.5 N·m | Speed-line extrapolation (0.21 · 980/200 = 1.03) vs current (0.10 · 15.4 = 1.54) |
| **Usable torque cap** | **0.8 N·m** | Gearbox limit, below both stall estimates |
| Max motor force at the rim | 32 N per wheel | 0.8 N·m / 0.025 m |
| Traction limit | ≈ 2.6 N per wheel at μ = 1 | 1.05 kg · 9.81 / 4. **Traction is always the binding limit**, so the motor cap only matters if wheel normal forces rise sharply |
