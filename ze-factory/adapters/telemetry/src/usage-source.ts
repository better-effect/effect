import type { Op } from '@better-effect/kernel';
import type { SessionEvent } from './model.ts';

export type UsageSource = (since: number) => Op<readonly SessionEvent[]>;
