import { CHECK_DEFAULTS, rowOf } from '@better-effect/lint';
import { join } from 'node:path';
import { attempt } from './airlocks/attempt.ts';
import { PROBE_SUFFIX, checkAirlocks } from './check/airlocks.ts';
import { checkConfigs } from './check/configs.ts';
import { checkDepNames } from './check/dep-names.ts';
import { docMentions } from './check/doc-mentions.ts';
import { fallbackNotes } from './check/fallback-notes.ts';
import { fixMessageFindings } from './check/fix-messages.ts';
import { checkDuplicates } from './check/jscpd.ts';
import {
  CHECK_OUTPUT_LIMIT,
  capOutput,
  formatFinding,
  outputEntries,
  reportText,
  writeOutputFile,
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
import {
  FIX_AGENTS,
  agentNameOf,
  dogfoodLine,
  runFixSteps,
  scopeFixes,
  scopedCount,
} from './check/fix-agent.ts';
import type { CheckAgentHooks, FixSteps, StepOne } from './check/fix-agent.ts';
import { resolveScope } from './check/fix-agent-scope.ts';
import { siteFinding, siteLine } from './check/fix-sites.ts';
import { lintSources } from './check/lint.ts';
import { LOCKFILES, lockfileChains } from './check/lockfile.ts';
import { readReport } from './check/migration-report.ts';
import { checkPackageJson } from './check/package-json.ts';
import { autofixableCount, withCatalogueCheck } from './check/catalogue.ts';
import type { CatalogueLookup } from './check/catalogue.ts';
import { removedExportFindings } from './check/removed-exports.ts';
import { effectStillImported, listSourceFiles } from './project.ts';
import type { HarnessName } from './polish.ts';
import type { Ports } from './ports.ts';
import type { FixMessagePlugin } from '@better-effect/lint';
import type { CheckFinding, CheckResult, ProjectInfo } from './types.ts';

export { PROBE_SUFFIX, formatFinding };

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
}

export interface AgentBatch {
  readonly shown: readonly CheckFinding[];
  readonly total: number;
  readonly left: number;
  readonly summary: string;
}

export type ParsedCheckArgs =
  | { readonly ok: true; readonly options: CheckOptions }
  | { readonly ok: false; readonly message: string };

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

async function migrationChecks(
  project: ProjectInfo,
  files: readonly string[],
  ports: Ports,
): Promise<{
  readonly findings: readonly CheckFinding[];
  readonly notes: readonly CheckFinding[];
}> {
  const findings = await removedExportFindings(project.cwd, files, ports);
  const fallbacks = fallbackNotes(await readReport(project.cwd, ports));
  return { findings, notes: [...fallbacks, ...(await docMentions(project.cwd, ports))] };
}

export async function check(
  project: ProjectInfo,
  options: CheckOptions,
  ports: Ports,
  plugin?: FixMessagePlugin,
): Promise<CheckResult> {
  return checkWithLookup(project, options, ports, plugin, rowOf);
}

export async function checkWithLookup(
  project: ProjectInfo,
  options: CheckOptions,
  ports: Ports,
  plugin: FixMessagePlugin | undefined,
  lookup: CatalogueLookup,
): Promise<CheckResult> {
  const source = await lintSources(project.cwd);
  const files = await listSourceFiles(project.cwd, ports);
  const imported = new Set(await effectStillImported(project.cwd, files, ports));
  const manifest = checkPackageJson(project.packageJson, 'package.json', imported);
  const lockfile = await lockfileFindings(project, ports);
  const configs = await checkConfigs(project.cwd, ports);
  const airlocks = await checkAirlocks(project, ports);
  const fixMessages = await fixMessageFindings(plugin);
  const depNames = await checkDepNames(project, ports);
  const migration = await migrationChecks(project, files, ports);
  const duplicates =
    options.duplicates === false
      ? { duplicates: [], unavailable: [] }
      : await checkDuplicates(project, ports);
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
  ];
  const assembled: CheckResult = {
    findings,
    warnings,
    ...(migration.notes.length === 0 ? {} : { notes: migration.notes }),
    clean: findings.length === 0,
    progress: { files: source.files, filesWithEffect: source.filesWithEffect },
    exitCode: findings.length === 0 ? 0 : 1,
  };
  return withCatalogueCheck(assembled, source, lookup);
}

function byPlace(a: CheckFinding, b: CheckFinding): number {
  if (a.file !== b.file) return a.file < b.file ? -1 : 1;
  const line = (a.line ?? 0) - (b.line ?? 0);
  if (line !== 0) return line;
  if (a.rule !== b.rule) return a.rule < b.rule ? -1 : 1;
  if (a.message === b.message) return 0;
  return a.message < b.message ? -1 : 1;
}

