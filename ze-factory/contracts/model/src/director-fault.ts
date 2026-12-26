import type { Cooldown, DirectorFailures } from './cooldown.ts';
import { isoOf } from './model.ts';

export const FAILURES_BEFORE_SKIP = 2;
export const STOP_CAUSE = 'stopped-by-a-person';
export const CAP_DRAIN_CAUSE = 'cap-drain-timeout';
export const SELF_CHECK_CAUSE = 'self-check-failed';
export const AGENT_ERROR = 'agent-error';
export const BLOCKED_DIALOG_RUNNING = 'blocked-dialog-running';

export const DIRECTOR_SIDE_CAUSES: readonly string[] = Object.freeze([
  'session-not-ready',
  'session-lost',
  'prompt-not-accepted',
  'prompt-not-delivered',
  'send-unverified',
  'blocked-dialog',
  'unsafe-line',
  'start-needs-person',
  'start-exited',
  'worktree-add-failed',
  'no-worktree-name',
  'order-invalid',
  'work-order-missing',
  'route-invalid',
  'run-folder-unwritable',
  'run-folder-unreadable',
  'snapshot-unreadable',
  'release-unknown',
  SELF_CHECK_CAUSE,
  'not-eligible',
  'died',
  'outage',
  'rate-limited',
  'ambiguous-write',
  'credentials-lost',
  'permission-denied',
  'stale',
  'unrecognized',
  'provider-wait',
  AGENT_ERROR,
]);

export const GATE_REMOTE_UNREACHABLE = 'gate-remote-unreachable';

export const DIRECTOR_SIDE_PREFIXES: readonly string[] = Object.freeze([
  'prepare-failed',
  'base-unavailable',
  'ownership-unknown',
  'continue-refused',
  'gate-tool-fault',
  'defect:',
  'gate-failed: git',
  'gate-failed: gate-token:',
  'gate-failed: gate-output:',
  GATE_REMOTE_UNREACHABLE,
]);

export const RUNNER_FAULT_WORDS: readonly string[] = Object.freeze([
  'git-config-refused: main-clone:',
  'remote-refused-url:',
]);
export const RUNNER_FAULT_CLASS = 'runner-fault';

export function isRunnerFaultMessage(message: string): boolean {
  return RUNNER_FAULT_WORDS.some((word) => message.startsWith(word));
}

export function isRunnerFaultCause(cause: string | undefined): boolean {
  return (
    cause !== undefined && cause.startsWith('defect: ') && isRunnerFaultMessage(cause.slice(8))
  );
}

export const GATE_FAULT_PREFIX = 'gate-tool-fault';
export const GATE_FAULT_LIMIT = 2;

export function isGateFaultCause(cause: string | undefined): boolean {
  return cause?.startsWith(GATE_FAULT_PREFIX) === true;
}

export function isDirectorSideCause(cause: string | undefined): boolean {
  if (cause === undefined) return false;
  return (
    DIRECTOR_SIDE_CAUSES.includes(cause) ||
    DIRECTOR_SIDE_PREFIXES.some((prefix) => cause.startsWith(prefix))
  );
}

export const TRANSIENT_CAUSES: readonly string[] = Object.freeze([
  'outage',
  'rate-limited',
  'died',
  'session-lost',
  'stale',
  'provider-wait',
  AGENT_ERROR,
]);

export const ENVIRONMENT_PREFIX = 'environment:';

export const VENDOR_SCOPED_CAUSES: readonly string[] = Object.freeze([
  'provider-wait',
  AGENT_ERROR,
]);

export function isVendorScopedCause(cause: string | undefined): boolean {
  return cause !== undefined && VENDOR_SCOPED_CAUSES.includes(cause);
}

export const TRANSIENT_PREFIXES: readonly string[] = Object.freeze([
  'ownership-unknown',
  'continue-refused',
  ENVIRONMENT_PREFIX,
  GATE_REMOTE_UNREACHABLE,
]);

export function isTransientCause(cause: string | undefined): boolean {
  if (cause === undefined) return false;
  return (
    TRANSIENT_CAUSES.includes(cause) ||
    TRANSIENT_PREFIXES.some((prefix) => cause.startsWith(prefix))
  );
}

export interface FailureCounts {
  readonly model: number;
  readonly director: number;
  readonly directorCause: string | undefined;
}

