import { randomBytes } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { every } from '@better-effect/zf-ports';
import type { Ticker } from '@better-effect/zf-ports';

export interface TracingHost {
  readonly now: () => number;
  readonly tick: () => number;
  readonly seed: () => string;
  readonly every: Ticker;
}

const SEED_BYTES = 8;

export const TRACING_HOST: TracingHost = Object.freeze({
  now: () => Date.now(),
  tick: () => performance.now(),
  seed: () => randomBytes(SEED_BYTES).toString('hex'),
  every,
});
