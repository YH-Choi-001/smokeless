import { ROBOT_SLOTS, WorkspaceSchema, type Workspace } from '@rcj/protocol';
import { useProgramStore } from '../programs/programStore';
import { useAppStore } from '../state/store';
import { downloadJson } from './matchRecords';

/** The current setup and all four sketches as a workspace file (schema in @rcj/protocol). */
export function currentWorkspace(): Workspace {
  const app = useAppStore.getState();
  return {
    kind: 'rcj-workspace',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    mode: app.mode,
    simConfig: app.config,
    matchConfig: app.matchConfig,
    refereeMode: app.refereeMode,
    deployed: app.deployed,
    sketches: useProgramStore.getState().slots.map((s) => s.source),
  };
}

export function exportWorkspace(): void {
  const ws = currentWorkspace();
  downloadJson(ws, `workspace-${ws.exportedAt.replace(/[:.]/g, '-')}.json`);
}

/**
 * Replaces the setup and sketches with a workspace file's. Running programs stop, and the
 * imported code has to be compiled before the simulation runs (compile gate).
 * Throws a readable error if the file is not a valid workspace.
 */
export async function importWorkspace(file: File): Promise<void> {
  let json: unknown;
  try {
    json = JSON.parse(await file.text());
  } catch {
    throw new Error(`${file.name} is not a JSON file`);
  }
  const parsed = WorkspaceSchema.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(
      `${file.name} is not a workspace file${issue ? ` (${issue.path.join('.') || 'file'}: ${issue.message})` : ''}`,
    );
  }
  const ws = parsed.data;
  useAppStore.getState().applySetup({
    mode: ws.mode,
    config: ws.simConfig,
    matchConfig: ws.matchConfig,
    refereeMode: ws.refereeMode,
    deployed: ws.deployed,
  });
  const programs = useProgramStore.getState();
  for (let slot = 0; slot < ROBOT_SLOTS; slot++) programs.setSource(slot, ws.sketches[slot]!);
}
