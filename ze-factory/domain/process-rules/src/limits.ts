import {
  BEAT_EVERY_MS,
  CAP_DRAIN_MS,
  FAILURE_CLASSES,
  HEAL_EVERY_MS,
  ITEM_COOLDOWN_MS,
  ITEM_FAILURE_WINDOW_MS,
  LEASE_MS,
  MAX_GATE_ROUNDS,
  MAX_INPUT_ROUNDS,
  PICK_WAIT_MS,
  POLISH_EVERY_MS,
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

export const MINUTE_MS = 60_000;
export const HOUR_MS = 3_600_000;
export const RETRY_KEY = 'retry';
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
export const DEFAULT_PREPARE_ATTEMPTS = 2;
export const DEFAULT_PREPARE_STEP_MS: Readonly<Record<string, number>> = Object.freeze({
  install: 20 * MINUTE_MS,
  'build-lint': 30 * MINUTE_MS,
  'build-core': 30 * MINUTE_MS,
  'sync-website': 10 * MINUTE_MS,
  hooks: 5 * MINUTE_MS,
});

export const DEFAULT_TIMES: Readonly<Record<TimeField, number>> = Object.freeze({
  lease: LEASE_MS,
  beat: BEAT_EVERY_MS,
  silence: 15 * MINUTE_MS,
  hungTool: 20 * MINUTE_MS,
  hungModel: 10 * MINUTE_MS,
  silentRun: 30 * MINUTE_MS,
  activeRun: 120 * MINUTE_MS,
  breaker: 5 * MINUTE_MS,
  sweep: 5 * MINUTE_MS,
  watch: 15 * MINUTE_MS,
  heal: HEAL_EVERY_MS,
  polish: POLISH_EVERY_MS,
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

function durationOf(line: string): LimitRead {
  const found = /(\d+)\s+(minutes?|hours?)\b/u.exec(bodyOf(line));
  if (found?.[1] === undefined || found[2] === undefined) return { kind: 'invalid', line };
  const unit = found[2].startsWith('hour') ? HOUR_MS : MINUTE_MS;
  return { kind: 'valid', value: Number(found[1]) * unit };
}

export function limitCountOf(text: string, key: string): LimitRead {
  const line = lineOfKey(text, key);
  return line === undefined ? { kind: 'invalid', line: undefined } : countOf(line);
}

export function limitOf(text: string, key: string): LimitRead {
  const line = lineOfKey(text, key);
  if (line === undefined) return { kind: 'invalid', line: undefined };
  return key.startsWith('wip-') ? countOf(line) : durationOf(line);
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
    else missing.push(key);
  }
  return { times, missing };
}

export function limitsOf(text: string): {
  readonly limits: Limits;
  readonly missing: readonly string[];
} {
  const { times, missing } = timesOf(text);
  const limits: Limits = {
    ...times,
    wipPlan: countFrom(text, WIP_PLAN_KEY),
    wipCode: countFrom(text, WIP_CODE_KEY),
    retry: retryBudgets(text),
    failedRuns: { ...DEFAULT_FAILED_RUNS },
    failedPasses: DEFAULT_FAILED_PASSES,
    inputRounds: MAX_INPUT_ROUNDS,
    gateRounds: MAX_GATE_ROUNDS,
    prepareStepMs: { ...DEFAULT_PREPARE_STEP_MS },
    prepareAttempts: DEFAULT_PREPARE_ATTEMPTS,
  };
  return { limits, missing };
}
