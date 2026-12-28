import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { readReport } from './gate-rstest-report.ts';
import type { ReportRead } from './gate-rstest-report.ts';
import { runOf } from './gate-run.ts';
import type { Gate } from './gate-run.ts';

export const E2E_CONFIG = 'rstest.e2e.config.ts';

export interface RstestRun {
  readonly name: string;
  readonly rstest: string;
  readonly cwd: string;
  readonly paths: readonly string[];
  readonly config?: string | undefined;
  readonly gate?: string;
  readonly follows?: boolean;
}

export type RstestRead =
  | { readonly kind: 'read'; readonly read: ReportRead }
  | { readonly kind: 'fault'; readonly why: string };

export function rstestCommand(
  rstest: string,
  paths: readonly string[],
  config: string | undefined,
): readonly string[] {
  return [
    'node',
    rstest,
    'run',
    '--reporter=md',
    '--passWithNoTests=false',
    ...(config === undefined ? [] : ['--config', config]),
    ...paths,
  ];
}

export function rstestRun(g: Gate, input: RstestRun): Op<RstestRead> {
  return op('gate-rstest-run')(async (ctx) => {
    const command = rstestCommand(input.rstest, input.paths, input.config);
    const ran = await ctx.use(
      runOf(g, input.name, command, {
        heavy: true,
        gate: input.gate ?? 'preflight',
        follows: input.follows ?? true,
        cwd: input.cwd,
      }),
    );
    if (ran.fault !== undefined) return { kind: 'fault', why: ran.fault.message };
    const read = readReport(ran.stdout.split(/\r?\n/u));
    if (read.counts === undefined || !read.complete) {
      return { kind: 'fault', why: `printed no complete report for ${input.paths.join(', ')}` };
    }
    return { kind: 'read', read };
  });
}
