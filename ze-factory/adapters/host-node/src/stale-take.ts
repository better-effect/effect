import { recover } from '@better-effect/core';
import { DEFAULT_CLOCK, op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { StateError } from '@better-effect/zf-model';
import { createWithText, modifiedAtOf, readTextFile, removePathOf } from './airlocks/files-io.ts';
import { lockTextOf, pidOf, sameProcess } from './pid-text.ts';

export const TAKE_GUARD_SUFFIX = '.taking';
export const TAKE_GUARD_MAX_AGE_MS = 30_000;

type StartOf = (pid: number) => string | undefined;

const NO_START: StartOf = () => undefined;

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

export function guardIsStale(
  guard: string,
  isAlive: (pid: number) => boolean,
  startOf: StartOf = NO_START,
): Op<boolean, StateError> {
  return op<{ errors: StateError }>('take-guard-stale')(async (ctx) => {
    const text = await ctx.use(readTextFile(guard));
    const holder = pidOf(text);
    if (holder === undefined || !isAlive(holder) || !sameProcess(text, startOf)) return true;
    const changed = await ctx.use(
      recover(modifiedAtOf(guard), { StateError: (): undefined => undefined }),
    );
    return changed !== undefined && DEFAULT_CLOCK.now() - changed > TAKE_GUARD_MAX_AGE_MS;
  });
}

export function takeStale(
  file: string,
  seen: string,
  pid: number,
  isAlive: (pid: number) => boolean,
  startOf: StartOf = NO_START,
): Op<'free' | 'held', StateError> {
  return op<{ errors: StateError }>('take-stale')(async (ctx) => {
    const guard = `${file}${TAKE_GUARD_SUFFIX}`;
    if (!(await ctx.use(createWithText(guard, lockTextOf(pid, startOf(pid)), pid)))) {
      if (await ctx.use(guardIsStale(guard, isAlive, startOf))) {
        await ctx.use(removePathOf(guard, false));
      }
      return 'held';
    }
    try {
      return await ctx.use(underGuard(file, seen));
    } finally {
      await ctx.use(removePathOf(guard, false));
    }
  });
}
