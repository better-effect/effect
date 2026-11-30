import { join } from 'node:path';
import { PROBE_SUFFIX, checkAirlocks } from './check/airlocks.ts';
import { checkConfigs } from './check/configs.ts';
import { lintSources } from './check/lint.ts';
import { LOCKFILES, lockfileChains } from './check/lockfile.ts';
import { checkPackageJson } from './check/package-json.ts';
import { effectStillImported, listSourceFiles } from './project.ts';
import type { Ports } from './ports.ts';
import type { CheckFinding, CheckResult, ProjectInfo } from './types.ts';

export { PROBE_SUFFIX };

/** Options of `be check`. */
export interface CheckOptions {
  /** Treat lockfile findings (CK-03) as errors. */
  readonly strict: boolean;
  /** Print the findings as one JSON array. */
  readonly json: boolean;
  /** Print one batch of findings and the number left (DL-49). */
  readonly agent?: boolean;
  /** Findings per batch in agent mode; default `CHECK_DEFAULTS.agentBatchSize`. */
  readonly batchSize?: number;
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

/** Result of reading the arguments of `be check`. */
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

/** Runs CK-01 to CK-06 on a project; resolves with the findings (never throws for findings). */
export async function check(
  project: ProjectInfo,
  options: CheckOptions,
  ports: Ports,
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
  const findings = [
    ...source.findings,
    ...manifest,
    ...(options.strict ? lockfile : []),
    ...configs,
    ...airlocks,
  ];
  const warnings = [...source.warnings, ...(options.strict ? [] : lockfile)];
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

/** Sorts the findings (file, line) and takes the first `size`. RED stub. */
export function agentBatch(findings: readonly CheckFinding[], size: number): AgentBatch {
  throw new Error(`not implemented: ${String(findings.length)} ${String(size)}`);
}

/** Reads `--strict` and `--json`; any other argument is a usage error. */
export function parseCheckArgs(args: readonly string[]): ParsedCheckArgs {
  let strict = false;
  let json = false;
  for (const arg of args) {
    if (arg === '--strict') strict = true;
    else if (arg === '--json') json = true;
    else
      return { ok: false, message: `Unknown option: ${arg}. Usage: be check [--strict] [--json]` };
  }
  return { ok: true, options: { strict, json } };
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
    return { exitCode: 7, lines: [`be check: internal error: ${message}`] };
  }
}
