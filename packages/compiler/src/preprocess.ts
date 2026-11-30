/**
 * Arduino-style `.ino` → C++ translation:
 *  1. `#include <Arduino.h>` is prepended.
 *  2. Prototypes are generated for top-level functions and inserted just before the first
 *     function definition, so functions can be called before they are defined.
 *  3. `#line` directives keep every diagnostic pointing at the student's own line numbers.
 *
 * Like the Arduino IDE's ctags-based step this is heuristic. It scans with awareness of
 * comments, string/char literals, preprocessor lines and brace depth, and skips anything
 * that is not clearly a free function definition.
 */

export const SKETCH_FILE = 'sketch.ino';

export interface PreprocessResult {
  code: string;
  prototypes: string[];
}

interface FunctionDef {
  header: string;
  line: number; // 1-based line where the definition starts
}

const NOT_FUNCTIONS = new Set([
  'if',
  'for',
  'while',
  'switch',
  'catch',
  'return',
  'else',
  'do',
  'sizeof',
]);
const SKIP_PREFIX =
  /^(class|struct|union|enum|namespace|typedef|template|extern|using|static_assert)\b/;
const FUNCTION_HEADER =
  /^((?:[A-Za-z_][\w:<>,]*[\s*&]+)+?)([A-Za-z_]\w*)\s*\(([^()]*)\)\s*(const\s*)?$/;

export function preprocessSketch(source: string): PreprocessResult {
  const defs = findFunctionDefinitions(source);
  const prototypes = defs.map((d) => `${d.header};`);
  const lines = source.split('\n');
  const insertAt = defs.length > 0 ? defs[0]!.line : lines.length + 1;
  const before = lines.slice(0, insertAt - 1).join('\n');
  const after = lines.slice(insertAt - 1).join('\n');
  const parts = [
    '#include <Arduino.h>',
    `#line 1 "${SKETCH_FILE}"`,
    before,
    ...(prototypes.length > 0 ? [`#line ${insertAt} "${SKETCH_FILE}"`, ...prototypes] : []),
    `#line ${insertAt} "${SKETCH_FILE}"`,
    after,
  ];
  return { code: parts.join('\n') + '\n', prototypes };
}

/** Top-level free function definitions (not methods, not declarations). */
export function findFunctionDefinitions(source: string): FunctionDef[] {
  const out: FunctionDef[] = [];
  let depth = 0;
  let parens = 0;
  let line = 1;
  let header = '';
  let headerLine = 1;
  let atLineStart = true;
  let i = 0;
  const n = source.length;

  const startHeaderIfEmpty = () => {
    if (header.trim() === '') headerLine = line;
  };

  while (i < n) {
    const c = source[i]!;
    const next = source[i + 1];

    if (c === '\n') {
      line++;
      atLineStart = true;
      if (depth === 0) header += ' ';
      i++;
      continue;
    }
    // Preprocessor line (with continuations): skip entirely.
    if (atLineStart && c === '#') {
      while (i < n && !(source[i] === '\n' && source[i - 1] !== '\\')) i++;
      continue;
    }
    if (c !== ' ' && c !== '\t' && c !== '\r') atLineStart = false;

    if (c === '/' && next === '/') {
      while (i < n && source[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && next === '*') {
      i += 2;
      while (i < n && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') line++;
        i++;
      }
      i += 2;
      if (depth === 0) header += ' ';
      continue;
    }
    if (c === '"' || c === "'") {
      const quote = c;
      let lit = c;
      i++;
      while (i < n && source[i] !== quote) {
        if (source[i] === '\\') lit += source[i++];
        if (source[i] === '\n') line++;
        lit += source[i++];
      }
      lit += quote;
      i++;
      if (depth === 0) {
        startHeaderIfEmpty();
        header += lit;
      }
      continue;
    }

    if (depth === 0) {
      if (c === '(') parens++;
      if (c === ')') parens--;
      if (c === ';' && parens === 0) {
        header = '';
        i++;
        continue;
      }
      if (c === '{' && parens === 0) {
        const h = header.replace(/\s+/g, ' ').trim();
        const def = asFunctionHeader(h);
        if (def) out.push({ header: def, line: headerLine });
        header = '';
        depth = 1;
        i++;
        continue;
      }
      if (c === '}') {
        header = '';
        i++;
        continue;
      }
      if (c.trim() !== '') startHeaderIfEmpty();
      header += c;
      i++;
      continue;
    }

    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) header = '';
    }
    i++;
  }
  return out;
}

function asFunctionHeader(h: string): string | null {
  if (h === '' || SKIP_PREFIX.test(h) || h.includes('=') || h.includes('::')) return null;
  const m = FUNCTION_HEADER.exec(h);
  if (!m) return null;
  const name = m[2]!;
  if (NOT_FUNCTIONS.has(name) || name === 'main') return null;
  const returnType = m[1]!.trim();
  if (returnType === '' || NOT_FUNCTIONS.has(returnType)) return null;
  return h;
}
