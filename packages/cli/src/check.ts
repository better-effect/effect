import type { Op } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import { PROBE_SUFFIX } from './check/airlocks.ts';
import { agentBatch, sortFindings } from './check/finding-order.ts';
import type { AgentBatch } from './check/finding-order.ts';
import {
  CHECK_OUTPUT_LIMIT,
  capOutput,
  formatFinding,
  outputEntries,
  presetsLine,
  writeWarningLines,
} from './check/output.ts';
import { FIX_AGENTS, agentNameOf } from './check/fix-agent.ts';
import type { CheckAgentHooks } from './check/fix-agent.ts';
import { autofixableCount } from './check/catalogue.ts';
import type { CatalogueLookup } from './check/catalogue.ts';
import type { HarnessName } from './polish.ts';
import type { Ports } from './ports.ts';
import type { FixMessagePlugin } from '@better-effect/lint';
import type { CheckPreset, CheckResult, ProjectInfo } from './types.ts';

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

export type ParsedCheckArgs =
  | { readonly ok: true; readonly options: CheckOptions }
  | { readonly ok: false; readonly message: string };

export interface CheckCommandOutcome {
  readonly exitCode: 0 | 1 | 2 | 7;
  readonly lines: readonly string[];
}

export const check: (
  project: ProjectInfo,
  options: CheckOptions,
  ports: Ports,
  plugin?: FixMessagePlugin,
) => Op<CheckResult> = notImplemented;

export const checkWithLookup: (
  project: ProjectInfo,
  options: CheckOptions,
  ports: Ports,
  plugin: FixMessagePlugin | undefined,
  lookup: CatalogueLookup,
) => Op<CheckResult> = notImplemented;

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

export const runCheckCommand: (
  args: readonly string[],
  project: ProjectInfo,
  ports: Ports,
  hooks?: CheckAgentHooks,
) => Op<CheckCommandOutcome> = notImplemented;
