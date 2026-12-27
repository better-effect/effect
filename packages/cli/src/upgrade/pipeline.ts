import { causeOf, op, panic } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { snapshotOf, snapshotPlacement } from '../airlock-clashes.ts';
import type { AirlockPlacement } from '../airlock-clashes.ts';
import { attempt } from '../airlocks/attempt.ts';
import { BenchError } from '../bench/types.ts';
import { UPGRADE_PRESETS } from '../check/presets.ts';
import type { CodemodResult } from '../codemod.ts';
import type { UsedImport } from '../deps.ts';
import { ExitCode } from '../exit-codes.ts';
import { DEFAULT_HARNESS_RUNS } from '../harness.ts';
import { batchOf, PolishHarnessVersionError } from '../polish.ts';
import type { PolishOutcome } from '../polish.ts';
import { bundlerEntriesOf, effectStillImported, listSourceFiles, loadProject } from '../project.ts';
import type { CheckResult, ProjectInfo } from '../types.ts';
import type { UpgradePolish, UpgradeStages } from '../upgrade.ts';
import { addBeforeWorktree } from '../worktree.ts';
import { abortablePolish } from './abort.ts';
import { depSource, hashes, textsOf, usedImports } from './files.ts';
import {
  formatChanged,
  formatPolished,
  formatRecord,
  formatReports,
  keptRounds,
} from './format-stage.ts';
import { reportStage } from './report-stage.ts';
import type { ReportInputs } from './report-stage.ts';
import {
  StageFailure,
  beginStage,
  exitCodeOf,
  recordBefore,
  recordHarness,
  recordNode,
  recordPolished,
  recordStart,
  stageFailureExit,
  writeRecord,
} from './run.ts';
import type { Run } from './run.ts';
import { errorMessage } from '@better-effect/kernel/guards';

type Preflighted = Awaited<ReturnType<UpgradeStages['preflight']>>;
type Plan = ReturnType<UpgradeStages['planDependencies']>;
type Applied = Awaited<ReturnType<UpgradeStages['applyDependencies']>>;
type Migrated = Pick<ReportInputs, 'codemod' | 'placement'>;

