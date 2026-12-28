import { causeOf, op } from '@better-effect/core';
import type { Op, Result } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import { CHECK_DEFAULTS, rowOf } from '@better-effect/lint';
import { join } from 'node:path';
import { attempt } from './airlocks/attempt.ts';
import { AIRLOCK_DIR, PROBE_SUFFIX, checkAirlocks } from './check/airlocks.ts';
import { checkAirlockTemplates, holdAirlocks } from './check/airlock-templates.ts';
import { checkConfigs } from './check/configs.ts';
import { checkDepNames } from './check/dep-names.ts';
import { docMentions } from './check/doc-mentions.ts';
import { fallbackNotes } from './check/fallback-notes.ts';
import { fixMessageFindings } from './check/fix-messages.ts';
import { agentBatch, sortFindings } from './check/finding-order.ts';
import type { AgentBatch } from './check/finding-order.ts';
import { checkDuplicates } from './check/jscpd.ts';
import {
  CHECK_OUTPUT_LIMIT,
  capOutput,
  formatFinding,
  outputEntries,
  reportText,
  writeOutputFile,
  presetsLine,
  writeWarningLines,
} from './check/output.ts';
import {
  CONFIRM_ANSWERS,
  FIX_GENERATORS,
  applyMechanicalFixes,
  collectMechanicalFixes,
  scanFixSites,
} from './check/fix.ts';
import type { CheckFixHooks, CheckInteraction, MechanicalFixes } from './check/fix.ts';
import { dogfoodLine, runFixSteps, scopeFixes, scopedCount } from './check/fix-agent.ts';
import type { CheckAgentHooks, FixSteps, StepOne } from './check/fix-agent.ts';
import { leftOutLines, resolveScope } from './check/fix-agent-scope.ts';
import { siteFinding, siteLine } from './check/fix-sites.ts';
import { lintSources } from './check/lint.ts';
import { choosePresets, scopeOf } from './check/presets.ts';
import { LOCKFILES, lockfileChains } from './check/lockfile.ts';
import { readReport } from './check/migration-report.ts';
import { checkPackageJson } from './check/package-json.ts';
import { autofixableCount, withCatalogueCheck } from './check/catalogue.ts';
import type { CatalogueLookup } from './check/catalogue.ts';
import { removedExportFindings } from './check/removed-exports.ts';
import { unlistedMarkFindings } from './check/unlisted-marks.ts';
import {
  effectStillImported,
  filesImportingEffect,
  listLintableFiles,
  listSourceFiles,
} from './project.ts';
import type { HarnessName } from './polish.ts';
import type { Ports } from './ports.ts';
import type { FixMessagePlugin } from '@better-effect/lint';
import type { CheckFinding, CheckPreset, CheckResult, ProjectInfo } from './types.ts';
import { errorMessage } from '@better-effect/kernel/guards';

export { PROBE_SUFFIX, agentBatch, formatFinding, sortFindings };
export type { AgentBatch };

export interface CheckOptions {
  readonly strict: boolean;
  readonly json: boolean;
  readonly agent?: boolean;
  readonly batchSize?: number;
  readonly fix?: boolean;
  readonly yes?: boolean;
  readonly fixAgent?: HarnessName;
  readonly files?: readonly string[];
  readonly duplicates?: boolean;
  readonly presets?: readonly CheckPreset[];
}

export type ParsedCheckArgs = Result<CheckOptions, string> &
  (
    | { readonly ok: true; readonly options: CheckOptions }
    | { readonly ok: false; readonly message: string }
  );

export interface CheckCommandOutcome {
  readonly exitCode: 0 | 1 | 2 | 7;
  readonly lines: readonly string[];
}

async function lockfileFindings(
  project: ProjectInfo,
  ports: Ports,
): Promise<readonly CheckFinding[]> {
  const found: CheckFinding[] = [];
  for (const file of LOCKFILES) {
    const path = join(project.cwd, file);
    if (!(await ports.fs.exists(path))) continue;
    for (const chain of lockfileChains(file, await ports.fs.readText(path))) {
      found.push({
        rule: 'CK-03',
        file,
        message: `Effect package in the dependency tree: ${chain}. Remove or replace the package that pulls it in.`,
      });
    }
  }
  return found;
}

