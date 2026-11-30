import { CHECK_DEFAULTS } from '@better-effect/lint';
import { join } from 'node:path';
import { PROBE_SUFFIX, checkAirlocks } from './check/airlocks.ts';
import { checkConfigs } from './check/configs.ts';
import { checkDepNames } from './check/dep-names.ts';
import { fixMessageFindings } from './check/fix-messages.ts';
import { checkDuplicates } from './check/jscpd.ts';
import { lintSources } from './check/lint.ts';
import { LOCKFILES, lockfileChains } from './check/lockfile.ts';
import { checkPackageJson } from './check/package-json.ts';
import { effectStillImported, listSourceFiles } from './project.ts';
import type { Ports } from './ports.ts';
import type { FixMessagePlugin } from '@better-effect/lint';
import type { CheckFinding, CheckResult, ProjectInfo } from './types.ts';

export { PROBE_SUFFIX };

/** Options of `better-effect check`. */
export interface CheckOptions {
  /** Treat lockfile findings (CK-03) as errors. */
  readonly strict: boolean;
  /** Print the findings as one JSON array. */
  readonly json: boolean;
  /** Print one batch of findings and the number left (DL-49). */
  readonly agent?: boolean;
  /** Findings per batch in agent mode; default `CHECK_DEFAULTS.agentBatchSize`. */
  readonly batchSize?: number;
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

/** Runs CK-01 to CK-06 and the whole-program dep-name check on a project; resolves with the findings (never throws for findings). */
export async function check(
  project: ProjectInfo,
  options: CheckOptions,
  ports: Ports,
  plugin?: FixMessagePlugin,
): Promise<CheckResult> {
  const source = await lintSources(project.cwd);
  // a listed Effect package that a source still imports is kept on purpose (T-873); the residue is the finding
  const imported = new Set(
    await effectStillImported(project.cwd, await listSourceFiles(project.cwd, ports), ports),
  );
  const manifest = checkPackageJson(project.packageJson, 'package.json', imported);
  const lockfile = await lockfileFindings(project, ports);
  const configs = await checkConfigs(project.cwd, ports);
  const airlocks = await checkAirlocks(project, ports);
  const fixMessages = await fixMessageFindings(plugin);
  const depNames = await checkDepNames(project, ports);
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
    ...fixMessages,
    ...(options.strict ? duplicates.duplicates : []),
  ];
  const warnings = [
    ...source.warnings,
    ...(options.strict ? [] : lockfile),
    ...(options.strict ? [] : duplicates.duplicates),
    ...duplicates.unavailable,
  ];
  return {
    findings,
    warnings,
    clean: findings.length === 0,
    progress: { files: source.files, filesWithEffect: source.filesWithEffect },
    exitCode: findings.length === 0 ? 0 : 1,
  };
}

/** Formats one finding as `<file>[:<line>]: <rule>: <message>`. */
export function formatFinding(finding: CheckFinding): string {
  const place =
    finding.line === undefined ? finding.file : `${finding.file}:${String(finding.line)}`;
  return `${place}: ${finding.rule}: ${finding.message}`;
}

function byPlace(a: CheckFinding, b: CheckFinding): number {
  if (a.file !== b.file) return a.file < b.file ? -1 : 1;
  const line = (a.line ?? 0) - (b.line ?? 0);
  if (line !== 0) return line;
  if (a.rule !== b.rule) return a.rule < b.rule ? -1 : 1;
  if (a.message === b.message) return 0;
  return a.message < b.message ? -1 : 1;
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

const USAGE_TEXT = 'Usage: better-effect check [--strict] [--json | --agent [--batch-size <n>]]';

type BooleanFlag = 'strict' | 'json' | 'agent';

interface ScannedArgs {
  readonly flags: Record<BooleanFlag, boolean>;
  readonly batchSize: number | undefined;
}

const BOOLEAN_FLAGS: ReadonlyMap<string, BooleanFlag> = new Map([
  ['--strict', 'strict'],
  ['--json', 'json'],
  ['--agent', 'agent'],
]);

function batchSizeError(value: string | undefined): string {
  return `--batch-size needs a whole number of 1 or more, got ${value ?? 'nothing'}. ${USAGE_TEXT}`;
}

/** Walks the arguments; returns the scanned flags or the first usage error message. */
function scanCheckArgs(args: readonly string[]): ScannedArgs | string {
  const flags: Record<BooleanFlag, boolean> = { strict: false, json: false, agent: false };
  let batchSize: number | undefined;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    const flag = arg === undefined ? undefined : BOOLEAN_FLAGS.get(arg);
    if (flag !== undefined) {
      flags[flag] = true;
    } else if (arg === '--batch-size') {
      const value = args[index + 1];
      index += 1;
      if (value === undefined || !/^[1-9][0-9]*$/.test(value)) return batchSizeError(value);
      batchSize = Number(value);
    } else {
      return `Unknown option: ${String(arg)}. ${USAGE_TEXT}`;
    }
  }
  return { flags, batchSize };
}

/** Reads `--strict`, `--json`, `--agent` and `--batch-size <n>`; any other argument is a usage error. */
export function parseCheckArgs(args: readonly string[]): ParsedCheckArgs {
  const scanned = scanCheckArgs(args);
  if (typeof scanned === 'string') return { ok: false, message: scanned };
  const { flags, batchSize } = scanned;
  if (batchSize !== undefined && !flags.agent) {
    return { ok: false, message: `--batch-size needs --agent. ${USAGE_TEXT}` };
  }
  if (flags.agent && flags.json) {
    return { ok: false, message: `--agent cannot be combined with --json. ${USAGE_TEXT}` };
  }
  return {
    ok: true,
    options: {
      strict: flags.strict,
      json: flags.json,
      ...(flags.agent ? { agent: true } : {}),
      ...(batchSize === undefined ? {} : { batchSize }),
    },
  };
}

/** The whole command: parse arguments, run `check`, print, map to an exit code (exceptions become 7). */
export async function runCheckCommand(
  args: readonly string[],
  project: ProjectInfo,
  ports: Ports,
): Promise<CheckCommandOutcome> {
  const parsed = parseCheckArgs(args);
  if (!parsed.ok) return { exitCode: 2, lines: [parsed.message] };
  try {
    const result = await check(project, parsed.options, ports);
    if (parsed.options.json) {
      return { exitCode: result.exitCode, lines: [JSON.stringify(result.findings)] };
    }
    if (parsed.options.agent === true) {
      const batch = agentBatch(
        result.findings,
        parsed.options.batchSize ?? CHECK_DEFAULTS.agentBatchSize,
      );
      return {
        exitCode: result.exitCode,
        lines: [...batch.shown.map(formatFinding), batch.summary],
      };
    }
    const { files, filesWithEffect } = result.progress;
    return {
      exitCode: result.exitCode,
      lines: [
        ...result.findings.map(formatFinding),
        ...result.warnings.map((warning) => `warning: ${formatFinding(warning)}`),
        `${String(filesWithEffect)} of ${String(files)} files still use Effect; ${String(result.findings.length)} findings, ${String(result.warnings.length)} warnings`,
      ],
    };
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    return { exitCode: 7, lines: [`better-effect check: internal error: ${message}`] };
  }
}
