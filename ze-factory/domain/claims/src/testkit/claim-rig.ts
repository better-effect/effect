import { fakeClock } from '@better-effect/kernel';
import type { FakeClock } from '@better-effect/kernel';
import type { ClaimPorts } from '../claim-io.ts';
import type {
  IssueSnapshot,
  PullSnapshot,
  TrackerComment,
  DirectorState,
} from '@better-effect/zf-model';
import type { SlotWorker } from '@better-effect/zf-eligibility';
import { claimLine, DEFAULT_RETRY } from '@better-effect/zf-process-rules';
import { stateCell } from '@better-effect/zf-state';
import type { StateCell } from '@better-effect/zf-state';
import {
  fakeFiles,
  fakeGit,
  fakeLog,
  fakeTracker,
  SAMPLE_AGENT,
  SAMPLE_ISO,
  SAMPLE_MODEL,
  SAMPLE_REPOSITORY,
  SAMPLE_SHA,
  SAMPLE_SLOT,
  SAMPLE_TIME,
  sampleIssue,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import type {
  FakeFiles,
  FakeGit,
  FakeLog,
  FakeTracker,
  TrackerSeed,
} from '@better-effect/zf-testkit';
import { fakeSessionHost } from '@better-effect/zf-testkit';
import type { FakeSessionHost } from '@better-effect/zf-testkit';

export const WORKER: SlotWorker = Object.freeze({
  agentId: SAMPLE_AGENT,
  model: SAMPLE_MODEL,
  vendor: 'claude',
});
export const OTHER_AGENT = 'octo/mbp/mbp-worker-2';
export const OTHER_RUN = `${OTHER_AGENT}@20261218T083000Z`;
export const LIVE_LEASE = '2026-12-18T10:30:00Z';
export const BEAT_AT = '2026-12-18T09:50:00Z';
export const EXPIRED_LEASE = '2026-12-18T09:00:00Z';

export interface Rig {
  readonly clock: FakeClock;
  readonly tracker: FakeTracker;
  readonly git: FakeGit;
  readonly files: FakeFiles;
  readonly core: FakeSessionHost;
  readonly log: FakeLog;
  readonly cell: StateCell;
  readonly ports: ClaimPorts;
}

export interface RigSeed {
  readonly issues?: readonly IssueSnapshot[];
  readonly pulls?: readonly PullSnapshot[];
  readonly comments?: Readonly<Record<number, readonly TrackerComment[]>>;
  readonly refs?: readonly string[];
  readonly state?: DirectorState;
  readonly remote?: Readonly<Record<string, string>>;
  readonly blockers?: TrackerSeed['blockers'];
  readonly pullLabels?: TrackerSeed['pullLabels'];
}

export function rig(seed: RigSeed = {}): Rig {
  const clock = fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' });
  const state = seed.state ?? sampleState({ slots: [sampleSlot()] });
  const tracker = fakeTracker(
    {
      repository: SAMPLE_REPOSITORY,
      login: 'octo',
      issues: seed.issues ?? [sampleIssue({ number: 7, labels: ['stage:red'] })],
      ...(seed.pulls === undefined ? {} : { pulls: seed.pulls }),
      ...(seed.comments === undefined ? {} : { comments: seed.comments }),
      ...(seed.refs === undefined ? {} : { refs: seed.refs }),
      ...(seed.blockers === undefined ? {} : { blockers: seed.blockers }),
      pullLabels: seed.pullLabels,
    },
    clock,
  );
  const git = fakeGit({ remote: seed.remote ?? { main: SAMPLE_SHA } });
  const files = fakeFiles({ state });
  const core = fakeSessionHost();
  const log = fakeLog();
  const cell = stateCell(files.state, state);
  const ports: ClaimPorts = {
    tracker,
    git,
    files: files.runs,
    clock,
    log,
    state: cell,
    retry: DEFAULT_RETRY,
    leaseMs: 1_800_000,
    waitOf: () => 0,
  };
  return { clock, tracker, git, files, core, log, cell, ports };
}

export function comment(
  id: number,
  createdAt: string,
  body: string,
  author = 'octo',
  updatedAt = createdAt,
): TrackerComment {
  return {
    id,
    url: `https://github.com/${SAMPLE_REPOSITORY}/issues/7#issuecomment-${String(id)}`,
    author,
    createdAt,
    updatedAt,
    body,
    trusted: true,
  };
}

export function claimBody(input: {
  readonly stage: string;
  readonly run: string | undefined;
  readonly leaseUntil: string;
  readonly worker?: string;
  readonly step?: string;
  readonly head?: string;
}): string {
  return claimLine({
    stage: input.stage,
    worker: input.worker ?? OTHER_AGENT,
    model: SAMPLE_MODEL,
    leaseUntil: input.leaseUntil,
    step: input.step ?? 'work',
    head: input.head,
    run: input.run ?? 'none',
  });
}

export const START_ISO = SAMPLE_ISO;
export { SAMPLE_SLOT };
