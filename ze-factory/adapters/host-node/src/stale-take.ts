import { randomBytes } from 'node:crypto';
import { map, recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError } from '@better-effect/zf-model';
import { linkBack, readTextFile, removePathOf, renamePath } from './airlocks/files-io.ts';

const TOKEN_BYTES = 8;

export interface TakeHooks {
  readonly afterMove?: () => void;
}

export function takeStale(
  file: string,
  seen: string,
  pid: number,
  hooks: TakeHooks = {},
): Op<'free' | 'held', StateError> {
  return op<{ errors: StateError }>('take-stale')(async (ctx) => {
    const aside = `${file}.${String(pid)}.${randomBytes(TOKEN_BYTES).toString('hex')}.stale`;
    const moved = await ctx.use(
      recover(
        map(renamePath(file, aside), (): boolean => true),
        { StateError: (): boolean => false },
      ),
    );
    if (!moved) return 'held';
    hooks.afterMove?.();
    const text = await ctx.use(recover(readTextFile(aside), { StateError: (): string => '' }));
    if (text === seen) {
      await ctx.use(removePathOf(aside, false));
      return 'free';
    }
    if (text !== undefined && text !== '') await ctx.use(linkBack(aside, file));
    await ctx.use(removePathOf(aside, false));
    return 'held';
  });
}
