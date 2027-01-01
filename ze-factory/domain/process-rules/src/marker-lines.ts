import {
  countOrNone,
  fieldsOf,
  firstLineOf,
  markerListOf,
  wordsOf,
  isHarnessID,
  isJobName,
} from '@better-effect/zf-model';
import type { EndReason, HarnessID, JobName } from '@better-effect/zf-model';
import { parseSlotLines, slotLine } from './start-slots.ts';
import type { ParsedSlotLine, SlotLine } from './start-slots.ts';

export type SlotSuffix = '' | 'not-started' | 'job';

export interface StartSlot {
  readonly slot: string;
  readonly harness: HarnessID;
  readonly model: string;
  readonly suffix: SlotSuffix;
}

export interface StartLineFields {
  readonly at: string;
  readonly startId: string;
  readonly login: string;
  readonly machine: string;
  readonly prefix: string;
  readonly slots: readonly StartSlot[];
  readonly beat?: string;
  readonly notes?: readonly string[];
  readonly slotLines?: readonly ParsedSlotLine[];
}

export interface CapReading {
  readonly flag: 'max-items' | 'max-items-per-slot' | 'max-minutes';
  readonly current: number;
  readonly configured: number;
}
function capOf(fields: ReadonlyMap<string, string>): CapReading | undefined {
  const flag = fields.get('cap');
  const current = countOrNone(fields.get('current'));
  const configured = countOrNone(fields.get('configured'));
  if (
    (flag !== 'max-items' && flag !== 'max-items-per-slot' && flag !== 'max-minutes') ||
    current === undefined ||
    configured === undefined ||
    configured < 1 ||
    current < configured ||
    !Number.isSafeInteger(current)
  )
    return undefined;
  return { flag, current, configured };
}
export interface EndLineFields {
  readonly cap?: CapReading;
  readonly at: string;
  readonly startId: string;
  readonly login: string;
  readonly machine: string;
  readonly reason: EndReason;
  readonly runs: number;
  readonly outcomes: ReadonlyMap<string, number>;
  readonly liveClaims: readonly number[] | 'unknown';
  readonly usageUnknown?: number;
}

export interface JobLeaseFields {
  readonly job: JobName;
  readonly holder: string;
  readonly model: string;
  readonly vendor: string;
  readonly leaseUntil: string;
  readonly run: string | undefined;
}

export const START_WORDS = 'CONTRIBUTE START';
export const END_WORDS = 'CONTRIBUTE END';
export const JOB_LEASE_WORD = 'JOB LEASE';
export const NONE = 'none';
export const UNKNOWN = 'unknown';

const END_REASONS: readonly string[] = Object.freeze([
  'drain',
  'now',
  'once',
  'cap',
  'breaker',
  'error',
  'crash',
  'no-slot',
]);
const SUFFIXES: readonly string[] = Object.freeze(['not-started', 'job']);

function isEndReason(name: string): name is EndReason {
  return END_REASONS.includes(name);
}

function suffixOf(text: string): SlotSuffix {
  return text === 'not-started' || text === 'job' ? text : '';
}

function slotEntry(slot: StartSlot): string {
  const head = `${slot.slot}:${slot.harness}:${slot.model}`;
  return slot.suffix === '' ? head : `${head}:${slot.suffix}`;
}

export function startLine(fields: StartLineFields): string {
  const slots = fields.slots.map(slotEntry).join(',');
  const head = `${START_WORDS} ${fields.at} start=${fields.startId} login=${fields.login} machine=${fields.machine} prefix=${fields.prefix} slots=${slots}`;
  const beaten = fields.beat === undefined ? head : `${head} beat=${fields.beat}`;
  const notes = fields.notes ?? [];
  return notes.length === 0 ? beaten : `${beaten} ${notes.join(' ')}`;
}

export function startComment(fields: StartLineFields, lines: readonly SlotLine[]): string {
  return [startLine(fields), ...lines.map(slotLine)].join('\n');
}

function parseSlot(entry: string): StartSlot | undefined {
  const [slot, harness, ...rest] = entry.split(':');
  if (slot === undefined || harness === undefined || !isHarnessID(harness) || rest.length === 0) {
    return undefined;
  }
  const last = rest.at(-1) ?? '';
  const suffix = SUFFIXES.includes(last) && rest.length > 1 ? suffixOf(last) : '';
  const model = (suffix === '' ? rest : rest.slice(0, -1)).join(':');
  return { slot, harness, model, suffix };
}

function slotsOf(text: string): readonly StartSlot[] | undefined {
  const parsed = markerListOf(text).map(parseSlot);
  const found = parsed.filter((slot) => slot !== undefined);
  return found.length === parsed.length ? found : undefined;
}

interface Identity {
  readonly at: string;
  readonly startId: string;
  readonly login: string;
  readonly machine: string;
}

function identityOf(
  words: readonly string[],
  fields: ReadonlyMap<string, string>,
): Identity | undefined {
  const at = words[2];
  const startID = fields.get('start');
  const login = fields.get('login');
  const machine = fields.get('machine');
  if (at === undefined || startID === undefined) return undefined;
  if (login === undefined || machine === undefined) return undefined;
  return { at, startId: startID, login, machine };
}

