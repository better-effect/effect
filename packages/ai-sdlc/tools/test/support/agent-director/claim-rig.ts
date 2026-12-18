import { fakeClock } from '@better-effect/kernel';
import type { FakeClock } from '@better-effect/kernel';
import type { ClaimPorts } from '../../../agent-director/src/claim-io.ts';
import type {
  IssueSnapshot,
  PullSnapshot,
  TrackerComment,
} from '../../../agent-director/src/documents.ts';
import type { SlotWorker } from '../../../agent-director/src/eligibility.ts';
import { claimLine } from '../../../agent-director/src/markers.ts';
import type { DirectorState } from '../../../agent-director/src/model.ts';
import { stateCell } from '../../../agent-director/src/state-cell.ts';
import type { StateCell } from '../../../agent-director/src/state-cell.ts';
import { DEFAULT_RETRY } from '../../../agent-director/src/limits.ts';
import { fakeFiles } from './fake-files.ts';
import type { FakeFiles } from './fake-files.ts';
import { fakeGit } from './fake-git.ts';
import type { FakeGit } from './fake-git.ts';
import { fakeHerdr } from './fake-herdr.ts';
import type { FakeHerdr } from './fake-herdr.ts';
import { fakeLog } from './fake-runtime.ts';
import type { FakeLog } from './fake-runtime.ts';
import { fakeTracker } from './fake-tracker.ts';
import type { FakeTracker, TrackerSeed } from './fake-tracker.ts';
import {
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
} from './fixtures.ts';

export const WORKER: SlotWorker = Object.freeze({
  agentId: SAMPLE_AGENT,
  model: SAMPLE_MODEL,
  vendor: 'claude',
});
export const OTHER_AGENT = 'octo/mbp/mbp-worker-2';
export const OTHER_RUN = `${OTHER_AGENT}@20261218T083000Z`;
export const LIVE_LEASE = '2026-12-18T10:30:00Z';
export const EXPIRED_LEASE = '2026-12-18T09:00:00Z';

export interface Rig {
  readonly clock: FakeClock;
  readonly tracker: FakeTracker;
  readonly git: FakeGit;
  readonly files: FakeFiles;
  readonly herdr: FakeHerdr;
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
    },
    clock,
  );
  const git = fakeGit({ remote: seed.remote ?? { main: SAMPLE_SHA } });
  const files = fakeFiles({ state });
  const herdr = fakeHerdr();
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
    waitMs: 0,
  };
  return { clock, tracker, git, files, herdr, log, cell, ports };
}

export function comment(
  id: number,
  createdAt: string,
  body: string,
  author = 'octo',
): TrackerComment {
  return {
    id,
    url: `https://github.com/${SAMPLE_REPOSITORY}/issues/7#issuecomment-${String(id)}`,
    author,
    createdAt,
    updatedAt: createdAt,
    body,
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
