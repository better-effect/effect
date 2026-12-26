import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { readOf } from '@better-effect/zf-model';
import type { Read, TrackerError } from '@better-effect/zf-model';

export function readTwice<Value>(source: Op<Value, TrackerError>): Op<Read<Value>> {
  return op('read-twice')(async (ctx) => {
    const first = await ctx.use(readOf(source));
    return first.ok ? first : ctx.use(readOf(source));
  });
}
