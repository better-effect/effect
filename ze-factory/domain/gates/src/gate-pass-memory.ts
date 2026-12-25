import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { GateFinding } from '@better-effect/zf-model';
import { withPass } from './gate-pass.ts';
import type { GatePass, PassKey } from './gate-pass.ts';

export const MAX_FAILED_RUNS = 50;

export interface GateFailure {
  readonly runID: string;
  readonly head: string;
  readonly base: string;
  readonly expectedRedFailures: boolean;
  readonly gate: string;
  readonly findings: readonly GateFinding[];
  readonly at: string;
  readonly key?: PassKey;
  readonly confirmed?: true;
  readonly tasks?: readonly string[];
}

export interface GatePassStore {
  readonly read: () => Op<readonly GatePass[]>;
  readonly save: (pass: GatePass, now: number) => Op<void>;
  readonly lastFailure: (runID: string) => Op<GateFailure | undefined>;
  readonly saveFailure: (failure: GateFailure) => Op<void>;
}

export function memoryPassStore(): GatePassStore {
  let passes: readonly GatePass[] = [];
  let failures: readonly GateFailure[] = [];
  return {
    read: () => op('gate-pass-read')(async () => Promise.resolve(passes)),
    save: (pass, now) =>
      op('gate-pass-save')(async () => {
        passes = withPass(passes, pass, now);
        return Promise.resolve();
      }),
    lastFailure: (runID) =>
      op('gate-failure-read')(async () =>
        Promise.resolve(failures.find((failure) => failure.runID === runID)),
      ),
    saveFailure: (failure) =>
      op('gate-failure-save')(async () => {
        const others = failures.filter((held) => held.runID !== failure.runID);
        failures = [...others, failure].slice(-MAX_FAILED_RUNS);
        return Promise.resolve();
      }),
  };
}
