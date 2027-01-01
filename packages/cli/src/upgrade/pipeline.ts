import { causeOf, op, panic, settle } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { BenchError } from '../bench/types.ts';
import type { CodemodResult } from '../codemod.ts';
import type { UsedImport } from '../deps-types.ts';
import { ExitCode } from '../exit-codes.ts';
import { generateAtPath, generateModules } from '../generate.ts';
import { DEFAULT_HARNESS_RUNS } from '../harness.ts';
import { manifestBundlerEntriesOf } from '../bench/bundle.ts';
import { bundlerEntriesOf, effectStillImported, listSourceFiles, loadProject } from '../project.ts';
import type { CheckResult, ProjectInfo } from '../types.ts';
import type { UpgradeStages } from '../upgrade.ts';
import { addBeforeWorktree } from '../worktree.ts';
import { checkStage } from './check-stage.ts';
import { generateStage, regenerateAfterRepair } from './generate-stage.ts';
import { depSource, hashes, textsOf, undeclaredImports, usedImports } from './files.ts';
import { formatChanged, formatRecord, formatReports } from './format-stage.ts';
import { initStage } from './init-stage.ts';
import type { InitOutcome } from './init-stage.ts';
import { reportStage } from './report-stage.ts';
import {
  StageFailure,
  beginStage,
  checkSignal,
  exitCodeOf,
  recordBefore,
  recordEntryError,
  recordHarness,
  recordFailure,
  recordNode,
  recordStart,
  stageFailureExit,
  writeRecord,
} from './run.ts';
import type { Run } from './run.ts';
import { errorMessage } from '@better-effect/kernel/guards';

type Preflighted = Awaited<ReturnType<UpgradeStages['preflight']>>;
type Plan = ReturnType<UpgradeStages['planDependencies']>;
type Applied = Awaited<ReturnType<UpgradeStages['applyDependencies']>>;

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
      const entries =
        options.plan === undefined
          ? await ctx.use(bundlerEntriesOf(cwd, ports))
          : await ctx.use(manifestBundlerEntriesOf(cwd, ports));
      const project = await ctx.use(loadProject(cwd, options.importStyle, ports, entries));
      const refusal = await run.stages.preflight(project, ports, {
        allowNodeMismatch: options.allowNodeMismatch,
        ...(options.nodeVersion === undefined ? {} : { nodeVersion: options.nodeVersion }),
      });
      if (!refusal.ok) {
        recordFailure(run, refusal.problems.join(' '));
        return { stop: refusal.exitCode };
      }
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

