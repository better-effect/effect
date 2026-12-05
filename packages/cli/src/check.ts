import { CHECK_DEFAULTS, rowOf } from '@better-effect/lint';
import { join } from 'node:path';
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
} from './check/fix.ts';
import type { CheckFixHooks, CheckInteraction, MechanicalFixes } from './check/fix.ts';
import { lintSources } from './check/lint.ts';
import { LOCKFILES, lockfileChains } from './check/lockfile.ts';
import { readReport } from './check/migration-report.ts';
import { checkPackageJson } from './check/package-json.ts';
import { autofixableCount, withCatalogueCheck } from './check/catalogue.ts';
import type { CatalogueLookup } from './check/catalogue.ts';
import { removedExportFindings } from './check/removed-exports.ts';
import { effectStillImported, listSourceFiles } from './project.ts';
import type { Ports } from './ports.ts';
import type { FixMessagePlugin } from '@better-effect/lint';
import type { CheckFinding, CheckResult, ProjectInfo } from './types.ts';

export { PROBE_SUFFIX, formatFinding };

/** Options of `better-effect check`. */
export interface CheckOptions {
  /** Treat lockfile findings (CK-03) as errors. */
  readonly strict: boolean;
  /** Print the findings as one JSON array (`--format=json`). */
  readonly json: boolean;
  /** Print one batch of findings and what to run next (`--format=agent`, DL-49). */
  readonly agent?: boolean;
  /** Findings per batch in agent mode; default `CHECK_DEFAULTS.agentBatchSize`. */
  readonly batchSize?: number;
  readonly fix?: boolean;
  readonly yes?: boolean;
  /** Run the duplicate scan (step 5a); default true. */
  readonly duplicates?: boolean;
}

/** One batch of findings for agent mode. */
export interface AgentBatch {
  /** The first findings in stable order (file, then line). */
  readonly shown: readonly CheckFinding[];
  readonly total: number;
  readonly left: number;
  /** "N of M findings shown, K left. Fix these, commit, run again." */
  readonly summary: string;
}

/** Result of reading the arguments of `better-effect check`. */
export type ParsedCheckArgs =
  | { readonly ok: true; readonly options: CheckOptions }
  | { readonly ok: false; readonly message: string };

/** What the command prints and returns. */
export interface CheckCommandOutcome {
  /** 0 clean, 1 findings, 2 usage error, 7 internal error. */
  readonly exitCode: 0 | 1 | 2 | 7;
  /** Lines for stdout (findings and summary) or the error text. */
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

/** Runs CK-01 to CK-08, CK-12 and the whole-program dep-name check on a project; resolves with the findings (never throws for findings). */
export function check(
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
  // a listed Effect package that a source still imports is kept on purpose (T-873); the residue is the finding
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
  return [...findings].sort(byPlace);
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

/** Sorts the findings (file, line, rule, message) and takes the first `size`. */
export function agentBatch(findings: readonly CheckFinding[], size: number): AgentBatch {
  const shown = [...findings].sort(byPlace).slice(0, size);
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
  'Usage: better-effect check [--strict] [--format=text|json|agent] [--batch-size <n>] [--fix [--yes]]';

type CheckFormat = 'text' | 'json' | 'agent';

const CHECK_FORMATS: readonly CheckFormat[] = Object.freeze(['text', 'json', 'agent']);

/** The output format of `better-effect check` when no `--format` is given. */
export const DEFAULT_CHECK_FORMAT = 'text';

const FORMAT_FLAG = '--format';

// Removed options and what to write instead; neither of them runs the check.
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
}

type ReadFormat = { readonly format: CheckFormat } | { readonly message: string };

// A size that Number cannot hold exactly is refused, so it is never rounded.
function isBatchSize(value: string): boolean {
  return /^[1-9][0-9]*$/.test(value) && Number.isSafeInteger(Number(value));
}

function batchSizeError(value: string | undefined): string {
  return `--batch-size needs a whole number from 1 to ${String(Number.MAX_SAFE_INTEGER)}, got ${value ?? 'nothing'}. ${USAGE_TEXT}`;
}

function isFormatArg(arg: string): boolean {
  return arg === FORMAT_FLAG || arg.startsWith(`${FORMAT_FLAG}=`);
}

/** Reads one `--format` argument; `current` is the format an earlier argument gave. */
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

function unknownArgError(arg: string): string {
  const replacement = REPLACED_FLAGS.get(arg);
  const problem =
    replacement === undefined ? `Unknown option: ${arg}` : `${arg} is now ${replacement}`;
  return `${problem}. ${USAGE_TEXT}`;
}

/** Walks the arguments; returns what they say or the first usage error message. */
function scanCheckArgs(args: readonly string[]): ScannedArgs | string {
  let strict = false;
  let format: CheckFormat | undefined;
  let batchSize: number | undefined;
  let fix = false;
  let yes = false;
  for (let index = 0; index < args.length; index += 1) {
    const arg = String(args[index]);
    if (arg === '--strict') {
      strict = true;
    } else if (arg === '--fix') {
      fix = true;
    } else if (arg === '--yes') {
      yes = true;
    } else if (arg === '--batch-size') {
      const value = args[index + 1];
      index += 1;
      if (value === undefined || !isBatchSize(value)) return batchSizeError(value);
      batchSize = Number(value);
    } else if (isFormatArg(arg)) {
      const read = readFormat(arg, format);
      if ('message' in read) return read.message;
      format = read.format;
    } else {
      return unknownArgError(arg);
    }
  }
  return { strict, format, batchSize, fix, yes };
}

function conflictOf(scanned: ScannedArgs, format: CheckFormat): string | undefined {
  if (scanned.batchSize !== undefined && format !== 'agent') {
    return `--batch-size needs --format=agent. ${USAGE_TEXT}`;
  }
  if (scanned.yes && !scanned.fix) return `--yes needs --fix. ${USAGE_TEXT}`;
  if (scanned.fix && format !== 'text') {
    return `--fix cannot be combined with --format=${format}. ${USAGE_TEXT}`;
  }
  return undefined;
}

export function parseCheckArgs(args: readonly string[]): ParsedCheckArgs {
  const scanned = scanCheckArgs(args);
  if (typeof scanned === 'string') return { ok: false, message: scanned };
  const { strict, batchSize, fix, yes } = scanned;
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
    },
  };
}