export function countsOf(cooldown: Cooldown, window: FailureWindow): FailureCounts {
  const director = directorExpired(cooldown, window) ? undefined : cooldown.director;
  return {
    model: cooldown.failures,
    director: director?.count ?? 0,
    directorCause: director?.cause,
  };
}

export interface DirectorMoment {
  readonly now: number;
  readonly ms: number;
  readonly stage: string;
}

export function directorFailuresAfter(
  old: DirectorFailures | undefined,
  cause: string,
  moment: DirectorMoment,
): DirectorFailures {
  const kept = old !== undefined && directorKept(old, moment) ? old.count : 0;
  return { count: kept + 1, cause, at: isoOf(moment.now), stage: moment.stage };
}

function directorKept(old: DirectorFailures, moment: DirectorMoment): boolean {
  if (old.at === undefined) return false;
  const at = Date.parse(old.at);
  if (Number.isNaN(at) || moment.now - Math.min(at, moment.now) >= moment.ms) return false;
  return old.stage === undefined || old.stage === moment.stage;
}

export interface FailureWindow {
  readonly now: number;
  readonly ms: number;
  readonly skip?: boolean;
}

const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;

function failedAtOf(cooldown: Cooldown, now: number): number | undefined {
  if (cooldown.failedAt === undefined) return undefined;
  const at = Date.parse(cooldown.failedAt);
  return Number.isNaN(at) ? undefined : Math.min(at, now);
}

export function failureExpired(cooldown: Cooldown, window: FailureWindow): boolean {
  const at = failedAtOf(cooldown, window.now);
  return at === undefined || window.now - at >= window.ms;
}

export function directorExpired(cooldown: Cooldown, window: FailureWindow): boolean {
  const { director } = cooldown;
  if (director?.at === undefined) return true;
  const at = Date.parse(director.at);
  return Number.isNaN(at) || window.now - Math.min(at, window.now) >= window.ms;
}

function windowText(ms: number): string {
  return ms % HOUR_MS === 0
    ? `${String(ms / HOUR_MS)} hours`
    : `${String(Math.round(ms / MINUTE_MS))} minutes`;
}

function modelSkipWhy(cooldown: Cooldown, window: FailureWindow): string {
  const at = failedAtOf(cooldown, window.now) ?? window.now;
  return `failed ${String(cooldown.failures)} runs in ${windowText(window.ms)}, pickable again at ${new Date(at + window.ms).toISOString()}`;
}

export function skipWhyOf(cooldown: Cooldown, window: FailureWindow): string | undefined {
  if (window.skip === false) return undefined;
  const expired = failureExpired(cooldown, window);
  const counts = countsOf(expired ? { ...cooldown, failures: 0 } : cooldown, window);
  return counts.model >= FAILURES_BEFORE_SKIP ? modelSkipWhy(cooldown, window) : undefined;
}

export interface ClampTimes {
  readonly cooldownMs: number;
  readonly failureWindowMs: number;
}

function cappedAt(text: string, ceiling: number): string {
  const at = Date.parse(text);
  return Number.isNaN(at) || at <= ceiling ? text : isoOf(ceiling);
}

function clampedOf(cooldown: Cooldown, now: number, times: ClampTimes): Cooldown {
  const { director, failedAt } = cooldown;
  const until = cappedAt(cooldown.until, now + times.cooldownMs);
  const base: Cooldown = { ...cooldown, until };
  const stamped = failedAt === undefined ? base : { ...base, failedAt: cappedAt(failedAt, now) };
  const at = director?.at;
  return director === undefined || at === undefined
    ? stamped
    : { ...stamped, director: { ...director, at: cappedAt(at, now) } };
}

export function clampCooldowns(
  cooldowns: readonly Cooldown[],
  now: number,
  times: ClampTimes,
): readonly Cooldown[] {
  const window = { now, ms: times.failureWindowMs };
  return cooldowns
    .map((cooldown) => clampedOf(cooldown, now, times))
    .filter((cooldown) => {
      const live = Date.parse(cooldown.until) > now;
      const model = cooldown.failures > 0 && !failureExpired(cooldown, window);
      const director = (cooldown.director?.count ?? 0) > 0 && !directorExpired(cooldown, window);
      return live || model || director;
    });
}