const migrationChecks = (project: ProjectInfo, files: readonly string[], ports: Ports) =>
  op('migrationChecks')(
    async (
      ctx,
    ): Promise<{
      readonly findings: readonly CheckFinding[];
      readonly notes: readonly CheckFinding[];
    }> => {
      const removed = await removedExportFindings(project.cwd, files, ports);
      const report = await ctx.use(readReport(project.cwd, ports));
      const unlisted = await ctx.use(unlistedMarkFindings(project.cwd, files, report, ports));
      return {
        findings: [...removed, ...unlisted],
        notes: [...fallbackNotes(report), ...(await ctx.use(docMentions(project.cwd, ports)))],
      };
    },
  );

export const check = (
  project: ProjectInfo,
  options: CheckOptions,
  ports: Ports,
  plugin?: FixMessagePlugin,
): Op<CheckResult> =>
  op('check')(async (ctx): Promise<CheckResult> => {
    return ctx.use(checkWithLookup(project, options, ports, plugin, rowOf));
  });

export const checkWithLookup = (
  project: ProjectInfo,
  options: CheckOptions,
  ports: Ports,
  plugin: FixMessagePlugin | undefined,
  lookup: CatalogueLookup,
): Op<CheckResult> =>
  op('checkWithLookup')(async (ctx): Promise<CheckResult> => {
    const lintable = await ctx.use(listLintableFiles(project.cwd, ports));
    const effectFiles = await ctx.use(filesImportingEffect(project.cwd, lintable, ports));
    const presets =
      options.presets ?? choosePresets(effectFiles, scopeOf(project.cwd, options.files ?? []));
    const source = await lintSources(project.cwd, presets);
    const files = await ctx.use(listSourceFiles(project.cwd, ports));
    const imported = new Set(await ctx.use(effectStillImported(project.cwd, files, ports)));
    const manifest = checkPackageJson(project.packageJSON, 'package.json', imported);
    const lockfile = await lockfileFindings(project, ports);
    const configs = await checkConfigs(project.cwd, ports);
    const airlocks = await ctx.use(checkAirlocks(project, ports));
    const templates = await ctx.use(checkAirlockTemplates(project, ports));
    const fixMessages = await fixMessageFindings(plugin);
    const depNames = await checkDepNames(project, ports);
    const migration = await ctx.use(migrationChecks(project, files, ports));
    const duplicates =
      options.duplicates === false
        ? { duplicates: [], unavailable: [] }
        : await ctx.use(checkDuplicates(project, ports));
    const findings = [
      ...source.findings,
      ...manifest,
      ...(options.strict ? lockfile : []),
      ...configs,
      ...airlocks,
      ...depNames,
      ...migration.findings,
      ...fixMessages,
      ...(options.strict ? duplicates.duplicates : []),
    ];
    const warnings = [
      ...source.warnings,
      ...(options.strict ? [] : lockfile),
      ...(options.strict ? [] : duplicates.duplicates),
      ...duplicates.unavailable,
      ...templates,
    ];
    const assembled: CheckResult = {
      findings,
      warnings,
      ...(migration.notes.length === 0 ? {} : { notes: migration.notes }),
      clean: findings.length === 0,
      presets,
      progress: { files: source.files, filesWithEffect: effectFiles.length },
      exitCode: findings.length === 0 ? 0 : 1,
    };
    return withCatalogueCheck(assembled, source, lookup);
  });

export const SUMMARY_NEXT_STEP = ' Next: better-effect check --fix';

function summaryLine(errors: number, warnings: number, autofixable: number): string {
  const next = autofixable > 0 ? SUMMARY_NEXT_STEP : '';
  return `${String(errors)} errors, ${String(warnings)} warnings, ${String(autofixable)} autofixable.${next}`;
}

function sortedResult(result: CheckResult): CheckResult {
  return {
    ...result,
    findings: sortFindings(result.findings),
    warnings: sortFindings(result.warnings),
  };
}

export function textReport(
  result: CheckResult,
  lookup: CatalogueLookup,
  failure?: string,
): readonly string[] {
  const { files, filesWithEffect } = result.progress;
  const autofixable = autofixableCount([...result.findings, ...result.warnings], lookup);
  const { lines, note } = capOutput(
    outputEntries(sortedResult(result)),
    CHECK_OUTPUT_LIMIT,
    failure === undefined,
  );
  return [
    ...lines,
    ...(note === undefined ? [] : [note]),
    ...(result.notes ?? []).map((info) => `info: ${formatFinding(info)}`),
    ...presetsLine(result.presets),
    ...writeWarningLines(failure),
    `${String(filesWithEffect)} of ${String(files)} files still use Effect`,
    summaryLine(result.findings.length, result.warnings.length, autofixable),
  ];
}