/** The command that repeats an agent-mode run with the options it was given. */
function rerunCommand(options: CheckOptions): string {
  const strict = options.strict ? ' --strict' : '';
  const size = options.batchSize === undefined ? '' : ` --batch-size ${String(options.batchSize)}`;
  return `better-effect check${strict} --format=agent${size}`;
}

/** The last line of agent mode. Only a run with no findings does not ask for another run. */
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
  const files = [...fixes.texts.keys()].sort();
  const listing = files.map(
    (file) => `  ${file} (${(fixes.producers.get(file) ?? []).join(', ')})`,
  );
  const answer = await interaction.ask(
    `${listing.join('\n')}\nApply mechanical fixes to ${String(files.length)} files? [y/N] `,
  );
  return CONFIRM_ANSWERS.includes(answer.trim().toLowerCase());
}

async function applyFixes(
  project: ProjectInfo,
  ports: Ports,
  hooks: CheckFixHooks | undefined,
  yes: boolean,
): Promise<readonly string[]> {
  const fixes = await collectMechanicalFixes(
    project.cwd,
    ports,
    hooks?.generators ?? FIX_GENERATORS,
  );
  if (fixes.texts.size === 0) return ['check --fix: no mechanical fixes'];
  if (!(await confirmed(fixes, hooks?.interaction, yes))) return ['check --fix: no files changed'];
  const applied = await applyMechanicalFixes(project.cwd, ports, fixes);
  if (applied.written) return applied.lines;
  return [
    `check --fix: ${applied.changed.join(', ')} changed after the fixes were computed; no files changed. Run better-effect check --fix again.`,
  ];
}

function agentLines(result: CheckResult, options: CheckOptions): readonly string[] {
  const batch = agentBatch(result.findings, options.batchSize ?? CHECK_DEFAULTS.agentBatchSize);
  return [...batch.shown.map(formatFinding), agentLastLine(batch, options)];
}

/** The whole command: parse arguments, run `check`, print, map to an exit code (exceptions become 7). */
export async function runCheckCommand(
  args: readonly string[],
  project: ProjectInfo,
  ports: Ports,
  hooks?: CheckFixHooks,
): Promise<CheckCommandOutcome> {
  const parsed = parseCheckArgs(args);
  if (!parsed.ok) return { exitCode: 2, lines: [parsed.message] };
  try {
    const fixLines =
      parsed.options.fix === true
        ? await applyFixes(project, ports, hooks, parsed.options.yes === true)
        : [];
    const result = await check(project, parsed.options, ports);
    const failure = await writeOutputFile(
      ports,
      project.cwd,
      reportText(outputEntries(sortedResult(result))),
    );
    if (parsed.options.json) {
      return {
        exitCode: result.exitCode,
        lines: [JSON.stringify(sortFindings(result.findings))],
      };
    }
    const lines =
      parsed.options.agent === true
        ? [...agentLines(result, parsed.options), ...writeWarningLines(failure)]
        : [...fixLines, ...textReport(result, rowOf, failure)];
    return { exitCode: result.exitCode, lines };
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    return { exitCode: 7, lines: [`better-effect check: internal error: ${message}`] };
  }
}