const preflightStage = (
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

async function initStage(run: Run): Promise<void> {
  beginStage(run, 'init');
  const { lines } = await run.stages.init(run.cwd, run.ports);
  run.notes.push(...lines);
}

function placementOf(run: Run, result: CodemodResult): AirlockPlacement | undefined {
  const field = snapshotOf(() => result.airlockPlacement);
  if (field.kind === 'unreadable') {
    run.notes.push(`codemod: the airlock placement cannot be read: ${field.message}`);
    return undefined;
  }
  if (field.value === undefined) return undefined;
  const read = snapshotPlacement(field.value);
  if (read.kind === 'unreadable') {
    run.notes.push(`codemod: the airlock placement cannot be read: ${read.message}`);
    return undefined;
  }
  for (const file of read.value.written) run.changed.add(file);
  run.notes.push(...read.value.notes);
  return read.value;
}

async function codemodStage(run: Run, files: readonly string[]): Promise<Migrated> {
  beginStage(run, 'codemod');
  const { only } = run.options;
  const codemod = await run.stages.codemod(
    { cwd: run.cwd, files, ...(only === undefined ? {} : { only }) },
    run.ports,
  );
  for (const file of codemod.changedFiles) run.changed.add(file);
  const placement = placementOf(run, codemod);
  if (codemod.errors.length > 0) {
    return panic(
      new StageFailure({
        message: `codemod could not write: ${codemod.errors.map((e) => `${e.file} (${e.message})`).join(', ')}`,
      }),
    );
  }
  return { codemod, placement };
}

function siteFilesOf(codemod: CodemodResult): readonly string[] {
  const sites = [...(codemod.applied ?? []), ...codemod.residual];
  return [...new Set(sites.map((site) => site.file))];
}

async function composeStage(run: Run, project: ProjectInfo): Promise<void> {
  beginStage(run, 'compose');
  const composed = await run.stages.compose(project, run.ports);
  for (const file of composed.changedFiles) run.changed.add(file);
}

async function generateStage(
  run: Run,
  project: ProjectInfo,
): Promise<Awaited<ReturnType<UpgradeStages['generate']>>> {
  beginStage(run, 'generate');
  const generated = await run.stages.generate(project, [...run.changed], run.ports);
  for (const file of generated) if (file.status === 'written') run.changed.add(file.path);
  return generated;
}

interface DepsResult {
  readonly project: ProjectInfo;
  readonly used: readonly UsedImport[];
  readonly plan: Plan;
  readonly outcome: Applied;
}

function recordToolingChanges(run: Run, changes: NonNullable<Applied['tooling']>): void {
  for (const change of changes) {
    if (change.kind.startsWith('script-') && change.kind !== 'script-left') {
      run.changed.add('package.json');
    }
    if (change.file !== 'package.json') run.changed.add(change.file);
    if (change.kind === 'script-left') {
      run.notes.push(`deps: left script ${change.name}: ${change.reason}`);
    }
  }
}

const depsStage = (run: Run, project: ProjectInfo): Op<DepsResult> =>
  op('depsStage')(async (ctx): Promise<DepsResult> => {
    const { cwd, ports, options } = run;
    beginStage(run, 'deps');
    const used = await ctx.use(usedImports(cwd, [...run.changed], ports));
    const sourceFiles = await ctx.use(listSourceFiles(cwd, ports));
    const residue = await ctx.use(effectStillImported(cwd, sourceFiles, ports));
    const plan = run.stages.planDependencies(
      project,
      used,
      await ctx.use(depSource(options, ports)),
      {
        install: options.install,
        stillImported: residue,
        projectImports: await ctx.use(usedImports(cwd, sourceFiles, ports)),
      },
    );
    if (plan.kept !== undefined) {
      run.notes.push(`deps: kept ${plan.kept.join(', ')} because migrated sources still import it`);
    }
    run.notes.push(...(plan.notes ?? []));
    const outcome = await run.stages.applyDependencies(project, plan, ports);
    if (outcome.exitCode !== ExitCode.OK) {
      return panic(new StageFailure({ message: `install failed: ${outcome.installOutput}` }));
    }
    if (outcome.changes.length > 0) run.changed.add('package.json');
    recordToolingChanges(run, outcome.tooling ?? []);
    const reloaded = await ctx.use(
      loadProject(cwd, options.importStyle, ports, project.bundlerEntries),
    );
    return { project: reloaded, used, plan, outcome };
  });

async function regenerateAfterRepair(
  run: Run,
  project: ProjectInfo,
  repaired: Awaited<ReturnType<UpgradeStages['repair']>>,
  first: Awaited<ReturnType<UpgradeStages['generate']>>,
): Promise<Awaited<ReturnType<UpgradeStages['generate']>>> {
  if (repaired.unknownFailureSites.length === 0) return first;
  const again = await run.stages.generate(project, [...repaired.changedFiles], run.ports);
  const known = new Set(first.map((file) => file.module));
  for (const file of again) if (file.status === 'written') run.changed.add(file.path);
  return [...first, ...again.filter((file) => !known.has(file.module))];
}

function noteIdleRepair(
  run: Run,
  repaired: Awaited<ReturnType<UpgradeStages['repair']>>,
  checked: CheckResult,
): void {
  if (
    repaired.rounds !== 0 ||
    repaired.changedFiles.length > 0 ||
    repaired.unknownFailureSites.length > 0
  )
    return;
  const errors = String(repaired.remaining.length);
  const findings = String(checked.findings.length);
  if (repaired.remaining.length > 0) {
    run.notes.push(
      `repair: 0 rounds; ${errors} type errors remain with no repair applicable (repair widens failures from compiler diagnostics only)`,
    );
  } else if (checked.findings.length > 0) {
    run.notes.push(
      `repair: 0 rounds; the type-check was clean and repair widens failures from compiler diagnostics only; ${findings} check findings left ${run.polished === undefined ? 'for the polish loop or by hand' : 'after the polish loop'}`,
    );
  }
}

async function repairStage(
  run: Run,
  project: ProjectInfo,
): Promise<Awaited<ReturnType<UpgradeStages['repair']>>> {
  beginStage(run, 'repair');
  const repaired = await run.stages.repair(project, run.ports);
  for (const file of repaired.changedFiles) run.changed.add(file);
  run.results.push(repaired.exitCode);
  return repaired;
}

function polishCodes(polishExit: PolishOutcome['exitCode'], checkExit: ExitCode): ExitCode[] {
  if (polishExit === ExitCode.TESTS_DIFFER) return [ExitCode.TESTS_DIFFER];
  return polishExit === ExitCode.TYPE_ERRORS ? [ExitCode.TYPE_ERRORS, checkExit] : [checkExit];
}

const startPolish = (
  run: Run,
  call: () => ReturnType<UpgradeStages['polish']>,
): Op<PolishOutcome | undefined> =>
  op('startPolish')(async (): Promise<PolishOutcome | undefined> => {
    const outcome = await attempt(call);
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

const checkStage = (run: Run, project: ProjectInfo): Op<CheckResult> =>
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

const harnessStage = (run: Run): Op<void> =>
  op('harnessStage')(async (ctx): Promise<void> => {
    const { before } = run;
    if (before === undefined) return;
    beginStage(run, 'harness');
    const outcome = await attempt(async () =>
      run.stages.harness(
        before,
        { path: run.cwd, gitSha: await run.ports.git.headSha(run.cwd, { signal: ctx.signal }) },
        { runs: DEFAULT_HARNESS_RUNS },
        run.ports,
      ),
    );
    if (outcome.kind === 'ok') {
      recordHarness(run, outcome.value);
      run.results.push(outcome.value.exitCode);
      return;
    }
    const cause = causeOf(outcome);
    run.results.push(cause instanceof BenchError ? cause.exitCode : ExitCode.INTERNAL);
    run.notes.push(`harness: ${errorMessage(cause)}`);
  });

export const runPipeline = (run: Run): Op<ExitCode> =>
  op('runPipeline')(async (ctx): Promise<ExitCode> => {
    const { cwd, ports } = run;
    const preflighted = await ctx.use(preflightStage(run));
    if ('stop' in preflighted) return preflighted.stop;
    await initStage(run);
    if (run.options.bench) {
      recordBefore(run, await ctx.use(addBeforeWorktree(cwd, ports, run.cleanup)));
      run.ran.push('worktree');
    }
    const sourceBefore = await ctx.use(listSourceFiles(cwd, ports));
    const hashBefore = await ctx.use(hashes(cwd, sourceBefore, ports));
    const { codemod, placement } = await codemodStage(run, sourceBefore);
    const codemodTexts = await ctx.use(textsOf(cwd, siteFilesOf(codemod), ports));
    await composeStage(run, preflighted.project);
    const firstGenerated = await generateStage(run, preflighted.project);
    const deps = await ctx.use(depsStage(run, preflighted.project));
    const repaired = await repairStage(run, deps.project);
    const generated = await regenerateAfterRepair(run, deps.project, repaired, firstGenerated);
    await ctx.use(formatChanged(run));
    const checked = await ctx.use(checkStage(run, deps.project));
    noteIdleRepair(run, repaired, checked);
    await ctx.use(harnessStage(run));
    beginStage(run, 'report');
    const sourceAfter = await ctx.use(listSourceFiles(cwd, ports));
    const hashAfter = await ctx.use(hashes(cwd, sourceAfter, ports));
    const code = await ctx.use(
      reportStage(run, {
        project: deps.project,
        gitSha: preflighted.gitSha,
        hashBefore,
        sourceAfter,
        hashAfter,
        codemod,
        codemodTexts,
        placement,
        used: deps.used,
        plan: deps.plan,
        outcome: deps.outcome,
        generated,
        repaired,
        checked,
      }),
    );
    await ctx.use(formatReports(run));
    await ctx.use(writeRecord(run, code));
    await ctx.use(formatRecord(run));
    return code;
  });

export const failRun = (run: Run, cause: unknown): Op<ExitCode> =>
  op('failRun')(async (ctx): Promise<ExitCode> => {
    const code = exitCodeOf([
      ...run.results,
      cause instanceof StageFailure ? stageFailureExit(cause) : ExitCode.INTERNAL,
    ]);
    run.notes.push(errorMessage(cause));
    await attempt(async () => ctx.use(formatChanged(run)));
    const written = await attempt(async () => ctx.use(writeRecord(run, code)));
    if (written.kind === 'ok') await attempt(async () => ctx.use(formatRecord(run)));
    return code;
  });
