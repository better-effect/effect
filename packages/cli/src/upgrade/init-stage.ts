import { op, panic } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { generatePolicies } from '../generate.ts';
import { readAirlockPlacement } from '../init/placement.ts';
import type { GeneratedFile, ProjectInfo } from '../types.ts';
import { StageFailure, beginStage } from './run.ts';
import type { Run } from './run.ts';

export interface InitOutcome {
  readonly ownDeps: readonly string[];
  readonly airlocks: readonly GeneratedFile[];
  readonly policies: GeneratedFile | undefined;
}

const policiesStage = (run: Run, project: ProjectInfo, file: string): Op<GeneratedFile> =>
  op('policiesStage')(async (ctx): Promise<GeneratedFile> => {
    const { cwd, ports } = run;
    const placement = await ctx.use(readAirlockPlacement(cwd, project.packageJSON, ports));
    if (placement.policiesFile !== file) {
      return panic(new StageFailure({ message: 'Airlock placement changed during init' }));
    }
    const policies = await ctx.use(generatePolicies(project, file, ports));
    run.notes.push(`init: policies = ${policies.path} (${policies.status})`);
    if (policies.status === 'written') run.changed.add(policies.path);
    return policies;
  });

export const initStage = (run: Run, project: ProjectInfo): Op<InitOutcome> =>
  op('initStage')(async (ctx): Promise<InitOutcome> => {
    beginStage(run, 'init');
    const { cwd, ports } = run;
    const { only, importStyle } = run.options;
    const { detections, lines, airlocks, changedFiles, stopped, policiesFile } =
      await run.stages.init(cwd, ports, { importStyle, extension: project.extension });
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
    const policies =
      policiesFile === undefined
        ? undefined
        : await ctx.use(policiesStage(run, project, policiesFile));
    return { ownDeps: app.ownDeps ?? [], airlocks, policies };
  });
