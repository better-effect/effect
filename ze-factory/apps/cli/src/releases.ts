import { run, settleSync } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { listenSignals } from '@better-effect/zf-host-node';

import { DEFAULT_RELEASE_DEADLINE_MS, timeout } from '@better-effect/core';
type Listener = ReturnType<typeof listenSignals>;
export interface Releases {
  readonly sync: (name: string, close: () => void) => void;
  readonly effect: (name: string, close: () => Op<void, unknown>) => void;
  readonly signals: (listener: Listener) => void;
  readonly stopped: () => boolean;
  readonly close: () => Promise<boolean>;
}

export function releases(warn: (line: string) => void): Releases {
  const pending: { readonly name: string; readonly release: () => Promise<boolean> }[] = [];
  let listener: Listener | undefined;
  const sync: Releases['sync'] = (name, close) => {
    pending.push({ name, release: async () => Promise.resolve(settleSync(close).kind === 'ok') });
  };
  return {
    sync,
    effect: (name, close) => {
      pending.push({
        name,
        release: async () => {
          const step = settleSync(close);
          return (
            step.kind === 'ok' &&
            (await run(timeout(step.value, DEFAULT_RELEASE_DEADLINE_MS))).kind === 'ok'
          );
        },
      });
    },
    signals: (signals) => {
      listener = signals;
      sync('signals', signals.close);
    },
    stopped: () => {
      const counts = listener?.counts();
      return counts !== undefined && (counts.sigint > 0 || counts.sigterm > 0);
    },
    close: async () => {
      let clean = true;
      for (const item of pending.splice(0).toReversed()) {
        if (!(await item.release())) {
          clean = false;
          settleSync(() => {
            warn(`contribute: could not release ${item.name}`);
          });
        }
      }
      return clean;
    },
  };
}