async function codemodStage(run: Run, files: readonly string[]): Promise<CodemodResult> {
  beginStage(run, 'codemod');
  const { only } = run.options;
  const codemod = await run.stages.codemod(
    {
      cwd: run.cwd,
      files,
      ...(only === undefined ? {} : { only }),
      ...(run.options.plan === undefined ? {} : { format: 'none' as const }),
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

function siteFilesOf(codemod: CodemodResult): readonly string[] {
  const sites = [...(codemod.applied ?? []), ...codemod.residual];
  return [...new Set(sites.map((site) => site.file))];
}

async function composeStage(
  run: Run,
  project: ProjectInfo,
  policiesPath: string | undefined,
): Promise<void> {
  beginStage(run, 'compose');
  const composed = await run.stages.compose(project, run.ports, policiesPath);
  for (const file of composed.changedFiles) run.changed.add(file);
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

const depsStage = (run: Run, project: ProjectInfo, init: InitOutcome): Op<DepsResult> =>
  op('depsStage')(async (ctx): Promise<DepsResult> => {
    const { cwd, ports, options } = run;
    beginStage(run, 'deps');
    const { ownDeps, policies } = init;
    const layoutDeps = new Set(ownDeps);
    if (policies?.status === 'written') layoutDeps.add(policies.path);
    const changed = await ctx.use(
      usedImports(
        cwd,
        [...run.changed].filter((file) => !layoutDeps.has(file)),
        ports,
      ),
    );
    const used = [
      ...changed,
      ...(await ctx.use(undeclaredImports(project, ownDeps, changed, ports, policies?.path))),
    ];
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
  policiesPath: string | undefined,
): Promise<Awaited<ReturnType<UpgradeStages['repair']>>> {
  beginStage(run, 'repair');
  const repaired = await run.stages.repair(
    project,
    run.ports,
    policiesPath === undefined ? undefined : { policiesFile: policiesPath },
  );
  for (const file of repaired.changedFiles) run.changed.add(file);
  run.results.push(repaired.exitCode);
  return repaired;
}

const BENCH_ERROR_EXIT = Object.freeze({
  'entry/missing': ExitCode.USAGE,
  'package/unreadable': ExitCode.USAGE,
  'script/missing': ExitCode.USAGE,
  'runner/unknown': ExitCode.USAGE,
  'build/failed': ExitCode.INTERNAL,
  'output/unreadable': ExitCode.INTERNAL,
  'typecheck/no-diagnostics': ExitCode.INTERNAL,
} satisfies Record<BenchError['code'], ExitCode>);

function isBenchErrorCode(code: unknown): code is BenchError['code'] {
  return typeof code === 'string' && Object.hasOwn(BENCH_ERROR_EXIT, code);
}

const harnessStage = (run: Run): Op<void> =>
  op('harnessStage')(async (ctx): Promise<void> => {
    const { before } = run;
    if (before === undefined) return;
    beginStage(run, 'harness');
    const outcome = await ctx.use(
      settle(
        op('harnessCall')(async (inner) =>
          run.stages.harness(
            before,
            {
              path: run.cwd,
              gitSha: await run.ports.git.headSha(run.cwd, { signal: inner.signal }),
            },
            { runs: DEFAULT_HARNESS_RUNS },
            run.ports,
          ),
        ),
      ),
    );
    if (outcome.kind === 'aborted') return panic(outcome.reason);
    if (outcome.kind === 'ok') {
      recordHarness(run, outcome.value);
      run.results.push(outcome.value.exitCode);
      return;
    }
    const cause = causeOf(outcome);
    const code: unknown = cause instanceof BenchError ? cause.code : undefined;
    run.results.push(isBenchErrorCode(code) ? BENCH_ERROR_EXIT[code] : ExitCode.INTERNAL);
    const message = errorMessage(cause);
    if (code === 'entry/missing') {
      recordEntryError(run, message);
    }
    run.notes.push(`harness: ${message}`);
  });

function filesForCodemod(
  files: readonly string[],
  policiesPath: string | undefined,
): readonly string[] {
  return policiesPath === undefined ? files : files.filter((file) => file !== policiesPath);
}

function usesOwnGenerate(run: Run): boolean {
  const injected = run.options.stages?.generate;
  return injected === undefined || injected === generateModules;
}

function withBoundGenerator(run: Run, policiesPath: string | undefined): Run {
  if (policiesPath === undefined || !usesOwnGenerate(run)) return run;
  const generate: UpgradeStages['generate'] = async (project, files, ports) => {
    checkSignal(run.signal);
    return await generateAtPath(project, files, ports, policiesPath);
  };
  return { ...run, stages: { ...run.stages, generate } };
}

export const runPipeline = (run: Run): Op<ExitCode> =>
  op('runPipeline')(async (ctx): Promise<ExitCode> => {
    const { cwd, ports } = run;
    const preflighted = await ctx.use(preflightStage(run));
    if ('stop' in preflighted) return preflighted.stop;
    const sourceBefore = await ctx.use(listSourceFiles(cwd, ports));
    const hashBefore = await ctx.use(hashes(cwd, sourceBefore, ports));
    const init = await ctx.use(initStage(run, preflighted.project));
    if (run.options.bench) {
      recordBefore(run, await ctx.use(addBeforeWorktree(cwd, ports, run.cleanup)));
      run.ran.push('worktree');
    }
    const policiesPath = init.policies?.path;
    const generation = withBoundGenerator(run, policiesPath);
    const codemod = await codemodStage(run, filesForCodemod(sourceBefore, policiesPath));
    const codemodTexts = await ctx.use(textsOf(cwd, siteFilesOf(codemod), ports));
    await composeStage(run, preflighted.project, policiesPath);
    const firstGenerated = await generateStage(generation, preflighted.project, init.airlocks);
    const deps = await ctx.use(depsStage(run, preflighted.project, init));
    const repaired = await repairStage(run, deps.project, policiesPath);
    const generated = await regenerateAfterRepair(
      generation,
      deps.project,
      repaired,
      firstGenerated,
    );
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
        used: deps.used,
        plan: deps.plan,
        outcome: deps.outcome,
        generated: init.policies?.status === 'written' ? [...generated, init.policies] : generated,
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
    const message = errorMessage(cause);
    const code = exitCodeOf([
      ...run.results,
      cause instanceof StageFailure ? stageFailureExit(cause) : ExitCode.INTERNAL,
    ]);
    recordFailure(run, message);
    run.notes.push(message);
    const formatted = await ctx.use(settle(formatChanged(run)));
    if (formatted.kind === 'aborted') return panic(formatted.reason);
    const written = await ctx.use(settle(writeRecord(run, code)));
    if (written.kind === 'aborted') return panic(written.reason);
    if (written.kind === 'ok') {
      const tidied = await ctx.use(settle(formatRecord(run)));
      if (tidied.kind === 'aborted') return panic(tidied.reason);
    }
    return code;
  });