export function sortFindings(findings: readonly CheckFinding[]): readonly CheckFinding[] {
  return [...findings].toSorted(byPlace);
}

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
    ...writeWarningLines(failure),
    `${String(filesWithEffect)} of ${String(files)} files still use Effect`,
    summaryLine(result.findings.length, result.warnings.length, autofixable),
  ];
}

export function agentBatch(findings: readonly CheckFinding[], size: number): AgentBatch {
  const shown = [...findings].toSorted(byPlace).slice(0, size);
  const total = findings.length;
  const left = total - shown.length;
  return {
    shown,
    total,
    left,
    summary: `${String(shown.length)} of ${String(total)} findings shown, ${String(left)} left. Fix these, commit, run again.`,
  };
}

const USAGE_TEXT =
  'Usage: better-effect check [--strict] [--format=text|json|agent] [--batch-size <n>] [--fix [--yes] [--agent=claude|codex] [files...]]';

type CheckFormat = 'text' | 'json' | 'agent';

const CHECK_FORMATS: readonly CheckFormat[] = Object.freeze(['text', 'json', 'agent']);

export const DEFAULT_CHECK_FORMAT = 'text';

const FORMAT_FLAG = '--format';

const AGENT_FLAG = '--agent';

const REPLACED_FLAGS: ReadonlyMap<string, string> = new Map([
  ['--agent', '--format=agent'],
  ['--json', '--format=json'],
]);

interface ScannedArgs {
  readonly strict: boolean;
  readonly format: CheckFormat | undefined;
  readonly batchSize: number | undefined;
  readonly fix: boolean;
  readonly yes: boolean;
  readonly fixAgent: HarnessName | undefined;
  readonly files: readonly string[];
}

type ReadFormat = { readonly format: CheckFormat } | { readonly message: string };

type ReadAgent = { readonly agent: HarnessName } | { readonly message: string };

function isBatchSize(value: string): boolean {
  return /^[1-9][0-9]*$/.test(value) && Number.isSafeInteger(Number(value));
}

function batchSizeError(value: string | undefined): string {
  return `--batch-size needs a whole number from 1 to ${String(Number.MAX_SAFE_INTEGER)}, got ${value ?? 'nothing'}. ${USAGE_TEXT}`;
}

function isFormatArg(arg: string): boolean {
  return arg === FORMAT_FLAG || arg.startsWith(`${FORMAT_FLAG}=`);
}

function readFormat(arg: string, current: CheckFormat | undefined): ReadFormat {
  if (current !== undefined) return { message: `${FORMAT_FLAG} is given twice. ${USAGE_TEXT}` };
  const value = arg === FORMAT_FLAG ? undefined : arg.slice(FORMAT_FLAG.length + 1);
  const format = CHECK_FORMATS.find((candidate) => candidate === value);
  if (format !== undefined) return { format };
  const got = value === undefined ? 'nothing' : `"${value}"`;
  return {
    message: `${FORMAT_FLAG} must be one of ${CHECK_FORMATS.join(', ')}, got ${got}. ${USAGE_TEXT}`,
  };
}

function isAgentArg(arg: string): boolean {
  return arg.startsWith(`${AGENT_FLAG}=`);
}

function readAgent(arg: string, current: HarnessName | undefined): ReadAgent {
  if (current !== undefined) return { message: `${AGENT_FLAG} is given twice. ${USAGE_TEXT}` };
  const value = arg.slice(AGENT_FLAG.length + 1);
  const named = Object.entries(FIX_AGENTS).find(([name]) => name === value);
  if (named !== undefined) return { agent: named[1] };
  const names = Object.keys(FIX_AGENTS).join(', ');
  return { message: `${AGENT_FLAG} must be one of ${names}, got "${value}". ${USAGE_TEXT}` };
}

function unknownArgError(arg: string): string {
  const replacement = REPLACED_FLAGS.get(arg);
  const problem =
    replacement === undefined ? `Unknown option: ${arg}` : `${arg} is now ${replacement}`;
  return `${problem}. ${USAGE_TEXT}`;
}

interface Draft {
  strict: boolean;
  format: CheckFormat | undefined;
  batchSize: number | undefined;
  fix: boolean;
  yes: boolean;
  fixAgent: HarnessName | undefined;
  readonly files: string[];
}

