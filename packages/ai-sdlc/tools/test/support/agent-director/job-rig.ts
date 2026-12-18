import { ok, panic } from '@better-effect/kernel';
import type { FakeClock, Op } from '@better-effect/kernel';
import { fakeClock } from '@better-effect/kernel';
import type { TrackerComment } from '../../../agent-director/src/documents.ts';
import { leaseMemory } from '../../../agent-director/src/job-lease.ts';
import type { LeaseMemory, LeasePorts, LeaseSelf } from '../../../agent-director/src/job-lease.ts';
import { jobLeaseLine } from '../../../agent-director/src/markers.ts';
import { isoOf, leaseUntilOf } from '../../../agent-director/src/model.ts';
import type { DirectorState, JobName, SlotRecord } from '../../../agent-director/src/model.ts';
import type { TrackerPort } from '../../../agent-director/src/ports.ts';
import { stateCell } from '../../../agent-director/src/state-cell.ts';
import type { StateCell } from '../../../agent-director/src/state-cell.ts';
import { fakeFiles } from './fake-files.ts';
import type { FakeFiles } from './fake-files.ts';
import { fakeGit } from './fake-git.ts';
import type { FakeGit } from './fake-git.ts';
import { fakeLog } from './fake-runtime.ts';
import type { FakeLog } from './fake-runtime.ts';
import { fakeTracker } from './fake-tracker.ts';
import type { FakeTracker } from './fake-tracker.ts';
import {
  SAMPLE_MODEL,
  SAMPLE_REPOSITORY,
  SAMPLE_SHA,
  SAMPLE_SWEEP_LOG,
  SAMPLE_TIME,
  sampleSlot,
  sampleState,
} from './fixtures.ts';

export const LEASE_REF = (job: JobName): string => `claim/job-${job}`;

export interface JobWorld {
  readonly clock: FakeClock;
  readonly tracker: FakeTracker;
  openLog: { number: number } | undefined;
}

export interface JobNode {
  readonly world: JobWorld;
  readonly slot: SlotRecord;
  readonly self: LeaseSelf;
  readonly cell: StateCell;
  readonly files: FakeFiles;
  readonly git: FakeGit;
  readonly log: FakeLog;
  readonly memory: LeaseMemory;
  readonly ports: LeasePorts;
  readonly tracker: TrackerPort;
}

export function jobWorld(over: { readonly now?: number } = {}): JobWorld {
  const clock = fakeClock({ now: over.now ?? SAMPLE_TIME, sleep: 'virtual' });
  const tracker = fakeTracker(
    { repository: SAMPLE_REPOSITORY, login: 'octo', sweepLog: SAMPLE_SWEEP_LOG },
    clock,
  );
  return { clock, tracker, openLog: { number: SAMPLE_SWEEP_LOG } };
}

export function jobSlot(
  job: JobName,
  machine = 'mbp',
  patch: Partial<SlotRecord> = {},
): SlotRecord {
  const slot = `${machine}-${job}`;
  return sampleSlot({
    slot,
    agentId: `octo/${machine}/${slot}`,
    role: job,
    vendor: 'claude',
    model: SAMPLE_MODEL,
    herdr: { workspaceId: `ws-${slot}`, paneId: `pane-${slot}` },
    session: {
      state: 'cleared',
      sessionRef: 'session-1',
      clearedAt: null,
      startedIn: 'server-1',
      lastTryAt: null,
    },
    ...patch,
  });
}

export function jobNode(
  world: JobWorld,
  slot: SlotRecord,
  over: { readonly state?: Partial<DirectorState> } = {},
): JobNode {
  const state = sampleState({ slots: [slot], machine: 'mbp', ...over.state });
  const files = fakeFiles({ state });
  const cell = stateCell(files.state, state);
  const git = fakeGit({ remote: { main: SAMPLE_SHA } });
  const log = fakeLog();
  const tracker: TrackerPort = {
    ...world.tracker,
    sweepLog: () => async () => Promise.resolve(ok(world.openLog)),
  };
  const self: LeaseSelf = {
    slot: slot.slot,
    job: slot.role === 'worker' ? 'sweep' : slot.role,
    agentId: slot.agentId,
    model: slot.model,
    vendor: slot.vendor,
  };
  const ports: LeasePorts = { state: cell, tracker, git, clock: world.clock, log };
  return { world, slot, self, cell, files, git, log, memory: leaseMemory(), ports, tracker };
}

export function leaseComment(input: {
  readonly id: number;
  readonly job: JobName;
  readonly holder: string;
  readonly vendor?: string;
  readonly leaseUntil: string;
  readonly createdAt?: string;
  readonly updatedAt?: string;
  readonly author?: string;
  readonly run?: string;
}): TrackerComment {
  const created = input.createdAt ?? isoOf(SAMPLE_TIME);
  return {
    id: input.id,
    url: `https://github.com/${SAMPLE_REPOSITORY}/issues/${String(SAMPLE_SWEEP_LOG)}#issuecomment-${String(input.id)}`,
    author: input.author ?? input.holder.split('/')[0] ?? 'octo',
    createdAt: created,
    updatedAt: input.updatedAt ?? created,
    body: jobLeaseLine({
      job: input.job,
      holder: input.holder,
      model: SAMPLE_MODEL,
      vendor: input.vendor ?? 'claude',
      leaseUntil: input.leaseUntil,
      run: input.run,
    }),
  };
}

export function seedLease(
  world: JobWorld,
  input: Parameters<typeof leaseComment>[0],
  issue: number = SAMPLE_SWEEP_LOG,
): void {
  world.tracker.addComment(issue, leaseComment(input));
}

export function inMinutes(minutes: number, from: number = SAMPLE_TIME): string {
  return leaseUntilOf(from, minutes * 60_000);
}

export async function value<A, E>(source: Op<A, E>): Promise<A> {
  const done = await source({});
  if (done.kind !== 'ok') return panic(new Error(`the op did not return: ${done.kind}`));
  return done.value;
}
