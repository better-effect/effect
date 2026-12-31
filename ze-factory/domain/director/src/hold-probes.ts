import { timeout } from '@better-effect/core';
import { TimeoutLimitError, op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  CHECK_LIMIT_MS,
  TrackerError,
  boundedEvidence,
  isUnsent,
  messageOf,
  valueOp,
} from '@better-effect/zf-model';
import type { HoldRecord } from '@better-effect/zf-model';
import type { DirectorFiles, GitPort, IssueTrackerPort } from '@better-effect/zf-ports';
import type { ProbeResult } from './steps.ts';

const GATED_STATES: readonly string[] = Object.freeze(['red', 'green', 'plan']);
const HOUR_MS = 3_600_000;
const UNKNOWN_CAUSE_WAIT_MS = 900_000;
const GIB = 2 ** 30;

export interface ProbePorts {
  readonly now: number;
  readonly tracker: Pick<IssueTrackerPort, 'login' | 'issue'>;
  readonly git: Pick<GitPort, 'remoteHead'>;
  readonly files: Pick<DirectorFiles, 'freeBytes'>;
  readonly startRefusal: ((state: string) => Op<string | undefined>) | undefined;
  readonly mainClone: string;
  readonly baseRef: string;
  readonly login: string;
  readonly sweepIssue: number;
  readonly minFreeGb: number;
}

type Probe = (ports: ProbePorts) => Op<ProbeResult>;

const PASSED: ProbeResult = Object.freeze({ kind: 'passed' });

function failed(evidence: string): ProbeResult {
  return { kind: 'failed', evidence: boundedEvidence(evidence) };
}

function unsentWait(error: unknown): number | undefined {
  if (!(error instanceof TrackerError) || !isUnsent(error)) return undefined;
  if (error.refused === 'local') return undefined;
  return error.retryAfterMs ?? UNKNOWN_CAUSE_WAIT_MS;
}

function reached<A, E>(
  now: number,
  work: Op<A, E>,
  verdict: (value: A) => string | undefined,
): Op<ProbeResult> {
  return op('hold-probe-reach')(async (ctx) => {
    const read = await ctx.use(settle(timeout(work, CHECK_LIMIT_MS)));
    if (read.kind === 'ok') {
      const why = verdict(read.value);
      return why === undefined ? PASSED : failed(why);
    }
    const wait = read.kind === 'failure' ? unsentWait(read.error) : undefined;
    if (wait !== undefined) return { kind: 'later', notBefore: now + wait };
    const late = read.kind === 'failure' && read.error instanceof TimeoutLimitError;
    return failed(late ? 'probe-late' : messageOf(read));
  });
}

function loginProbe(ports: ProbePorts): Op<ProbeResult> {
  return reached(ports.now, ports.tracker.login(), () => undefined);
}

function credentialsProbe(ports: ProbePorts): Op<ProbeResult> {
  return reached(ports.now, ports.tracker.login(), (login) =>
    login === ports.login ? undefined : 'the login of the token changed',
  );
}

function permissionProbe(ports: ProbePorts): Op<ProbeResult> {
  return reached(ports.now, ports.tracker.issue(ports.sweepIssue), () => undefined);
}

function remoteProbe(ports: ProbePorts): Op<ProbeResult> {
  return reached(ports.now, ports.git.remoteHead(ports.baseRef), () => undefined);
}

function startProbe(ports: ProbePorts): Op<ProbeResult> {
  const { startRefusal } = ports;
  if (startRefusal === undefined) return valueOp(PASSED);
  return op('hold-probe-gate-start')(async (ctx) => {
    for (const state of GATED_STATES) {
      const checked = await ctx.use(reached(ports.now, startRefusal(state), (found) => found));
      if (checked.kind !== 'passed') return checked;
    }
    return PASSED;
  });
}

function diskProbe(ports: ProbePorts): Op<ProbeResult> {
  return reached(ports.now, ports.files.freeBytes(ports.mainClone), (free) => {
    if (free === undefined) return 'the free space cannot be read';
    return free >= ports.minFreeGb * GIB ? undefined : `${String(Math.floor(free / GIB))} GB free`;
  });
}

function laterProbe(ports: ProbePorts): Op<ProbeResult> {
  return valueOp({ kind: 'later', notBefore: ports.now + HOUR_MS });
}

const PROBES: Readonly<Record<string, Probe>> = Object.freeze({
  'tracker-down': loginProbe,
  credentials: credentialsProbe,
  permission: permissionProbe,
  'git-remote-down': remoteProbe,
  'gate-tools': startProbe,
  'runner-fault': startProbe,
  'disk-low': diskProbe,
  'self-update': laterProbe,
  'base-move': laterProbe,
});

export function probeOf(record: Pick<HoldRecord, 'cause'>): Probe | undefined {
  return PROBES[record.cause];
}

export function runProbe(record: HoldRecord, ports: ProbePorts): Op<ProbeResult> {
  const probe = probeOf(record);
  return probe === undefined
    ? valueOp({ kind: 'later', notBefore: ports.now + UNKNOWN_CAUSE_WAIT_MS })
    : probe(ports);
}