export function parseStartLine(body: string): StartLineFields | undefined {
  const line = firstLineOf(body);
  if (!line.startsWith(`${START_WORDS} `)) return undefined;
  const words = wordsOf(line);
  const fields = fieldsOf(words);
  const who = identityOf(words, fields);
  const prefix = fields.get('prefix');
  const slots = slotsOf(fields.get('slots') ?? '');
  if (who === undefined || prefix === undefined || slots === undefined) return undefined;
  const notes = words.filter(
    (word) =>
      word.startsWith('available=') || word.startsWith('allowed=') || word.startsWith('held='),
  );
  const beat = fields.get('beat');
  const slotLines = parseSlotLines(body);
  return {
    ...who,
    prefix,
    slots,
    ...(notes.length === 0 ? {} : { notes }),
    ...(beat !== undefined && !Number.isNaN(Date.parse(beat)) ? { beat } : {}),
    ...(slotLines.length > 0 ? { slotLines } : {}),
  };
}

function outcomesText(outcomes: ReadonlyMap<string, number>): string {
  return outcomes.size === 0
    ? NONE
    : [...outcomes].map(([outcome, count]) => `${outcome}:${String(count)}`).join(',');
}

function claimsText(liveClaims: readonly number[] | 'unknown'): string {
  if (liveClaims === UNKNOWN) return `live-claims=${UNKNOWN}`;
  return `live-claims=${liveClaims.length === 0 ? NONE : liveClaims.join(',')}`;
}

function unknownText(usageUnknown: number | undefined): string {
  return usageUnknown === undefined ? '' : ` usage-unknown=${String(usageUnknown)}`;
}

export function endLine(fields: EndLineFields): string {
  const cap = fields.reason === 'cap' ? fields.cap : undefined;
  const evidence = cap
    ? ` cap=${cap.flag} current=${String(cap.current)} configured=${String(cap.configured)}`
    : '';
  return `${END_WORDS} ${fields.at} start=${fields.startId} login=${fields.login} machine=${fields.machine} reason=${fields.reason} runs=${String(fields.runs)} outcomes=${outcomesText(fields.outcomes)} ${claimsText(fields.liveClaims)}${unknownText(fields.usageUnknown)}${evidence}`;
}

function outcomesOf(text: string): ReadonlyMap<string, number> | undefined {
  const entries = markerListOf(text).map((entry) => {
    const at = entry.lastIndexOf(':');
    return [entry.slice(0, at), countOrNone(entry.slice(at + 1))] as const;
  });
  const valid = entries.flatMap(([name, count]) =>
    count === undefined ? [] : [[name, count] as const],
  );
  return valid.length === entries.length ? new Map(valid) : undefined;
}

function liveClaimsOf(text: string): readonly number[] | 'unknown' | undefined {
  if (text === UNKNOWN) return UNKNOWN;
  const numbers = markerListOf(text).map(countOrNone);
  const found = numbers.filter((value) => value !== undefined);
  return found.length === numbers.length ? found : undefined;
}

interface EndTail {
  readonly reason: EndReason;
  readonly runs: number;
  readonly outcomes: ReadonlyMap<string, number>;
  readonly liveClaims: readonly number[] | 'unknown';
}

function endTailOf(fields: ReadonlyMap<string, string>): EndTail | undefined {
  const reason = fields.get('reason') ?? '';
  const runs = countOrNone(fields.get('runs'));
  const outcomes = outcomesOf(fields.get('outcomes') ?? '');
  const liveClaims = liveClaimsOf(fields.get('live-claims') ?? '');
  if (!isEndReason(reason) || runs === undefined) return undefined;
  if (outcomes === undefined || liveClaims === undefined) return undefined;
  return { reason, runs, outcomes, liveClaims };
}

export function parseEndLine(body: string): EndLineFields | undefined {
  const line = firstLineOf(body);
  if (!line.startsWith(`${END_WORDS} `)) return undefined;
  const words = wordsOf(line);
  const fields = fieldsOf(words);
  const who = identityOf(words, fields);
  const tail = endTailOf(fields);
  if (who === undefined || tail === undefined) return undefined;
  const usageUnknown = countOrNone(fields.get('usage-unknown'));
  const cap = tail.reason === 'cap' ? capOf(fields) : undefined;
  return {
    ...who,
    ...tail,
    ...(cap ? { cap } : {}),
    ...(usageUnknown === undefined ? {} : { usageUnknown }),
  };
}

export function jobLeaseLine(fields: JobLeaseFields): string {
  return `${JOB_LEASE_WORD} job=${fields.job} holder=${fields.holder} model=${fields.model} vendor=${fields.vendor} lease-until=${fields.leaseUntil} run=${fields.run ?? NONE}`;
}

export function parseJobLease(body: string): JobLeaseFields | undefined {
  const line = firstLineOf(body);
  if (!line.startsWith(`${JOB_LEASE_WORD} `)) return undefined;
  const fields = fieldsOf(wordsOf(line));
  const job = fields.get('job') ?? '';
  const holder = fields.get('holder');
  const model = fields.get('model');
  const vendor = fields.get('vendor');
  const leaseUntil = fields.get('lease-until');
  const run = fields.get('run');
  if (
    !isJobName(job) ||
    holder === undefined ||
    model === undefined ||
    vendor === undefined ||
    leaseUntil === undefined
  ) {
    return undefined;
  }
  return {
    job,
    holder,
    model,
    vendor,
    leaseUntil,
    run: run === undefined || run === NONE ? undefined : run,
  };
}