export const DEFAULT_CHECK_FORMAT = 'text';

export const parseCheckArgs: (args: readonly string[]) => ParsedCheckArgs = notImplemented;

function rerunCommand(options: CheckOptions): string {
  const size = options.batchSize === undefined ? '' : ` --batch-size ${String(options.batchSize)}`;
  return `better-effect check --format=agent${size}`;
}

function agentLastLine(batch: AgentBatch, options: CheckOptions): string {
  if (batch.total === 0) return 'No findings remain.';
  const command = rerunCommand(options);
  if (batch.left > 0) {
    const remain = batch.left === 1 ? 'more finding remains' : 'more findings remain';
    return `${String(batch.left)} ${remain}; fix this batch, commit, then run \`${command}\` again.`;
  }
  const last = batch.total === 1 ? 'finding; fix it' : `${String(batch.total)} findings; fix them`;
  return `This batch holds the last ${last}, commit, then run \`${command}\` again to confirm that none remain.`;
}

async function confirmed(
  fixes: MechanicalFixes,
  interaction: CheckInteraction | undefined,
  yes: boolean,
): Promise<boolean> {
  if (yes || interaction?.interactive !== true) return true;
  const files = [...fixes.texts.keys()].toSorted();
  const listing = files.map(
    (file) => `  ${file} (${(fixes.producers.get(file) ?? []).join(', ')})`,
  );
  const answer = await interaction.ask(
    `${listing.join('\n')}\nApply mechanical fixes to ${String(files.length)} files? [y/N] `,
  );
  return CONFIRM_ANSWERS.includes(answer.trim().toLowerCase());
}

const NO_FIXES_LINE = 'check --fix: no mechanical fixes';

const siteFindings = (
  project: ProjectInfo,
  ports: Ports,
  hooks: CheckFixHooks | undefined,
  scope: readonly string[],
) =>
  op('siteFindings')(async (ctx): Promise<readonly CheckFinding[]> => {
    const sites = await ctx.use(
      scanFixSites(project.cwd, ports, hooks?.generators ?? FIX_GENERATORS, scope),
    );
    return sites.map(siteFinding);
  });

const withSites =
  (run: typeof check, hooks: CheckFixHooks | undefined, scope: readonly string[]): typeof check =>
  (project, options, ports) =>
    op('withSites')(async (ctx): Promise<CheckResult> => {
      const result = await ctx.use(run(project, options, ports));
      const sites = await ctx.use(siteFindings(project, ports, hooks, scope));
      if (sites.length === 0) return result;
      return { ...result, findings: [...result.findings, ...sites], exitCode: 1 };
    });

async function realAirlocksDir(cwd: string, ports: Ports): Promise<string> {
  const path = join(cwd, AIRLOCK_DIR);
  if (!(await ports.fs.exists(path))) return path;
  return (await ports.fs.realpath?.(path)) ?? path;
}

const applyFixes = (
  project: ProjectInfo,
  ports: Ports,
  hooks: CheckFixHooks | undefined,
  yes: boolean,
  scope: readonly string[],
) =>
  op('applyFixes')(async (ctx): Promise<StepOne> => {
    const collected = await ctx.use(
      collectMechanicalFixes(project.cwd, ports, hooks?.generators ?? FIX_GENERATORS, scope),
    );
    const held = holdAirlocks(collected, await realAirlocksDir(project.cwd, ports));
    const fixes = scopeFixes(held.fixes, scope);
    const siteLines = (held.fixes.sites ?? []).map(siteLine);
    const leftOut = [...leftOutLines(held.fixes, scope), ...held.lines];
    if (fixes.texts.size === 0) {
      return { lines: [NO_FIXES_LINE, ...leftOut, ...siteLines], written: [] };
    }
    if (!(await confirmed(fixes, hooks?.interaction, yes))) {
      return { lines: ['check --fix: no files changed', ...leftOut], written: [] };
    }
    const applied = await ctx.use(applyMechanicalFixes(project.cwd, ports, fixes));
    if (applied.written) {
      return {
        lines: [...applied.lines, ...leftOut, ...siteLines],
        written: [...fixes.texts.keys()],
      };
    }
    return {
      lines: [
        `check --fix: ${applied.changed.join(', ')} changed after the fixes were computed; no files changed. Run better-effect check --fix again.`,
        ...leftOut,
      ],
      written: [],
    };
  });

