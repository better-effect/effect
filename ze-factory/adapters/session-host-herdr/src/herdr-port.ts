import type { Op } from '@better-effect/kernel';
import type { CoreError } from '@better-effect/zf-model';
import type { SessionHost } from '@better-effect/zf-session-host-contract';

export interface CoreContract {
  readonly methods: readonly string[];
  readonly generation: number | undefined;
  readonly doc: unknown;
}

export interface HerdrPort extends SessionHost {
  contract: () => Op<CoreContract, CoreError>;
}
