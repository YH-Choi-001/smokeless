export type Severity = 'error' | 'warning' | 'note';

export interface Diagnostic {
  severity: Severity;
  message: string;
  /** File as reported by clang; `sketch.ino` for the student's code. */
  file?: string;
  line?: number;
  column?: number;
}

const CLANG_LINE = /^(.+?):(\d+):(\d+): (error|warning|note|fatal error): (.*)$/;
const LINKER_LINE = /^wasm-ld: (error|warning): (.*)$/;

/** Parses clang / wasm-ld output into structured diagnostics. */
export function parseDiagnostics(output: string): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const raw of output.split('\n')) {
    const lineText = raw.trimEnd();
    const m = CLANG_LINE.exec(lineText);
    if (m) {
      const sev = m[4] === 'fatal error' ? 'error' : (m[4] as Severity);
      out.push({
        severity: sev,
        file: m[1]!,
        line: Number(m[2]),
        column: Number(m[3]),
        message: m[5]!,
      });
      continue;
    }
    const l = LINKER_LINE.exec(lineText);
    if (l) out.push({ severity: l[1] as Severity, message: demangleHint(l[2]!) });
  }
  return out;
}

function demangleHint(message: string): string {
  return message.replace(/^[\w./-]+\.o: /, '');
}