const SWITCHES: ReadonlyMap<string, (draft: Draft) => void> = new Map([
  ['--strict', (draft) => void (draft.strict = true)],
  ['--fix', (draft) => void (draft.fix = true)],
  ['--yes', (draft) => void (draft.yes = true)],
]);

function readOperand(draft: Draft, arg: string): string | undefined {
  if (isFormatArg(arg)) {
    const read = readFormat(arg, draft.format);
    if ('message' in read) return read.message;
    draft.format = read.format;
    return undefined;
  }
  if (isAgentArg(arg)) {
    const read = readAgent(arg, draft.fixAgent);
    if ('message' in read) return read.message;
    draft.fixAgent = read.agent;
    return undefined;
  }
  if (arg.startsWith('-')) return unknownArgError(arg);
  draft.files.push(arg);
  return undefined;
}

function scanCheckArgs(args: readonly string[]): ScannedArgs | string {
  const draft: Draft = {
    strict: false,
    format: undefined,
    batchSize: undefined,
    fix: false,
    yes: false,
    fixAgent: undefined,
    files: [],
  };
  for (let index = 0; index < args.length; index += 1) {
    const arg = String(args[index]);
    const flag = SWITCHES.get(arg);
    if (flag !== undefined) {
      flag(draft);
    } else if (arg === '--batch-size') {
      const value = args[index + 1];
      index += 1;
      if (value === undefined || !isBatchSize(value)) return batchSizeError(value);
      draft.batchSize = Number(value);
    } else {
      const message = readOperand(draft, arg);
      if (message !== undefined) return message;
    }
  }
  return draft;
}

function needsFix(scanned: ScannedArgs): string | undefined {
  if (scanned.fix) return undefined;
  if (scanned.yes) return `--yes needs --fix. ${USAGE_TEXT}`;
  if (scanned.fixAgent !== undefined) {
    return `--agent=${String(agentNameOf(scanned.fixAgent))} needs --fix. ${USAGE_TEXT}`;
  }
  if (scanned.files.length > 0) {
    return `the file argument ${scanned.files.join(' ')} needs --fix. ${USAGE_TEXT}`;
  }
  return undefined;
}

function conflictOf(scanned: ScannedArgs, format: CheckFormat): string | undefined {
  if (scanned.batchSize !== undefined && format !== 'agent') {
    return `--batch-size needs --format=agent. ${USAGE_TEXT}`;
  }
  const missing = needsFix(scanned);
  if (missing !== undefined) return missing;
  if (scanned.fix && format !== 'text') {
    return `--fix cannot be combined with --format=${format}. ${USAGE_TEXT}`;
  }
  return undefined;
}

export function parseCheckArgs(args: readonly string[]): ParsedCheckArgs {
  const scanned = scanCheckArgs(args);
  if (typeof scanned === 'string') return { ok: false, message: scanned };
  const { strict, batchSize, fix, yes, fixAgent, files } = scanned;
  const format = scanned.format ?? DEFAULT_CHECK_FORMAT;
  const conflict = conflictOf(scanned, format);
  if (conflict !== undefined) return { ok: false, message: conflict };
  return {
    ok: true,
    options: {
      strict,
      json: format === 'json',
      ...(format === 'agent' ? { agent: true } : {}),
      ...(batchSize === undefined ? {} : { batchSize }),
      ...(fix ? { fix: true } : {}),
      ...(yes ? { yes: true } : {}),
      ...(fixAgent === undefined ? {} : { fixAgent }),
      ...(files.length === 0 ? {} : { files }),
    },
  };
}

