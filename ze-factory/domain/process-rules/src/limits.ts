import {
  BEAT_EVERY_MS,
  CAP_DRAIN_MS,
  DAY_MS,
  FAILURE_CLASSES,
  HEAL_EVERY_MS,
  HOUR_MS,
  ITEM_COOLDOWN_MS,
  ITEM_FAILURE_WINDOW_MS,
  LEASE_MS,
  MAX_GATE_ROUNDS,
  MAX_INPUT_ROUNDS,
  MINUTE_MS,
  NO_LIMIT,
  PICK_WAIT_MS,
  POLISH_EVERY_MS,
  SECOND_MS,
} from '@better-effect/zf-model';
import type { FailureClass, Limits, RetryBudget } from '@better-effect/zf-model';

export type LimitRead =
  | { readonly kind: 'valid'; readonly value: number }
  | { readonly kind: 'invalid'; readonly line: string | undefined };

export type TimeField =
  | 'lease'
  | 'beat'
  | 'silence'
  | 'hungTool'
  | 'hungModel'
  | 'silentRun'
  | 'activeRun'
  | 'breaker'
  | 'sweep'
  | 'watch'
  | 'heal'
  | 'polish'
  | 'triage'
  | 'itemCooldown'
  | 'itemFailureWindow'
  | 'capDrain'
  | 'pickWait'
  | 'providerWait';

export interface TimeKey {
  readonly key: string;
  readonly field: TimeField;
  readonly fallback: number;
}

const UNIT_MS: Readonly<Record<string, number>> = Object.freeze({
  second: SECOND_MS,
  minute: MINUTE_MS,
  hour: HOUR_MS,
  day: DAY_MS,
});
export const RETRY_KEY = 'retry';
export const WINDOW_KEY = 'item-failure-window';
export const WIP_PLAN_KEY = 'wip-plan';
export const WIP_CODE_KEY = 'wip-code';

export const DEFAULT_RETRY: RetryBudget = Object.freeze({
  outage: 4,
  'rate-limited': 4,
  'ambiguous-write': 3,
  stale: 3,
  'credentials-lost': 2,
  'permission-denied': 1,
  'invalid-transition': 1,
  unrecognized: 2,
});

export const DEFAULT_FAILED_RUNS: Limits['failedRuns'] = Object.freeze({
  slotInRow: 3,
  runnerCount: 6,
  runnerWindowMs: 30 * MINUTE_MS,
});
export const DEFAULT_FAILED_PASSES = 3;
export const DEFAULT_PREPARE_ATTEMPTS = 3;
export const DEFAULT_PREPARE_STEP_MS: Readonly<Record<string, number>> = Object.freeze({
  install: 20 * MINUTE_MS,
  'build-lint': 30 * MINUTE_MS,
  'sync-website': 10 * MINUTE_MS,
  hooks: 5 * MINUTE_MS,
});

export const DEFAULT_TIMES: Readonly<Record<TimeField, number>> = Object.freeze({
  lease: LEASE_MS,
  beat: BEAT_EVERY_MS,
  silence: 15 * MINUTE_MS,
  hungTool: 40 * MINUTE_MS,
  hungModel: 10 * MINUTE_MS,
  silentRun: 30 * MINUTE_MS,
  activeRun: 120 * MINUTE_MS,
  breaker: 5 * MINUTE_MS,
  sweep: 5 * MINUTE_MS,
  watch: 15 * MINUTE_MS,
  heal: HEAL_EVERY_MS,
  polish: POLISH_EVERY_MS,
  triage: 10 * MINUTE_MS,
  itemCooldown: ITEM_COOLDOWN_MS,
  itemFailureWindow: ITEM_FAILURE_WINDOW_MS,
  capDrain: CAP_DRAIN_MS,
  pickWait: PICK_WAIT_MS,
  providerWait: 120 * MINUTE_MS,
});

const KEY_FIELDS: Readonly<Record<string, TimeField>> = Object.freeze({
  lease: 'lease',
  beat: 'beat',
  silence: 'silence',
  'hung-tool': 'hungTool',
  'hung-model': 'hungModel',
  'silent-run': 'silentRun',
  'active-run': 'activeRun',
  breaker: 'breaker',
  sweep: 'sweep',
  watch: 'watch',
  heal: 'heal',
  polish: 'polish',
  triage: 'triage',
  'item-cooldown': 'itemCooldown',
  'item-failure-window': 'itemFailureWindow',
  'cap-drain': 'capDrain',
  'pick-wait': 'pickWait',
  'provider-wait': 'providerWait',
});

