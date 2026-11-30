import { describe, expect, it } from 'vitest';
import { SketchCompiler } from './compiler';

// One compiler for the whole file: the toolchain and runtime are built once (~1–2 s).
const compiler = new SketchCompiler();

const OK_SKETCH = `
#include <Jason.h>

void setup() {
  Serial.begin(115200);
  robot.begin();
  Serial.println(String("hello ") + 42);
}

void loop() {
  drive();
}

void drive() {
  robot.polar_ctrl(0, 100, robot.get_rotation_spd());
  if (robot.get_ir_ball_angle() == 361) delay(10);
}
`;

describe('SketchCompiler', () => {
  it(
    'compiles a Jason sketch to a WASI module importing only the robot ABI',
    { timeout: 60_000 },
    async () => {
      const r = await compiler.compile(OK_SKETCH);
      expect(r.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
      expect(r.ok).toBe(true);
      const mod = await WebAssembly.compile(r.wasm! as BufferSource);
      const imports = WebAssembly.Module.imports(mod).map((i) => i.module);
      expect(new Set(imports)).toEqual(new Set(['robot', 'wasi_snapshot_preview1']));
      const exports = WebAssembly.Module.exports(mod).map((e) => e.name);
      expect(exports).toContain('_start');
      expect(exports).toContain('memory');
    },
  );

  it('reports compile errors on the student’s own line numbers', { timeout: 60_000 }, async () => {
    const r = await compiler.compile(
      '#include <Jason.h>\nvoid setup() {}\n\nvoid loop() {\n  undefinedThing = 3;\n}\n',
    );
    expect(r.ok).toBe(false);
    const err = r.diagnostics.find((d) => d.severity === 'error');
    expect(err).toMatchObject({ file: 'sketch.ino', line: 5 });
    expect(err!.message).toMatch(/undefinedThing/);
  });

  it(
    'reports link errors for functions that are declared but never defined',
    { timeout: 60_000 },
    async () => {
      const r = await compiler.compile(
        'void missing();\nvoid setup() { missing(); }\nvoid loop() {}\n',
      );
      expect(r.ok).toBe(false);
      expect(r.diagnostics.some((d) => d.severity === 'error' && /missing/.test(d.message))).toBe(
        true,
      );
    },
  );

  it(
    'rejects the EEPROM/config API that the simulator does not provide',
    { timeout: 60_000 },
    async () => {
      const r = await compiler.compile(
        '#include <Jason.h>\nvoid setup() { robot.set_motor_port(0, 1); }\nvoid loop() {}\n',
      );
      expect(r.ok).toBe(false);
      expect(r.diagnostics.find((d) => d.severity === 'error')).toMatchObject({ line: 2 });
    },
  );
});
