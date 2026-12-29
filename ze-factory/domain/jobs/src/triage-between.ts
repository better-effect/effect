import { notImplemented } from '@better-effect/kernel';
import type { BetweenPasses } from '@better-effect/zf-job-contract';

export const UNBLOCK_RETRY_MS = 300_000;

export const unblockBetween: () => BetweenPasses = notImplemented;
