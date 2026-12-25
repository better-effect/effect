import { performance } from 'node:perf_hooks';
import { every } from '@better-effect/zf-ports';
import type { LagHost } from '../loop-lag.ts';

export const LAG_HOST: LagHost = Object.freeze({
  now: () => performance.now(),
  wall: () => Date.now(),
  activeMs: () => performance.eventLoopUtilization().active,
  every,
});
