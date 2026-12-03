import { SKETCH_TEMPLATES } from '@rcj/firmware/examples';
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

  it.each(['striker2026', 'goalie2026'] as const)(
    'compiles the %s template against the firmware libraries',
    { timeout: 60_000 },
    async (name) => {
      const r = await compiler.compile(SKETCH_TEMPLATES[name]);
      expect(r.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
      expect(r.ok).toBe(true);
    },
  );

  it(
    'lets a sketch include every library header, more than once',
    { timeout: 60_000 },
    async () => {
      const r = await compiler.compile(
        [
          '#include <Jason.h>',
          '#include <WhiteLineScanner.h>',
          '#include <BufferedWhiteLineScanner.h>',
          '#include <Vector2d.h>',
          '#include <Vector2d.h>',
          'WhiteLineScanner plain;',
          'BufferedWhiteLineScanner buffered;',
          'void setup() { Serial.println(String(Vector2d::fromPolar(90, 1))); }',
          'void loop() { plain.scan(); buffered.scan(); }',
          '',
        ].join('\n'),
      );
      expect(r.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
      expect(r.ok).toBe(true);
    },
  );

  it(
    'links a library only when used, so a sketch may define its own class of the same name',
    { timeout: 60_000 },
    async () => {
      // Same mangled name as the library's Vector2d::dot: a duplicate symbol if Vector2d.o
      // were always linked.
      const r = await compiler.compile(
        [
          'class Vector2d { public: double x, y; double dot(const Vector2d rhs) const; };',
          'double Vector2d::dot(const Vector2d rhs) const { return x * rhs.x + y * rhs.y; }',
          'void setup() { Vector2d a{1, 2}; Serial.println(a.dot(a)); }',
          'void loop() {}',
          '',
        ].join('\n'),
      );
      expect(r.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
      expect(r.ok).toBe(true);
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