function agentLines(result: CheckResult, options: CheckOptions): readonly string[] {
  const batch = agentBatch(result.findings, options.batchSize ?? CHECK_DEFAULTS.agentBatchSize);
  return [...batch.shown.map(formatFinding), agentLastLine(batch, options)];
}

const fixStepsOf = (
  options: CheckOptions,
  project: ProjectInfo,
  ports: Ports,
  hooks: CheckAgentHooks | undefined,
) =>
  op('fixStepsOf')(async (ctx): Promise<FixSteps | undefined> => {
    if (options.fix !== true) return Promise.resolve(undefined);
    const scoped = await ctx.use(resolveScope(project, ports, options.files ?? []));
    return ctx.use(
      runFixSteps({
        options,
        project,
        ports,
        hooks,
        runCheck: withSites(hooks?.check ?? check, hooks, scoped.ok ? scoped.scope : []),
        stepOne: (scope) => applyFixes(project, ports, hooks, options.yes === true, scope),
      }),
    );
  });

const countedResult = (
  steps: FixSteps | undefined,
  result: CheckResult,
  project: ProjectInfo,
  ports: Ports,
  hooks: CheckAgentHooks | undefined,
) =>
  op('countedResult')(async (ctx): Promise<CheckResult> => {
    if (steps?.agent !== true) return result;
    const sites = await ctx.use(siteFindings(project, ports, hooks, steps.scope));
    return { ...result, findings: [...result.findings, ...sites] };
  });

function fixReport(steps: FixSteps | undefined, result: CheckResult): readonly string[] {
  if (steps?.agent !== true) return [];
  return [dogfoodLine(steps, scopedCount(result, steps.scope), result.presets ?? [])];
}

function exitCodeOf(steps: FixSteps | undefined, result: CheckResult): 0 | 1 {
  if (steps?.agent !== true) return result.exitCode;
  return scopedCount(result, steps.scope) === 0 ? 0 : 1;
}

const runParsed = (
  options: CheckOptions,
  project: ProjectInfo,
  ports: Ports,
  hooks: CheckAgentHooks | undefined,
) =>
  op('runParsed')(async (ctx): Promise<CheckCommandOutcome> => {
    const steps = await ctx.use(fixStepsOf(options, project, ports, hooks));
    if (steps?.refusal !== undefined) return { exitCode: 2, lines: [steps.refusal] };
    const fixLines = steps?.lines ?? [];
    const result = await ctx.use(check(project, options, ports));
    const counted = await ctx.use(countedResult(steps, result, project, ports, hooks));
    const failure = await ctx.use(
      writeOutputFile(ports, project.cwd, reportText(outputEntries(sortedResult(result)))),
    );
    if (options.json) {
      const report = { presets: result.presets ?? [], findings: sortFindings(result.findings) };
      return { exitCode: result.exitCode, lines: [JSON.stringify(report)] };
    }
    const lines =
      options.agent === true
        ? [...agentLines(result, options), ...writeWarningLines(failure)]
        : [...fixLines, ...textReport(result, rowOf, failure), ...fixReport(steps, counted)];
    return { exitCode: exitCodeOf(steps, counted), lines };
  });

export const runCheckCommand = (
  args: readonly string[],
  project: ProjectInfo,
  ports: Ports,
  hooks?: CheckAgentHooks,
): Op<CheckCommandOutcome> =>
  op('runCheckCommand')(async (ctx): Promise<CheckCommandOutcome> => {
    const parsed = parseCheckArgs(args);
    if (!parsed.ok) return { exitCode: 2, lines: [parsed.message] };
    const outcome = await attempt(async () =>
      ctx.use(runParsed(parsed.options, project, ports, hooks)),
    );
    if (outcome.kind === 'ok') return outcome.value;
    const message = errorMessage(causeOf(outcome));
    return { exitCode: 7, lines: [`better-effect check: internal error: ${message}`] };
  });
