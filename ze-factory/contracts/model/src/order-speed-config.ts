import type { HarnessID } from './model.ts';

export interface OrderSpeedConfig {
  readonly nextQuestionCacheMs: number;
  readonly upfrontScratch: boolean;
  readonly nextQuestionWaitMs?: number;
  readonly lazyRoomHarnesses?: readonly HarnessID[];
  readonly prepareSteps?: Readonly<Record<string, readonly string[]>>;
  readonly parallelRuns?: boolean;
  readonly requestSteps?: readonly string[];
  readonly keepUntouchedBuild?: boolean;
}

export const DEFAULT_ORDER_SPEED: OrderSpeedConfig = Object.freeze({
  nextQuestionCacheMs: 0,
  upfrontScratch: true,
});
