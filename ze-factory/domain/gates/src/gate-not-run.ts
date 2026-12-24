import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { failedTasksOf } from './gate-parse.ts';
import { runOf } from './gate-run.ts';
import type { Gate } from './gate-run.ts';
import { projectOf, targetOf } from './gate-spec-parse.ts';
import type { FailureReport } from './gate-spec-parse.ts';

export type NotRunProblem =
  | { readonly kind: 'problem'; readonly why: string; readonly outsideOnly: boolean }
  | { readonly kind: 'fault'; readonly why: string };

export interface NotRunBatch {
  readonly target: string;
  readonly configuration: string | undefined;
  readonly projects: readonly string[];
}

export function batchesOf(names: readonly string[]): readonly NotRunBatch[] {
  const batches = new Map<
    string,
    { target: string; configuration: string | undefined; projects: string[] }
  >();
  for (const name of names) {
    const [target = '', ...rest] = targetOf(name).split(':');
    const configuration = rest.length === 0 ? undefined : rest.join(':');
    const key = `${target}|${configuration ?? ''}`;
    const batch = batches.get(key) ?? { target, configuration, projects: [] };
    const project = projectOf(name);
    if (!batch.projects.includes(project)) batch.projects.push(project);
    batches.set(key, batch);
  }
  return [...batches.values()].filter((batch) => batch.target !== '');
}

export function commandOf(batch: NotRunBatch): readonly string[] {
  return [
    'pnpm',
    'nx',
    'run-many',
    '-t',
    batch.target,
    ...(batch.configuration === undefined ? [] : ['-c', batch.configuration]),
    '-p',
    batch.projects.join(','),
  ];
}

function batchProblem(g: Gate, batch: NotRunBatch, at: number): Op<NotRunProblem | undefined> {
  return op('gate-not-run-batch')(async (ctx) => {
    const ran = await ctx.use(
      runOf(g, `affected-not-run-${String(at)}`, commandOf(batch), {
        heavy: true,
        gate: 'preflight',
        follows: true,
      }),
    );
    if (ran.fault !== undefined) {
      return {
        kind: 'fault',
        why: `the tasks that the group affected did not run could not run: ${ran.fault.message}`,
      };
    }
    if (ran.code === 0) return undefined;
    const failed = failedTasksOf(ran.stdout).map((task) => task.name);
    const named =
      failed.length === 0 ? `${batch.target} exited with ${String(ran.code)}` : failed.join(', ');
    return {
      kind: 'problem',
      why: `the group affected stopped at a failed task and left tasks that were not run; they failed when they ran: ${named}`,
      outsideOnly: false,
    };
  });
}

export function notRunProblem(
  g: Gate,
  report: Pick<FailureReport, 'notRun'>,
  expectedRed: boolean,
): Op<NotRunProblem | undefined> {
  return op('gate-not-run')(async (ctx) => {
    if (expectedRed) return undefined;
    for (const [at, batch] of batchesOf(report.notRun).entries()) {
      const found = await ctx.use(batchProblem(g, batch, at + 1));
      if (found !== undefined) return found;
    }
    return undefined;
  });
}
