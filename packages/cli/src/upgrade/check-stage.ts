import { causeOf, op, panic, settle } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { UPGRADE_PRESETS } from '../check/presets.ts';
import { ExitCode } from '../exit-codes.ts';
import { batchOf } from '../polish.ts';
import type { PolishOutcome } from '../polish.ts';
import { PolishHarnessVersionError } from '../polish/errors.ts';
import type { CheckResult, ProjectInfo } from '../types.ts';
import type { UpgradePolish, UpgradeStages } from '../upgrade.ts';
import { abortablePolish } from './abort.ts';
import { formatPolished, keptRounds } from './format-stage.ts';
import { beginStage, recordPolished } from './run.ts';
import type { Run } from './run.ts';

function polishCodes(polishExit: PolishOutcome['exitCode'], checkExit: ExitCode): ExitCode[] {
  if (polishExit === ExitCode.TESTS_DIFFER) return [ExitCode.TESTS_DIFFER];
  return polishExit === ExitCode.TYPE_ERRORS ? [ExitCode.TYPE_ERRORS, checkExit] : [checkExit];
}

const startPolish = (
  run: Run,
  call: () => ReturnType<UpgradeStages['polish']>,
): Op<PolishOutcome | undefined> =>
  op('startPolish')(async (ctx): Promise<PolishOutcome | undefined> => {
    const outcome = await ctx.use(settle(op('polishCall')(call)));
    if (outcome.kind === 'aborted') return panic(outcome.reason);
    if (outcome.kind === 'ok') return outcome.value;
    const failure = causeOf(outcome);
    if (!(failure instanceof PolishHarnessVersionError)) panic(failure);
    run.notes.push(`Polish could not start ${failure.harness}: ${failure.message}`);
    return undefined;
  });

const polishStage = (
  run: Run,
  polish: UpgradePolish,
  runCheck: () => Promise<CheckResult>,
  checked: CheckResult,
): Op<CheckResult> =>
  op('polishStage')(async (ctx): Promise<CheckResult> => {
    const { cwd, options } = run;
    beginStage(run, 'polish');
    const { harness, git } = abortablePolish(run, polish);
    if ((await git.changes(cwd)).length > 0) {
      await git.commit(cwd, 'better-effect: deterministic migration');
    }
    const polished = await ctx.use(
      startPolish(run, async () =>
        run.stages.polish(
          {
            cwd,
            harness: harness.name,
            reportDir: options.reportDir,
          },
          {
            harness,
            git,
            batch: async () => batchOf(await runCheck()),
            ...(polish.markedTests === undefined ? {} : { markedTests: polish.markedTests }),
          },
        ),
      ),
    );
    if (polished === undefined) {
      run.results.push(checked.exitCode);
      return checked;
    }
    recordPolished(run, polished);
    for (const round of keptRounds(polished.result)) {
      for (const file of round.filesChanged) run.changed.add(file);
    }
    await ctx.use(formatPolished(run, polished.result));
    const after = await runCheck();
    run.results.push(...polishCodes(polished.exitCode, after.exitCode));
    return after;
  });

export const checkStage = (run: Run, project: ProjectInfo): Op<CheckResult> =>
  op('checkStage')(async (ctx): Promise<CheckResult> => {
    beginStage(run, 'check');
    const runCheck = async (): Promise<CheckResult> =>
      run.stages.check(
        project,
        { strict: false, json: false, duplicates: false, presets: UPGRADE_PRESETS },
        run.ports,
      );
    const checked = await runCheck();
    const { polish } = run.options;
    if (polish === undefined || checked.clean) {
      run.results.push(checked.exitCode);
      return checked;
    }
    return ctx.use(polishStage(run, polish, runCheck, checked));
  });
