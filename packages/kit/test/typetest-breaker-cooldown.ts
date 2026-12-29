import type { Op } from '@better-effect/core';
import * as schedule from '@better-effect/schedule';
import * as kit from '@better-effect/kit/schedule';

declare const work: Op<number, never, object>;
schedule.breaker({ failureThreshold: 2, cooldown: 1200, halfOpenTrials: 1 })(work);
kit.breaker({ failureThreshold: 2, cooldown: 1200, halfOpenTrials: 1 })(work);
export const directDefault: 30000 = schedule.BREAKER_DEFAULTS.cooldown;
export const kitDefault: 30000 = kit.BREAKER_DEFAULTS.cooldown;
// @ts-expect-error -- only the cooldown field sets the duration
schedule.breaker({ failureThreshold: 2, open: 1200, halfOpenTrials: 1 })(work);
// @ts-expect-error -- the kit has no old duration option
kit.breaker({ failureThreshold: 2, open: 1200, halfOpenTrials: 1 })(work);
// @ts-expect-error -- the old default key is gone
schedule.BREAKER_DEFAULTS.open;
// @ts-expect-error -- the kit has no old default key
kit.BREAKER_DEFAULTS.open;
