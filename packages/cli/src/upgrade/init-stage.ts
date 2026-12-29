import { panic } from '@better-effect/core';
import { beginStage } from './run.ts';
import type { Run } from './run.ts';

export async function initStage(run: Run): Promise<readonly string[]> {
  beginStage(run, 'init');
  const { cwd, ports } = run;
  const { only, importStyle } = run.options;
  const { detections, lines } = await run.stages.init(cwd, ports);
  run.notes.push(...lines);
  const layout = detections.find((found) => found.id === 'layout')?.value;
  const app = await run.stages.appLayout(
    { cwd, layout, importStyle, ...(only === undefined ? {} : { only }) },
    ports,
  );
  run.notes.push(...app.lines);
  for (const file of app.written) if (file.endsWith('.ts')) run.changed.add(file);
  if (app.stopped !== undefined) return panic(app.stopped.cause);
  return app.ownDeps ?? [];
}
