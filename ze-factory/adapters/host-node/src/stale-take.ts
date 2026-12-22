import { recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError } from '@better-effect/zf-model';
import { createWithText, readTextFile, removePathOf } from './airlocks/files-io.ts';

export const TAKE_GUARD_SUFFIX = '.taking';

function pidOf(text: string | undefined): number | undefined {
  const pid = Number.parseInt(text?.trim() ?? '', 10);
  return Number.isSafeInteger(pid) && pid > 0 ? pid : undefined;
}

function underGuard(file: string, seen: string): Op<'free' | 'held', StateError> {
  return op<{ errors: StateError }>('take-stale-guarded')(async (ctx) => {
    const current = await ctx.use(
      recover(readTextFile(file), { StateError: (): undefined => undefined }),
    );
    if (current === undefined) return 'free';
    if (current !== seen) return 'held';
    await ctx.use(removePathOf(file, false));
    return 'free';
  });
}

export function takeStale(
  file: string,
  seen: string,
  pid: number,
  isAlive: (pid: number) => boolean,
): Op<'free' | 'held', StateError> {
  return op<{ errors: StateError }>('take-stale')(async (ctx) => {
    const guard = `${file}${TAKE_GUARD_SUFFIX}`;
    if (!(await ctx.use(createWithText(guard, String(pid), pid)))) {
      const holder = pidOf(await ctx.use(readTextFile(guard)));
      if (holder === undefined || !isAlive(holder)) await ctx.use(removePathOf(guard, false));
      return 'held';
    }
    try {
      return await ctx.use(underGuard(file, seen));
    } finally {
      await ctx.use(removePathOf(guard, false));
    }
  });
}
