import { causeOf, err, ok, op, panic, settle } from '@better-effect/core';
import type { Op, Result } from '@better-effect/core';
import { errorMessage } from '@better-effect/kernel/guards';
import { rowOf } from '@better-effect/lint';
import { PROBE_SUFFIX } from './check/airlocks.ts';
import type { LintSource } from './check/configs.ts';
import { agentBatch, sortFindings } from './check/finding-order.ts';
import type { AgentBatch } from './check/finding-order.ts';
import { FIX_AGENTS, agentNameOf } from './check/fix-agent.ts';
import type { CheckAgentHooks } from './check/fix-agent.ts';
import { countedResult, exitCodeOf, fixReport, fixStepsOf } from './check/fix-steps.ts';
import {
  formatFinding,
  outputEntries,
  reportText,
  writeOutputFile,
  writeWarningLines,
} from './check/output.ts';
import { scopeOf } from './check/presets.ts';
import { check, checkWithLookup } from './check/project-check.ts';
import { SUMMARY_NEXT_STEP, agentLines, sortedResult, textReport } from './check/report-lines.ts';
import { rulesNotRunLines } from './check/rules-not-run.ts';
import type { HarnessName } from './polish.ts';
import type { Ports } from './ports.ts';
import type { CheckPreset, CheckResult, ProjectInfo } from './types.ts';

export {
  PROBE_SUFFIX,
  SUMMARY_NEXT_STEP,
  agentBatch,
  check,
  checkWithLookup,
  formatFinding,
  sortFindings,
  textReport,
};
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
  readonly typecheck?: boolean;
  readonly lintConfigFailures?: Map<LintSource, unknown>;
}

export type ParsedCheckArgs = Result<CheckOptions, string>;

export interface CheckCommandOutcome {
  readonly exitCode: 0 | 1 | 2 | 7;
  readonly lines: readonly string[];
}

const USAGE_TEXT =
  'Usage: better-effect check [--format=text|json|agent] [--batch-size <n>] [--fix [--yes]]';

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
  if (typeof scanned === 'string') return err(scanned);
  const { strict, batchSize, fix, yes, fixAgent, files } = scanned;
  const format = scanned.format ?? DEFAULT_CHECK_FORMAT;
  const conflict = conflictOf(scanned, format);
  if (conflict !== undefined) return err(conflict);
  return ok({
    strict,
    json: format === 'json',
    ...(format === 'agent' ? { agent: true } : {}),
    ...(batchSize === undefined ? {} : { batchSize }),
    ...(fix ? { fix: true } : {}),
    ...(yes ? { yes: true } : {}),
    ...(fixAgent === undefined ? {} : { fixAgent }),
    ...(files.length === 0 ? {} : { files }),
  });
}

const rulesNotRun = (
  options: CheckOptions,
  project: ProjectInfo,
  ports: Ports,
  result: CheckResult,
) =>
  op('rulesNotRun')(async (ctx): Promise<readonly string[]> => {
    if (options.agent === true) return [];
    const scope = scopeOf(project.cwd, options.files ?? []);
    return ctx.use(
      rulesNotRunLines(project.cwd, ports, scope, result.presets ?? [], options.lintConfigFailures),
    );
  });

function reportingOptions(options: CheckOptions): CheckOptions {
  return options.json || options.agent === true
    ? options
    : { ...options, lintConfigFailures: new Map() };
}

const runParsed = (
  parsed: CheckOptions,
  project: ProjectInfo,
  ports: Ports,
  hooks: CheckAgentHooks | undefined,
) =>
  op('runParsed')(async (ctx): Promise<CheckCommandOutcome> => {
    const steps = await ctx.use(fixStepsOf(reportingOptions(parsed), project, ports, hooks));
    if (steps?.refusal !== undefined) return { exitCode: 2, lines: [steps.refusal] };
    const options = reportingOptions(parsed);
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
    const notRun = await ctx.use(rulesNotRun(options, project, ports, result));
    const lines =
      options.agent === true
        ? [...agentLines(result, options), ...writeWarningLines(failure)]
        : [
            ...fixLines,
            ...textReport(result, rowOf, failure),
            ...notRun,
            ...fixReport(steps, counted),
          ];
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
    if (parsed.kind === 'failure') return { exitCode: 2, lines: [parsed.error] };
    if (parsed.kind !== 'ok') return panic(causeOf(parsed));
    const verdict = await ctx.use(
      settle(
        op('runParsedCheck')(async (inner) =>
          inner.use(runParsed({ ...parsed.value, typecheck: true }, project, ports, hooks)),
        ),
      ),
    );
    if (verdict.kind === 'aborted') return panic(verdict.reason);
    if (verdict.kind === 'ok') return verdict.value;
    const message = errorMessage(causeOf(verdict));
    return { exitCode: 7, lines: [`better-effect check: internal error: ${message}`] };
  });
