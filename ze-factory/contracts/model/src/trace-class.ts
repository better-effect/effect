import { FAILURE_CLASSES } from './constants.ts';
import {
  AGENT_ERROR,
  CAP_DRAIN_CAUSE,
  ENVIRONMENT_PREFIX,
  GATE_REMOTE_UNREACHABLE,
  isDirectorSideCause,
} from './director-fault.ts';
import { INFRA_PREFIX, isInfraCause } from './host-fault.ts';
import { CAP_STOP_CAUSE, isRunnerStopCause } from './stop-cause.ts';
import type { RunOutcome } from './model.ts';

export const PR_CAP_CAUSE = 'pr-cap';

export const TRACE_CLASSES = Object.freeze([
  ...FAILURE_CLASSES,
  'ownership-lost',
  'setup-named',
  'gate-refused',
  'model-result-invalid',
  'harness-exited',
  'session-stuck',
  'runner-fault',
  'environment',
  'lease-expired',
  'model-reported',
  'stopped-by-person',
  'cap-stop',
  'runner-stop',
  'needs-person',
  'none',
] as const);

export type TraceClass = (typeof TRACE_CLASSES)[number];

const BY_CAUSE: Readonly<Record<string, TraceClass>> = Object.freeze({
  'ownership-lost': 'ownership-lost',
  'lease-lost': 'ownership-lost',
  'stopped-by-a-person': 'stopped-by-person',
  'cap-drain-timeout': 'cap-stop',
  stopped: 'stopped-by-person',
  retired: 'stopped-by-person',
  'start-exited': 'harness-exited',
  died: 'harness-exited',
  'session-lost': 'harness-exited',
  [AGENT_ERROR]: 'harness-exited',
  'session-not-ready': 'harness-exited',
  'prompt-not-accepted': 'harness-exited',
  'prompt-not-delivered': 'harness-exited',
  'send-unverified': 'harness-exited',
  'unsafe-line': 'harness-exited',
  'hung-model': 'environment',
  'hung-tool': 'session-stuck',
  'silent-run': 'environment',
  'active-run': 'session-stuck',
  'unknown-state': 'environment',
  stuck: 'session-stuck',
  'pass-too-long': 'session-stuck',
  'start-needs-person': 'needs-person',
  'blocked-dialog': 'needs-person',
  'blocked-dialog-running': 'needs-person',
  'paused-too-often': 'needs-person',
  'result-invalid': 'model-result-invalid',
  'result-missing': 'model-result-invalid',
  'no-result': 'model-result-invalid',
  'bad-result': 'model-result-invalid',
  'too-many-input-rounds': 'model-result-invalid',
  'input-repeated': 'model-result-invalid',
  'effect-refused': 'model-result-invalid',
  'effect-refused-after-release': 'model-result-invalid',
  'session-pushed': 'model-result-invalid',
  'release-not-clean': 'model-result-invalid',
  'release-not-clean-after-push': 'model-result-invalid',
  'lease-unknown': 'lease-expired',
  'release-unknown': 'ambiguous-write',
  'not-eligible': 'stale',
  'item-changed': 'stale',
  resume: 'lease-expired',
  'already-closed': 'stale',
  'stand-on-main': 'runner-fault',
  'state-failed': 'runner-fault',
  'code-fault': 'runner-fault',
  'read-failed': 'outage',
  'provider-wait': 'outage',
});

interface PrefixRow {
  readonly prefix: string;
  readonly class: TraceClass;
}

const BY_PREFIX: readonly PrefixRow[] = Object.freeze([
  Object.freeze({ prefix: 'gate-failed: stopped-by-a-person', class: 'stopped-by-person' }),
  Object.freeze({ prefix: 'gate-failed: foreign-commits:', class: 'stale' }),
  Object.freeze({ prefix: 'ownership-unknown: ', class: 'lease-expired' }),
  Object.freeze({ prefix: 'pull-head-in-fork:', class: 'needs-person' }),
  Object.freeze({ prefix: ENVIRONMENT_PREFIX, class: 'environment' }),
  Object.freeze({ prefix: INFRA_PREFIX, class: 'environment' }),
  Object.freeze({ prefix: GATE_REMOTE_UNREACHABLE, class: 'environment' }),
]);

function isTraceClass(text: string): text is TraceClass {
  return TRACE_CLASSES.some((each) => each === text);
}

function causeClassOf(cause: string): TraceClass | undefined {
  if (Object.hasOwn(BY_CAUSE, cause)) return BY_CAUSE[cause];
  if (isTraceClass(cause) && cause !== 'none' && cause !== 'setup-named') return cause;
  const prefixed = BY_PREFIX.find((row) => cause.startsWith(row.prefix))?.class;
  if (prefixed !== undefined) return prefixed;
  if (isDirectorSideCause(cause) || cause.startsWith('runEffects ')) return 'runner-fault';
  return cause.startsWith('gate-failed: ') ? 'gate-refused' : undefined;
}

function namedClassOf(cause: string | undefined): TraceClass | undefined {
  if (cause === undefined) return undefined;
  const words = cause.toLowerCase().split(/[^a-z-]+/u);
  return FAILURE_CLASSES.find((each) => words.includes(each));
}

export type CauseSource = 'runner' | 'model';

function modelClassOf(outcome: RunOutcome, cause: string | undefined): TraceClass | undefined {
  if (cause === undefined || cause.trim() === '') return undefined;
  if (outcome === 'paused') return 'needs-person';
  if (cause.startsWith(ENVIRONMENT_PREFIX)) return 'environment';
  return outcome === 'failed' || outcome === 'blocked'
    ? (namedClassOf(cause) ?? 'model-reported')
    : undefined;
}

function stoppedClassOf(cause: string | undefined): TraceClass {
  if (isInfraCause(cause)) return 'environment';
  if (isRunnerStopCause(cause)) return 'runner-stop';
  const caps: readonly (string | undefined)[] = [CAP_DRAIN_CAUSE, CAP_STOP_CAUSE, PR_CAP_CAUSE];
  return caps.includes(cause) ? 'cap-stop' : 'stopped-by-person';
}

function fixedClassOf(outcome: RunOutcome, cause: string | undefined): TraceClass | undefined {
  if (outcome === 'completed' || outcome === 'handed-off') return 'none';
  if (outcome === 'ownership-lost') return 'ownership-lost';
  return outcome === 'stopped' ? stoppedClassOf(cause) : undefined;
}

function freeClassOf(outcome: RunOutcome, cause: string | undefined): TraceClass {
  const known = cause === undefined ? undefined : causeClassOf(cause);
  if (known !== undefined) return known;
  if (outcome === 'blocked' || outcome === 'paused') return 'needs-person';
  return namedClassOf(cause) ?? 'unrecognized';
}

export function traceClassOf(
  outcome: RunOutcome,
  cause: string | undefined,
  source: CauseSource = 'runner',
): TraceClass {
  return (
    fixedClassOf(outcome, cause) ??
    (source === 'model' ? modelClassOf(outcome, cause) : undefined) ??
    freeClassOf(outcome, cause)
  );
}
