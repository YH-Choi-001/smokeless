import Editor, { loader, type OnMount } from '@monaco-editor/react';
// Core editor API plus the C++ grammar only (not every bundled language and its workers).
import * as monaco from 'monaco-editor/editor/editor.api';
import 'monaco-editor/languages/definitions/cpp/register';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';
import { useEffect, useRef } from 'react';
import { useProgramStore } from '../../programs/programStore';

// Self-hosted Monaco (no CDN): required by cross-origin isolation (CLAUDE.md §5).
(self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = {
  getWorker: () => new EditorWorker(),
};
loader.config({ monaco });

/** Shared handle so the diagnostics list can jump to a line. */
export const editorHandle: { current: monaco.editor.IStandaloneCodeEditor | null } = {
  current: null,
};

export default function SketchEditor({ slot }: { slot: number }) {
  const source = useProgramStore((s) => s.slots[slot]!.source);
  const diagnostics = useProgramStore((s) => s.slots[slot]!.diagnostics);
  const setSource = useProgramStore((s) => s.setSource);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);

  const onMount: OnMount = (editor) => {
    editorRef.current = editor;
    editorHandle.current = editor;
  };

  // Clang diagnostics → editor markers (only those in the student's sketch).
  useEffect(() => {
    const model = editorRef.current?.getModel();
    if (!model) return;
    const markers = diagnostics
      .filter((d) => d.file === 'sketch.ino' && d.line)
      .map((d) => ({
        severity:
          d.severity === 'error'
            ? monaco.MarkerSeverity.Error
            : d.severity === 'warning'
              ? monaco.MarkerSeverity.Warning
              : monaco.MarkerSeverity.Info,
        message: d.message,
        startLineNumber: d.line!,
        startColumn: d.column ?? 1,
        endLineNumber: d.line!,
        endColumn: model.getLineMaxColumn(d.line!),
      }));
    monaco.editor.setModelMarkers(model, 'clang', markers);
  }, [diagnostics, slot]);

  return (
    <Editor
      path={`robot-${slot + 1}.ino`}
      language="cpp"
      theme="vs-dark"
      value={source}
      onChange={(v) => setSource(slot, v ?? '')}
      onMount={onMount}
      options={{
        minimap: { enabled: false },
        fontSize: 13,
        automaticLayout: true,
        scrollBeyondLastLine: false,
        tabSize: 2,
      }}
    />
  );
}