export const TIME_KEYS: readonly TimeKey[] = Object.freeze(
  Object.entries(KEY_FIELDS).map(([key, field]) =>
    Object.freeze({ key, field, fallback: DEFAULT_TIMES[field] }),
  ),
);

function lineOfKey(text: string, key: string): string | undefined {
  const head = `- \`${key}\`:`;
  return text.split('\n').find((line) => line.startsWith(head));
}

function bodyOf(line: string): string {
  return line.slice(line.indexOf('`:') + 2);
}

function countOf(line: string): LimitRead {
  const word = /^\s*(\S+?)\.(?:\s|$)/u.exec(bodyOf(line))?.[1];
  return word !== undefined && /^\d+$/u.test(word)
    ? { kind: 'valid', value: Number(word) }
    : { kind: 'invalid', line };
}

function durationOf(line: string, text = bodyOf(line)): LimitRead {
  const found = /(\d+)\s+(seconds?|minutes?|hours?|days?)\b/u.exec(text);
  if (found?.[1] === undefined || found[2] === undefined || Number(found[1]) === 0) {
    return { kind: 'invalid', line };
  }
  const unit = UNIT_MS[found[2].replace(/s$/u, '')] ?? MINUTE_MS;
  return { kind: 'valid', value: Number(found[1]) * unit };
}

export function flowLimitOf(text: string, key: string): LimitRead {
  const line = lineOfKey(text, key);
  return line === undefined ? { kind: 'valid', value: NO_LIMIT } : countOf(line);
}

export function limitCountOf(text: string, key: string): LimitRead {
  const line = lineOfKey(text, key);
  return line === undefined ? { kind: 'invalid', line: undefined } : countOf(line);
}

export function limitOf(text: string, key: string): LimitRead {
  if (key.startsWith('wip-')) return flowLimitOf(text, key);
  const line = lineOfKey(text, key);
  return line === undefined ? { kind: 'invalid', line: undefined } : durationOf(line);
}

export function intervalOf(text: string, key: string): LimitRead {
  const line = lineOfKey(text, key);
  if (line === undefined) return { kind: 'invalid', line };
  return durationOf(line, /\bruns every (\d+ [a-z]+)/u.exec(bodyOf(line))?.[1] ?? '');
}

function isFailureClass(name: string): name is FailureClass {
  return FAILURE_CLASSES.some((known) => known === name);
}

export function retryBudgets(text: string): RetryBudget {
  const line = lineOfKey(text, RETRY_KEY) ?? '';
  const found: Partial<Record<FailureClass, number>> = {};
  for (const match of bodyOf(line).matchAll(/([a-z]+(?:-[a-z]+)*) (\d+)\b/gu)) {
    const name = match[1] ?? '';
    if (isFailureClass(name) && found[name] === undefined) found[name] = Number(match[2]);
  }
  return Object.freeze({ ...DEFAULT_RETRY, ...found });
}

function countFrom(text: string, key: string): number | undefined {
  const read = limitOf(text, key);
  return read.kind === 'valid' ? read.value : undefined;
}

function timesOf(text: string): {
  readonly times: Readonly<Record<TimeField, number>>;
  readonly missing: readonly string[];
} {
  const times: Record<TimeField, number> = { ...DEFAULT_TIMES };
  const missing: string[] = [];
  for (const { key, field } of TIME_KEYS) {
    const read = limitOf(text, key);
    if (read.kind === 'valid') times[field] = read.value;
    else if (key !== WINDOW_KEY || read.line !== undefined) missing.push(key);
  }
  return { times, missing };
}

function positiveIn(text: string, pattern: Readonly<RegExp>): number | undefined {
  const found = Number(pattern.exec(text)?.[1]);
  return Number.isInteger(found) && found > 0 ? found : undefined;
}

function wholeIn(text: string, pattern: Readonly<RegExp>): number | undefined {
  const found = Number(pattern.exec(text)?.[1]);
  return Number.isInteger(found) && found >= 0 ? found : undefined;
}

function bodyOfKey(text: string, key: string): string {
  const line = lineOfKey(text, key);
  return line === undefined ? '' : bodyOf(line);
}

function roundsOf(text: string, key: string): number | undefined {
  const read = flowLimitOf(text, key);
  return read.kind === 'valid' && read.value > 0 ? read.value : undefined;
}

