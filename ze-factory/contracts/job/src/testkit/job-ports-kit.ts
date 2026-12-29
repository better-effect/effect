import { notImplemented } from '@better-effect/kernel';
import type { FakeClock } from '@better-effect/kernel';
import type { DirectorConfig, Flags, JobName, JSONValue } from '@better-effect/zf-model';
import type { FakeGit, FakeLog, FakeTracker, TrackerSeed } from '@better-effect/zf-testkit';
import type { JobPass, JobPassPorts } from '../contract.ts';
import type { BoardKit } from './job-board.ts';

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

export const jobPortsKit: (over?: KitOver) => JobPortsKit = notImplemented;
