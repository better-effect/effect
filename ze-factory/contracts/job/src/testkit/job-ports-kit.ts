import { fakeClock, ok } from '@better-effect/kernel';
import type { FakeClock } from '@better-effect/kernel';
import { LEASE_MS, isoOf, runIDOf } from '@better-effect/zf-model';
import type { DirectorConfig, Flags, JobName, JSONValue } from '@better-effect/zf-model';
import {
  SAMPLE_MAIN_CLONE,
  SAMPLE_REPOSITORY,
  SAMPLE_TIME,
  fakeGit,
  fakeLog,
  fakeTracker,
  sampleConfig,
  sampleFlags,
  sampleState,
} from '@better-effect/zf-testkit';
import type { FakeGit, FakeLog, FakeTracker, TrackerSeed } from '@better-effect/zf-testkit';
import type { JobPass, JobPassPorts } from '../contract.ts';
import { boardKit, kitBoard } from './job-board.ts';
import type { BoardKit } from './job-board.ts';

export const KIT_WORK_MS = LEASE_MS / 3;
const KIT_MINUTES = 10;

export interface KitOver {
  readonly job?: JobName;
  readonly issues?: TrackerSeed['issues'];
  readonly comments?: TrackerSeed['comments'];
  readonly config?: Partial<DirectorConfig>;
  readonly flags?: Partial<Flags>;
  readonly limitsText?: string;
  readonly rights?: readonly string[];
  readonly options?: JSONValue;
  readonly stored?: unknown;
}

export interface JobPortsKit {
  readonly ports: JobPassPorts;
  readonly pass: JobPass;
  readonly tracker: FakeTracker;
  readonly board: BoardKit;
  readonly git: FakeGit;
  readonly log: FakeLog;
  readonly clock: FakeClock;
  readonly stored: { value: unknown };
  readonly completed: Set<string>;
  readonly stall: { at: number | undefined };
}

export function jobPortsKit(over: KitOver = {}): JobPortsKit {
  const { job = 'lead', rights = [], issues, comments } = over;
  const clock = fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' });
  const tracker = fakeTracker(
    {
      repository: SAMPLE_REPOSITORY,
      login: 'octo',
      ...(issues === undefined ? {} : { issues }),
      ...(comments === undefined ? {} : { comments }),
    },
    clock,
  );
  const board = boardKit();
  const git = fakeGit();
  const log = fakeLog();
  const stored = { value: over.stored };
  const completed = new Set<string>();
  const stall: { at: number | undefined } = { at: undefined };
  const state = sampleState();
  const slot = `mbp-${job}`;
  const agentID = `${state.login}/${state.machine}/${slot}`;
  const ports: JobPassPorts = {
    tracker,
    board: kitBoard(board),
    git,
    clock,
    log,
    state: () => state,
    store: {
      read: () => async () => Promise.resolve(ok(stored.value)),
      write: (value) => async () => {
        stored.value = value;
        return Promise.resolve(ok(undefined));
      },
    },
    completed: (runID) => async () => Promise.resolve(ok(completed.has(runID))),
    signals: { stalledAt: () => stall.at },
    setup: {
      job,
      slot,
      agentId: agentID,
      mainClone: SAMPLE_MAIN_CLONE,
      repository: SAMPLE_REPOSITORY,
      login: state.login,
      machine: state.machine,
      everyMinutes: KIT_MINUTES,
      limitsText: over.limitsText ?? '',
      config: sampleConfig(over.config),
      flags: sampleFlags(over.flags),
      may: (right) => rights.includes(right),
      options: over.options,
    },
  };
  const pass: JobPass = {
    runId: runIDOf(agentID, SAMPLE_TIME),
    startedAt: SAMPLE_TIME,
    endsAt: isoOf(SAMPLE_TIME + LEASE_MS),
    mayGoOn: () => clock.now() - SAMPLE_TIME < KIT_WORK_MS,
  };
  return { ports, pass, tracker, board, git, log, clock, stored, completed, stall };
}
