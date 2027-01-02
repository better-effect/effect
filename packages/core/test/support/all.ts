import { op } from '../../../kernel/src/op.ts';
import type { Op } from '../../../kernel/src/types.ts';
import { throwNow } from '../../../kernel/test/support/ops.ts';
import { rejectionOf } from '../../../kernel/test/support/thrown-by.ts';

export interface LingerOptions {
  readonly cleanupMs?: number;
  readonly cleanupError?: unknown;
}

export function lingering(
  label: string,
  log: string[],
  reasons: unknown[],
  options: LingerOptions = {},
): Op<string> {
  return op('all-507')(async (ctx) => {
    const thrown = await rejectionOf(ctx.sleep(1_000_000));
    reasons.push(thrown);
    log.push(`abort ${label}`);
    if (options.cleanupMs !== undefined) {
      await ctx.sleep(options.cleanupMs, { signal: null });
    }
    if ('cleanupError' in options) {
      throwNow(options.cleanupError);
    }
    log.push(`clean ${label}`);
    return throwNow(thrown);
  });
}
