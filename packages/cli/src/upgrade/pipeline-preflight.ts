import { op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { bundlerEntriesOf, loadProject } from '../project.ts';
import type { ProjectInfo } from '../types.ts';
import type { UpgradeStages } from '../upgrade.ts';
import type { ExitCode } from '../exit-codes.ts';
import { beginStage, recordNode, recordStart } from './run.ts';
import type { Run } from './run.ts';

type Preflighted = Awaited<ReturnType<UpgradeStages['preflight']>>;

export const preflightStage = (
  run: Run,
): Op<{ readonly stop: ExitCode } | { readonly project: ProjectInfo; readonly gitSha: string }> =>
  op('preflightStage')(
    async (
      ctx,
    ): Promise<
      { readonly stop: ExitCode } | { readonly project: ProjectInfo; readonly gitSha: string }
    > => {
      const { options, ports, cwd } = run;
      const project = await ctx.use(
        loadProject(cwd, options.importStyle, ports, await ctx.use(bundlerEntriesOf(cwd, ports))),
      );
      const refusal = await run.stages.preflight(project, ports, {
        allowNodeMismatch: options.allowNodeMismatch,
        ...(options.nodeVersion === undefined ? {} : { nodeVersion: options.nodeVersion }),
      });
      if (!refusal.ok) return { stop: refusal.exitCode };
      run.ran.push('preflight');
      recordStart(run, refusal.gitSha);
      recordNode(run, nodeOf(refusal));
      run.notes.push(
        `semantics: timeout=${options.timeout}, airlockTransient=${options.airlockTransient ?? 'preserve'} (recorded; the migrate rules take no option yet)`,
      );
      return { project, gitSha: refusal.gitSha };
    },
  );

function nodeOf(refusal: Preflighted): Run['node'] {
  return {
    version: refusal.node.version,
    ...(refusal.node.engines === undefined ? {} : { engines: refusal.node.engines }),
    mismatch: refusal.node.mismatch,
    allowed: refusal.node.allowed,
  };
}

export async function initStage(run: Run): Promise<void> {
  beginStage(run, 'init');
  const { lines } = await run.stages.init(run.cwd, run.ports);
  run.notes.push(...lines);
}
