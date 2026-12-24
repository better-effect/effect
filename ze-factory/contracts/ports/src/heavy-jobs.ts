import type { Op } from '@better-effect/kernel';
import type { ExecError } from '@better-effect/zf-model';
import type { Exec, ExecInput, ExecOutput } from './exec.ts';

export interface HeavyJobRun {
  readonly runId: string;
  readonly runDir: string;
}
export interface HeavyJobOwner extends HeavyJobRun {
  readonly slot: string;
  readonly kind: 'gate' | 'prepare';
}
export interface AdoptInput {
  readonly root: string;
  readonly runs: readonly HeavyJobRun[];
}
export interface AdoptReport {
  readonly finished: number;
  readonly adopted: number;
  readonly stale: number;
  readonly ended: number;
}
export interface RunningJob {
  readonly slot: string;
  readonly gate?: string;
}
export interface HeavyJobs {
  readonly adoptJobs: (input: AdoptInput) => Op<AdoptReport>;
  readonly execFor: (owner: HeavyJobOwner) => Exec;
  readonly collect: (
    owner: HeavyJobOwner,
    input: ExecInput,
  ) => Op<ExecOutput | undefined, ExecError>;
  readonly running: () => readonly RunningJob[];
  readonly keepChildren: () => void;
  readonly close: () => Op<void>;
}
