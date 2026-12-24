import type { Clock } from '@better-effect/kernel';

export const LOAD_FACTOR = 1.25;
export const LOAD_MAX_WAIT_MS = 600_000;

export interface LoadGateInput {
  readonly load: () => number;
  readonly cores: number;
  readonly clock: Clock;
}

export function loadGate(input: LoadGateInput): () => boolean {
  let busySince: number | undefined;
  return (): boolean => {
    const reading = input.load();
    if (!(reading > LOAD_FACTOR * input.cores)) {
      busySince = undefined;
      return false;
    }
    const now = input.clock.now();
    busySince ??= now;
    if (now - busySince < LOAD_MAX_WAIT_MS) return true;
    busySince = undefined;
    return false;
  };
}
