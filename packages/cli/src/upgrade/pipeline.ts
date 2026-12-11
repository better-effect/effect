import { causeOf, panic } from '@better-effect/core';
import { attempt } from '../airlocks/attempt.ts';
import { BenchError } from '../bench/types.ts';
import type { check } from '../check.ts';
import { UPGRADE_PRESETS } from '../check/presets.ts';
import type { CodemodResult } from '../codemod.ts';
import type { UsedImport } from '../deps.ts';
import { ExitCode } from '../exit-codes.ts';
import { DEFAULT_HARNESS_RUNS } from '../harness.ts';
import { batchOf, execPolishGit, PolishHarnessVersionError } from '../polish.ts';
import type { PolishOutcome } from '../polish.ts';
import {
  bundlerEntriesOf,
  effectStillImported,
  listSourceFiles,
  loadProject,
  manifestBundlerEntriesOf,
} from '../project.ts';
import type { CheckResult, ProjectInfo } from '../types.ts';
import type { UpgradePolish, UpgradeStages } from '../upgrade.ts';
import { addBeforeWorktree } from '../worktree.ts';
import { depSource, hashes, usedImports } from './files.ts';
import {
  formatChanged,
  formatPolished,
  formatRecord,
  formatReports,
  keptRounds,
} from './format-stage.ts';
import { reportStage } from './report-stage.ts';
import { StageFailure, exitCodeOf, stageFailureExit, writeRecord } from './run.ts';
import type { Run } from './run.ts';
import { errorMessage } from '@better-effect/kernel/guards';

type Preflighted = Awaited<ReturnType<UpgradeStages['preflight']>>;
type Plan = ReturnType<UpgradeStages['planDependencies']>;
type Applied = Awaited<ReturnType<UpgradeStages['applyDependencies']>>;

async function preflightStage(
  run: Run,
): Promise<
  { readonly stop: ExitCode } | { readonly project: ProjectInfo; readonly gitSha: string }
> {
  const { options, ports, cwd } = run;
  const entriesOf = options.plan === undefined ? bundlerEntriesOf : manifestBundlerEntriesOf;
  const project = await loadProject(cwd, options.importStyle, ports, await entriesOf(cwd, ports));
  const refusal = await run.stages.preflight(project, ports, {
    allowNodeMismatch: options.allowNodeMismatch,
    ...(options.nodeVersion === undefined ? {} : { nodeVersion: options.nodeVersion }),
  });
  if (!refusal.ok) {
    run.failure ??= refusal.problems.join(' ');
    return { stop: refusal.exitCode };
  }
  run.ran.push('preflight');
  run.node = nodeOf(refusal);
  run.notes.push(
    `semantics: timeout=${options.timeout}, airlockTransient=${options.airlockTransient ?? 'preserve'} (recorded; the migrate rules take no option yet)`,
  );
  return { project, gitSha: refusal.gitSha };
}

function nodeOf(refusal: Preflighted): Run['node'] {
  return {
    version: refusal.node.version,
    ...(refusal.node.engines === undefined ? {} : { engines: refusal.node.engines }),
    mismatch: refusal.node.mismatch,
    allowed: refusal.node.allowed,
  };
}

async function initStage(run: Run): Promise<void> {
  run.ran.push('init');
  const { lines } = await run.stages.init(run.cwd, run.ports);
  run.notes.push(...lines);
}

async function codemodStage(run: Run, files: readonly string[]): Promise<CodemodResult> {
  run.ran.push('codemod');
  const { only } = run.options;
  const codemod = await run.stages.codemod(
    {
      cwd: run.cwd,
      files,
      ...(only === undefined ? {} : { only }),
      ...(run.options.plan === undefined ? {} : ({ format: 'none' } as const)),
    },
    run.ports,
  );
  for (const file of codemod.changedFiles) run.changed.add(file);
  if (codemod.errors.length > 0) {
    return panic(
      new StageFailure({
        message: `codemod could not write: ${codemod.errors.map((e) => `${e.file} (${e.message})`).join(', ')}`,
      }),
    );
  }
  return codemod;
}

async function composeStage(run: Run, project: ProjectInfo): Promise<void> {
  run.ran.push('compose');
  const composed = await run.stages.compose(project, run.ports);
  for (const file of composed.changedFiles) run.changed.add(file);
}

async function generateStage(
  run: Run,
  project: ProjectInfo,
): Promise<Awaited<ReturnType<UpgradeStages['generate']>>> {
  run.ran.push('generate');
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

async function depsStage(run: Run, project: ProjectInfo): Promise<DepsResult> {
  const { cwd, ports, options } = run;
  run.ran.push('deps');
  const used = await usedImports(cwd, [...run.changed], ports);
  const sourceFiles = await listSourceFiles(cwd, ports);
  const residue = await effectStillImported(cwd, sourceFiles, ports);
  const plan = run.stages.planDependencies(project, used, await depSource(options, ports), {
    install: options.install,
    stillImported: residue,
    projectImports: await usedImports(cwd, sourceFiles, ports),
  });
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
  const reloaded = await loadProject(cwd, options.importStyle, ports, project.bundlerEntries);
  return { project: reloaded, used, plan, outcome };
}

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
  run.ran.push('repair');
  const repaired = await run.stages.repair(project, run.ports);
  for (const file of repaired.changedFiles) run.changed.add(file);
  run.results.push(repaired.exitCode);
  return repaired;
}

