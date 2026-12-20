import type { Op } from '@better-effect/kernel';
import type { SetupError } from './errors.ts';
import type { Setup } from './setup-context.ts';

export interface OtelTarget {
  readonly id: string;
  readonly displayName: string;
  readonly detect: (setup: Setup) => Op<boolean>;
  readonly check: (setup: Setup) => Op<void, SetupError>;
  readonly enable: (setup: Setup) => Op<void, SetupError>;
  readonly disable: (setup: Setup) => Op<void, SetupError>;
}
