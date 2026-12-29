import { panic } from '@better-effect/core';
import type { GeneratedFile, ProjectInfo } from '../types.ts';
import { beginStage } from './run.ts';
import type { Run } from './run.ts';

export interface InitOutcome {
  readonly ownDeps: readonly string[];
  readonly airlocks: readonly GeneratedFile[];
}

export async function initStage(run: Run, project: ProjectInfo): Promise<InitOutcome> {
  beginStage(run, 'init');
  const { cwd, ports } = run;
  const { only, importStyle } = run.options;
  const { detections, lines, airlocks, changedFiles, stopped } = await run.stages.init(cwd, ports, {
    importStyle,
    extension: project.extension,
  });
  run.notes.push(...lines);
  for (const file of changedFiles) run.changed.add(file);
  if (stopped !== undefined) return panic(stopped.cause);
  const layout = detections.find((found) => found.id === 'layout')?.value;
  const app = await run.stages.appLayout(
    { cwd, layout, importStyle, ...(only === undefined ? {} : { only }) },
    ports,
  );
  run.notes.push(...app.lines);
  for (const file of app.written) if (file.endsWith('.ts')) run.changed.add(file);
  if (app.stopped !== undefined) return panic(app.stopped.cause);
  return { ownDeps: app.ownDeps ?? [], airlocks };
}