function polishCodes(polishExit: PolishOutcome['exitCode'], checkExit: ExitCode): ExitCode[] {
  if (polishExit === ExitCode.TESTS_DIFFER) return [ExitCode.TESTS_DIFFER];
  return polishExit === ExitCode.TYPE_ERRORS ? [ExitCode.TYPE_ERRORS, checkExit] : [checkExit];
}

async function startPolish(
  run: Run,
  call: () => ReturnType<UpgradeStages['polish']>,
): Promise<PolishOutcome | undefined> {
  const outcome = await attempt(call);
  if (outcome.kind === 'ok') return outcome.value;
  const failure = causeOf(outcome);
  if (!(failure instanceof PolishHarnessVersionError)) panic(failure);
  run.notes.push(`Polish could not start ${failure.harness}: ${failure.message}`);
  return undefined;
}

async function polishStage(
  run: Run,
  polish: UpgradePolish,
  runCheck: () => ReturnType<typeof check>,
  checked: CheckResult,
): Promise<CheckResult> {
  const { cwd, options } = run;
  run.ran.push('polish');
  const git = polish.git ?? execPolishGit(run.ports);
  if ((await git.changes(cwd)).length > 0) {
    await git.commit(cwd, 'better-effect: deterministic migration');
  }
  const polished = await startPolish(run, async () =>
    run.stages.polish(
      {
        cwd,
        harness: polish.harness.name,
        reportDir: options.reportDir,
      },
      {
        harness: polish.harness,
        git,
        batch: async () => batchOf(await runCheck()),
        ...(polish.markedTests === undefined ? {} : { markedTests: polish.markedTests }),
      },
    ),
  );
  if (polished === undefined) {
    run.results.push(checked.exitCode);
    return checked;
  }
  run.polished = polished;
  for (const round of keptRounds(polished.result)) {
    for (const file of round.filesChanged) run.changed.add(file);
  }
  await formatPolished(run, polished.result);
  const after = await runCheck();
  run.results.push(...polishCodes(polished.exitCode, after.exitCode));
  return after;
}

async function checkStage(run: Run, project: ProjectInfo): Promise<CheckResult> {
  run.ran.push('check');
  const runCheck = async (): ReturnType<typeof check> =>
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
  return polishStage(run, polish, runCheck, checked);
}

async function harnessStage(run: Run): Promise<void> {
  const { before } = run;
  if (before === undefined) return;
  run.ran.push('harness');
  const outcome = await attempt(async () =>
    run.stages.harness(
      before,
      { path: run.cwd, gitSha: await run.ports.git.headSha(run.cwd) },
      { runs: DEFAULT_HARNESS_RUNS, gate: run.options.gate },
      run.ports,
    ),
  );
  if (outcome.kind === 'ok') {
    run.harness = outcome.value;
    run.results.push(outcome.value.exitCode);
    return;
  }
  const cause = causeOf(outcome);
  run.results.push(cause instanceof BenchError ? cause.exitCode : ExitCode.INTERNAL);
  run.notes.push(`harness: ${errorMessage(cause)}`);
}

export async function runPipeline(run: Run): Promise<ExitCode> {
  const { cwd, ports } = run;
  const preflighted = await preflightStage(run);
  if ('stop' in preflighted) return preflighted.stop;
  await initStage(run);
  if (run.options.bench) {
    run.before = await addBeforeWorktree(cwd, ports);
    run.ran.push('worktree');
  }
  const sourceBefore = await listSourceFiles(cwd, ports);
  const hashBefore = await hashes(cwd, sourceBefore, ports);
  const codemod = await codemodStage(run, sourceBefore);
  await composeStage(run, preflighted.project);
  const firstGenerated = await generateStage(run, preflighted.project);
  const deps = await depsStage(run, preflighted.project);
  const repaired = await repairStage(run, deps.project);
  const generated = await regenerateAfterRepair(run, deps.project, repaired, firstGenerated);
  await formatChanged(run);
  const checked = await checkStage(run, deps.project);
  noteIdleRepair(run, repaired, checked);
  await harnessStage(run);
  run.ran.push('report');
  const sourceAfter = await listSourceFiles(cwd, ports);
  const hashAfter = await hashes(cwd, sourceAfter, ports);
  const code = await reportStage(run, {
    project: deps.project,
    gitSha: preflighted.gitSha,
    hashBefore,
    sourceAfter,
    hashAfter,
    codemod,
    used: deps.used,
    plan: deps.plan,
    outcome: deps.outcome,
    generated,
    repaired,
    checked,
  });
  await formatReports(run);
  await writeRecord(run, code);
  await formatRecord(run);
  return code;
}

export async function failRun(run: Run, cause: unknown): Promise<ExitCode> {
  const code = exitCodeOf([
    ...run.results,
    cause instanceof StageFailure ? stageFailureExit(cause) : ExitCode.INTERNAL,
  ]);
  const message = errorMessage(cause);
  run.notes.push(message);
  run.failure ??= message;
  await attempt(async () => formatChanged(run));
  const written = await attempt(async () => writeRecord(run, code));
  if (written.kind === 'ok') await attempt(async () => formatRecord(run));
  return code;
}