function rerunCommand(options: CheckOptions): string {
  const strict = options.strict ? ' --strict' : '';
  const size = options.batchSize === undefined ? '' : ` --batch-size ${String(options.batchSize)}`;
  return `better-effect check${strict} --format=agent${size}`;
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
  if (yes || interaction === undefined || !interaction.interactive) return true;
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

async function siteFindings(
  project: ProjectInfo,
  ports: Ports,
  hooks: CheckFixHooks | undefined,
  scope: readonly string[],
): Promise<readonly CheckFinding[]> {
  const sites = await scanFixSites(project.cwd, ports, hooks?.generators ?? FIX_GENERATORS, scope);
  return sites.map(siteFinding);
}

function withSites(
  run: typeof check,
  hooks: CheckFixHooks | undefined,
  scope: readonly string[],
): typeof check {
  return async (project, options, ports) => {
    const result = await run(project, options, ports);
    const sites = await siteFindings(project, ports, hooks, scope);
    if (sites.length === 0) return result;
    return { ...result, findings: [...result.findings, ...sites], exitCode: 1 };
  };
}

async function applyFixes(
  project: ProjectInfo,
  ports: Ports,
  hooks: CheckFixHooks | undefined,
  yes: boolean,
  scope: readonly string[],
): Promise<StepOne> {
  const collected = await collectMechanicalFixes(
    project.cwd,
    ports,
    hooks?.generators ?? FIX_GENERATORS,
    scope,
  );
  const fixes = scopeFixes(collected, scope);
  const siteLines = (collected.sites ?? []).map(siteLine);
  if (fixes.texts.size === 0) return { lines: [NO_FIXES_LINE, ...siteLines], written: [] };
  if (!(await confirmed(fixes, hooks?.interaction, yes))) {
    return { lines: ['check --fix: no files changed'], written: [] };
  }
  const applied = await applyMechanicalFixes(project.cwd, ports, fixes);
  if (applied.written) {
    return { lines: [...applied.lines, ...siteLines], written: [...fixes.texts.keys()] };
  }
  return {
    lines: [
      `check --fix: ${applied.changed.join(', ')} changed after the fixes were computed; no files changed. Run better-effect check --fix again.`,
    ],
    written: [],
  };
}

function agentLines(result: CheckResult, options: CheckOptions): readonly string[] {
  const batch = agentBatch(result.findings, options.batchSize ?? CHECK_DEFAULTS.agentBatchSize);
  return [...batch.shown.map(formatFinding), agentLastLine(batch, options)];
}

async function fixStepsOf(
  options: CheckOptions,
  project: ProjectInfo,
  ports: Ports,
  hooks: CheckAgentHooks | undefined,
): Promise<FixSteps | undefined> {
  if (options.fix !== true) return Promise.resolve(undefined);
  const scoped = await resolveScope(project, ports, options.files ?? []);
  return runFixSteps({
    options,
    project,
    ports,
    hooks,
    runCheck: withSites(hooks?.check ?? check, hooks, scoped.ok ? scoped.scope : []),
    stepOne: async (scope) => applyFixes(project, ports, hooks, options.yes === true, scope),
  });
}

async function countedResult(
  steps: FixSteps | undefined,
  result: CheckResult,
  project: ProjectInfo,
  ports: Ports,
  hooks: CheckAgentHooks | undefined,
): Promise<CheckResult> {
  if (steps === undefined || !steps.agent) return result;
  const sites = await siteFindings(project, ports, hooks, steps.scope);
  return { ...result, findings: [...result.findings, ...sites] };
}

function fixReport(steps: FixSteps | undefined, result: CheckResult): readonly string[] {
  if (steps === undefined || !steps.agent) return [];
  return [dogfoodLine(steps, scopedCount(result, steps.scope))];
}

function exitCodeOf(steps: FixSteps | undefined, result: CheckResult): 0 | 1 {
  if (steps === undefined || !steps.agent) return result.exitCode;
  return scopedCount(result, steps.scope) === 0 ? 0 : 1;
}

async function runParsed(
  options: CheckOptions,
  project: ProjectInfo,
  ports: Ports,
  hooks: CheckAgentHooks | undefined,
): Promise<CheckCommandOutcome> {
  const steps = await fixStepsOf(options, project, ports, hooks);
  if (steps?.refusal !== undefined) return { exitCode: 2, lines: [steps.refusal] };
  const fixLines = steps?.lines ?? [];
  const result = await check(project, options, ports);
  const counted = await countedResult(steps, result, project, ports, hooks);
  const failure = await writeOutputFile(
    ports,
    project.cwd,
    reportText(outputEntries(sortedResult(result))),
  );
  if (options.json) {
    return { exitCode: result.exitCode, lines: [JSON.stringify(sortFindings(result.findings))] };
  }
  const lines =
    options.agent === true
      ? [...agentLines(result, options), ...writeWarningLines(failure)]
      : [...fixLines, ...textReport(result, rowOf, failure), ...fixReport(steps, counted)];
  return { exitCode: exitCodeOf(steps, counted), lines };
}

export async function runCheckCommand(
  args: readonly string[],
  project: ProjectInfo,
  ports: Ports,
  hooks?: CheckAgentHooks,
): Promise<CheckCommandOutcome> {
  const parsed = parseCheckArgs(args);
  if (!parsed.ok) return { exitCode: 2, lines: [parsed.message] };
  const outcome = await attempt(async () => runParsed(parsed.options, project, ports, hooks));
  if (outcome.ok) return outcome.value;
  const message = outcome.error instanceof Error ? outcome.error.message : String(outcome.error);
  return { exitCode: 7, lines: [`better-effect check: internal error: ${message}`] };
}
