import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { BootInput } from './session-boot.ts';
import type { SessionDeps } from './session-kit.ts';

export const BARE_FOUND_EVENT = 'bare-discovery';
export const BARE_FAILED_EVENT = 'bare-discovery-failed';

export function bareWords(deps: SessionDeps, input: BootInput): Op<readonly string[]> {
  return op('start-bare-discovery')(async (ctx): Promise<readonly string[]> => {
    const discover = deps.harnessOf(input.harness)?.session.bare.discover;
    if (discover === undefined) return [];
    const found = await ctx.use(
      discover({ model: input.model, slot: input.slot, place: input.place }),
    );
    if (found.failed !== undefined) {
      deps.log.event({
        slot: input.slot,
        event: BARE_FAILED_EVENT,
        detail: { harness: input.harness, why: found.failed },
      });
      return [];
    }
    deps.log.event({
      slot: input.slot,
      event: BARE_FOUND_EVENT,
      detail: { harness: input.harness, ...found.counts },
    });
    return found.words;
  });
}
