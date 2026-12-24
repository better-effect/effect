import {
  CAP_DRAIN_CAUSE,
  DIRECTOR_SIDE_CAUSES,
  DIRECTOR_SIDE_PREFIXES,
  ENVIRONMENT_PREFIX,
  STOP_CAUSE,
  TRANSIENT_CAUSES,
  TRANSIENT_PREFIXES,
} from './director-fault.ts';
import type { RunnerHoldCause } from './hold-record.ts';
import type { Outcome } from './model.ts';
import { traceClassOf } from './trace-class.ts';
import type { TraceClass } from './trace-class.ts';

export type RunEndClass = 'model' | 'environment' | 'person' | 'none';

function computedClasses(): readonly TraceClass[] {
  const causes = [
    ...DIRECTOR_SIDE_CAUSES,
    ...TRANSIENT_CAUSES,
    ...[...DIRECTOR_SIDE_PREFIXES, ...TRANSIENT_PREFIXES].map((prefix) => `${prefix}: x`),
  ];
  const classes: readonly TraceClass[] = [
    ...causes.map((cause) => traceClassOf('failed', cause)),
    traceClassOf('stopped', STOP_CAUSE),
    traceClassOf('stopped', CAP_DRAIN_CAUSE),
    traceClassOf('ownership-lost', undefined),
  ];
  return Object.freeze(classes.filter((each, at) => classes.indexOf(each) === at));
}

const UNCOUNTED: readonly TraceClass[] = Object.freeze(computedClasses());

export function uncountedClassesOf(): readonly TraceClass[] {
  return UNCOUNTED;
}

export function isUncountedCause(cause: string | undefined): boolean {
  return cause !== undefined && UNCOUNTED.includes(traceClassOf('failed', cause));
}

const UNRECOGNIZED = 'unrecognized';

function failedClassOf(cause: string | undefined): RunEndClass {
  if (cause === undefined || cause === 'permission-denied') return 'model';
  const unknownText = cause !== UNRECOGNIZED && traceClassOf('failed', cause) === UNRECOGNIZED;
  return isUncountedCause(cause) && !unknownText ? 'environment' : 'model';
}

export function runEndClassOf(outcome: Outcome, cause: string | undefined): RunEndClass {
  if (outcome === 'stopped') return 'person';
  if (outcome === 'blocked')
    return cause?.startsWith(ENVIRONMENT_PREFIX) === true ? 'environment' : 'none';
  return outcome === 'failed' ? failedClassOf(cause) : 'none';
}

const TRACKER_PREFIXES: readonly string[] = Object.freeze([
  'ownership-unknown',
  'snapshot-unreadable',
  'release-unknown',
]);
const GIT_PREFIXES: readonly string[] = Object.freeze([
  'base-unavailable',
  'gate-failed: git',
  'gate-remote-unreachable',
]);
const TOOL_PREFIXES: readonly string[] = Object.freeze(['gate-tool-fault', 'prepare-failed']);
const TRACKER_CAUSES: readonly string[] = Object.freeze(['outage', 'rate-limited', 'stale']);
const REMOTE_FAULT: Readonly<RegExp> = Object.freeze(
  /^gate-tool-fault: [a-z-]+: git (?:fetch|ls-remote)\b/u,
);

function startsAny(cause: string, prefixes: readonly string[]): boolean {
  return prefixes.some((prefix) => cause.startsWith(prefix));
}

export function environmentHoldCauseOf(cause: string): RunnerHoldCause {
  if (TRACKER_CAUSES.includes(cause) || startsAny(cause, TRACKER_PREFIXES)) return 'tracker-down';
  if (cause === 'worktree-add-failed' || startsAny(cause, GIT_PREFIXES)) return 'git-remote-down';
  if (REMOTE_FAULT.test(cause)) return 'git-remote-down';
  return startsAny(cause, TOOL_PREFIXES) ? 'gate-tools' : 'environment';
}
