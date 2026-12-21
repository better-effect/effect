import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { withPass } from './gate-pass.ts';
import type { GatePass } from './gate-pass.ts';

export interface GatePassStore {
  readonly read: () => Op<readonly GatePass[]>;
  readonly save: (pass: GatePass, now: number) => Op<void>;
}

export function memoryPassStore(): GatePassStore {
  let passes: readonly GatePass[] = [];
  return {
    read: () => op('gate-pass-read')(async () => Promise.resolve(passes)),
    save: (pass, now) =>
      op('gate-pass-save')(async () => {
        passes = withPass(passes, pass, now);
        return Promise.resolve();
      }),
  };
}
