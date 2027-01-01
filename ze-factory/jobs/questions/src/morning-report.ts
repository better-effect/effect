import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { JobPass, JobPassPorts, JobFault } from '@better-effect/zf-job-contract';
import type { TrackerComment, BoardIssue, BoardPull } from '@better-effect/zf-model';
import type { DecisionsDone } from './decisions.ts';
import type { SweepLogs } from './silent-machines.ts';
import type { WaitFacts } from './waits.ts';
export const REPORT_HOUR_UTC = 5;
export interface Morning {
  readonly board: { readonly issues: readonly BoardIssue[]; readonly pulls: readonly BoardPull[] };
  readonly waits: readonly WaitFacts[];
  readonly decisions: DecisionsDone;
  readonly logs: SweepLogs | undefined;
  readonly pass: JobPass;
}
export const reportDue: (now: number, comments: readonly TrackerComment[]) => string | undefined =
  notImplemented;
export const sayMorning: (ports: JobPassPorts, input: Morning) => Op<boolean, JobFault> =
  notImplemented;
