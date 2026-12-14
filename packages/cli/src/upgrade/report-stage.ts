import type { CodemodResult } from '../codemod.ts';
import type { UsedImport } from '../deps.ts';
import { ExitCode } from '../exit-codes.ts';
import type { CheckResult, ProjectInfo } from '../types.ts';
import type { buildReport } from '../report.ts';
import type { UpgradeStages } from '../upgrade.ts';
import { exitCodeOf } from './run.ts';
import type { Run } from './run.ts';
import { notImplemented } from '@better-effect/kernel';

type Applied = Awaited<ReturnType<UpgradeStages['applyDependencies']>>;
type Plan = ReturnType<UpgradeStages['planDependencies']>;
type Generated = Awaited<ReturnType<UpgradeStages['generate']>>;
type Repaired = Awaited<ReturnType<UpgradeStages['repair']>>;

export interface ReportInputs {
  readonly project: ProjectInfo;
  readonly gitSha: string;
  readonly hashBefore: ReadonlyMap<string, string>;
  readonly sourceAfter: readonly string[];
  readonly hashAfter: ReadonlyMap<string, string>;
  readonly codemod: CodemodResult;
  readonly used: readonly UsedImport[];
  readonly plan: Plan;
  readonly outcome: Applied;
  readonly generated: Generated;
  readonly repaired: Repaired;
  readonly checked: CheckResult;
}

const buildRunReport: (run: Run, inputs: ReportInputs) => Promise<ReturnType<typeof buildReport>> =
  notImplemented;

const writeReports: (
  run: Run,
  built: Parameters<UpgradeStages['writeReport']>[1],
) => Promise<void> = notImplemented;

export async function reportStage(run: Run, inputs: ReportInputs): Promise<ExitCode> {
  const built = await buildRunReport(run, inputs);
  if (built.problems.length > 0) run.results.push(ExitCode.INTERNAL);
  const code = exitCodeOf(run.results.length === 0 ? [ExitCode.OK] : run.results);
  await writeReports(run, { ...built, exitCode: code });
  return code;
}