const NO_FAILED_RUNS: Limits['failedRuns'] = Object.freeze({
  ...DEFAULT_FAILED_RUNS,
  slotInRow: NO_LIMIT,
  runnerCount: NO_LIMIT,
});

function failedRunsOf(text: string): Limits['failedRuns'] | undefined {
  if (lineOfKey(text, 'failed-runs') === undefined) return NO_FAILED_RUNS;
  const body = bodyOfKey(text, 'failed-runs');
  const inRow = positiveIn(body, /(\d+) failed runs?(?: of the model)? in a row/u);
  const count = positiveIn(body, /(\d+) failed runs?(?: of the model)? in \d+ minutes?/u);
  const minutes = positiveIn(body, /\d+ failed runs?(?: of the model)? in (\d+) minutes?/u);
  if (inRow === undefined || count === undefined || minutes === undefined) return undefined;
  return { slotInRow: inRow, runnerCount: count, runnerWindowMs: minutes * MINUTE_MS };
}

function prepareOf(text: string):
  | {
      readonly stepMs: Readonly<Record<string, number>>;
      readonly attempts: number;
    }
  | undefined {
  const body = bodyOfKey(text, 'prepare-step');
  const found = Object.keys(DEFAULT_PREPARE_STEP_MS).map((name): [string, number | undefined] => [
    name,
    positiveIn(body, new RegExp(`${name} (\\d+) minutes?`, 'u')),
  ]);
  const attempts = positiveIn(body, /at most (\d+) attempts?/u);
  if (attempts === undefined || found.some(([, minutes]) => minutes === undefined)) {
    return undefined;
  }
  return {
    stepMs: Object.fromEntries(found.map(([name, minutes]) => [name, (minutes ?? 0) * MINUTE_MS])),
    attempts,
  };
}

export interface IntakeLimits {
  readonly limit: number;
  readonly perPlanner: number;
  readonly perPass: number;
}

const NO_INTAKE_LIMIT: IntakeLimits = Object.freeze({
  limit: NO_LIMIT,
  perPlanner: NO_LIMIT,
  perPass: NO_LIMIT,
});

export function intakeOf(text: string): IntakeLimits | undefined {
  if (lineOfKey(text, 'intake') === undefined) return NO_INTAKE_LIMIT;
  const body = bodyOfKey(text, 'intake');
  const limit = wholeIn(body, /At most (\d+) pickable issues in plan/u);
  const perPlanner = positiveIn(body, /At least (\d+) for each active planner/u);
  const perPass = positiveIn(body, /(\d+) new ones in one /u);
  if (limit === undefined || perPlanner === undefined || perPass === undefined) return undefined;
  return { limit, perPlanner, perPass };
}

export function limitsOf(text: string): {
  readonly limits: Limits;
  readonly missing: readonly string[];
} {
  const { times, missing } = timesOf(text);
  const failedRuns = failedRunsOf(text);
  const passes = roundsOf(text, 'failed-passes');
  const input = roundsOf(text, 'input-rounds');
  const gate = roundsOf(text, 'gate-rounds');
  const prepare = prepareOf(text);
  const checked: readonly (readonly [string, unknown])[] = [
    ['failed-runs', failedRuns],
    ['failed-passes', passes],
    ['input-rounds', input],
    ['gate-rounds', gate],
    ['prepare-step', prepare],
  ];
  const absent = checked.filter(([, value]) => value === undefined).map(([key]) => key);
  const limits: Limits = {
    ...times,
    ...(lineOfKey(text, WINDOW_KEY) === undefined ? { itemFailureSkip: false } : {}),
    wipPlan: countFrom(text, WIP_PLAN_KEY),
    wipCode: countFrom(text, WIP_CODE_KEY),
    retry: retryBudgets(text),
    failedRuns: failedRuns ?? { ...DEFAULT_FAILED_RUNS },
    failedPasses: passes ?? DEFAULT_FAILED_PASSES,
    inputRounds: input ?? MAX_INPUT_ROUNDS,
    gateRounds: gate ?? MAX_GATE_ROUNDS,
    prepareStepMs: prepare?.stepMs ?? { ...DEFAULT_PREPARE_STEP_MS },
    prepareAttempts: prepare?.attempts ?? DEFAULT_PREPARE_ATTEMPTS,
  };
  return { limits, missing: [...missing, ...absent] };
}
