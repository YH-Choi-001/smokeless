import { describe, expect, it } from 'vitest';
import { findFunctionDefinitions, preprocessSketch } from './preprocess';

describe('.ino preprocessing', () => {
  it('generates prototypes for top-level functions, in order', () => {
    const src = [
      '#include <Jason.h>',
      'int counter = 0; // global',
      'struct P { int x; int y() { return x; } };',
      'void setup() { helper(3); }',
      '',
      'static inline unsigned long helper(int n) {',
      '  if (n > 0) { return n * 2; }',
      '  return 0;',
      '}',
      'void loop() {}',
      'bool side_touch_white(const uint8_t side) { return side == 1; }',
    ].join('\n');
    const defs = findFunctionDefinitions(src);
    expect(defs.map((d) => d.header)).toEqual([
      'void setup()',
      'static inline unsigned long helper(int n)',
      'void loop()',
      'bool side_touch_white(const uint8_t side)',
    ]);
    expect(defs.map((d) => d.line)).toEqual([4, 6, 10, 11]);
  });

  it('ignores control flow, methods, initialisers, strings and comments', () => {
    const src = [
      'int table[] = { 1, 2, 3 };',
      'const char *s = "void fake() {";',
      '/* void commented() { } */',
      '// void alsoCommented() {',
      'void Foo::bar() { }',
      'class C { public: void m() {} };',
      'namespace ns { void inner() {} }',
      'void f(int a = 3) { }',
      'void g() { if (true) { while (0) {} } }',
    ].join('\n');
    expect(findFunctionDefinitions(src).map((d) => d.header)).toEqual(['void g()']);
  });

  it('keeps line numbers aligned with #line directives', () => {
    const { code, prototypes } = preprocessSketch(
      'int x;\n\nvoid loop() {}\nvoid setup() { loop(); }\n',
    );
    expect(prototypes).toEqual(['void loop();', 'void setup();']);
    const lines = code.split('\n');
    expect(lines[0]).toBe('#include <Arduino.h>');
    // The definition of loop() must be reported on sketch line 3.
    const resume = lines.lastIndexOf('#line 3 "sketch.ino"');
    expect(lines[resume + 1]).toBe('void loop() {}');
  });
});
