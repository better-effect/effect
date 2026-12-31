import path from 'node:path';
import { recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { HOME_FILES } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import { listFolder, removePathOf, renamePath, sizeOf } from './airlocks/files-io.ts';
import { guardIsStale, TAKE_GUARD_SUFFIX } from './stale-take.ts';

export const EVENTS_ROTATE_BYTES = 52_428_800;
export const EVENTS_ROTATED_FILE = 'events.1.jsonl';
export const EVENTS_KEEP = 5;
export const EVENTS_KEEP_MAX = 50;

export function eventsFileOf(index: number): string {
  return index === 0 ? HOME_FILES.events : `events.${String(index)}.jsonl`;
}

const TEMP_NAME: Readonly<RegExp> = Object.freeze(
  /^(?:state\.json|answer\.json|stop|director\.lock)\.tmp-(\d+)-[0-9a-f]+$/u,
);

export interface TidyInput {
  readonly home: string;
  readonly isAlive: (pid: number) => boolean;
  readonly startOf?: (pid: number) => string | undefined;
  readonly rotateBytes: number;
  readonly keep?: number;
}

function deadTempFiles(names: readonly string[], isAlive: (pid: number) => boolean): string[] {
  return names.filter((name) => {
    const pid = Number(TEMP_NAME.exec(name)?.[1]);
    return Number.isSafeInteger(pid) && !isAlive(pid);
  });
}

function quiet(source: Op<void, StateError>): Op<void> {
  return recover(source, { StateError: (): undefined => undefined });
}

export function rotateEvents(home: string, keep: number): Op<void> {
  return op('rotate-events')(async (ctx) => {
    for (let index = Math.max(1, keep) - 1; index >= 0; index -= 1) {
      await ctx.use(
        quiet(
          renamePath(
            path.join(home, eventsFileOf(index)),
            path.join(home, eventsFileOf(index + 1)),
          ),
        ),
      );
    }
  });
}

function staleGuard(file: string, input: TidyInput): Op<boolean> {
  return recover(guardIsStale(file, input.isAlive, input.startOf), {
    StateError: (): boolean => false,
  });
}

export function tidyHome(input: TidyInput): Op<void> {
  return op('tidy-home')(async (ctx) => {
    const names = await ctx.use(
      recover(listFolder(input.home), { StateError: (): readonly string[] => [] }),
    );
    for (const name of deadTempFiles(names, input.isAlive)) {
      await ctx.use(quiet(removePathOf(path.join(input.home, name), false)));
    }
    for (const name of names.filter((entry) => entry.endsWith(TAKE_GUARD_SUFFIX))) {
      const guard = path.join(input.home, name);
      if (await ctx.use(staleGuard(guard, input))) await ctx.use(quiet(removePathOf(guard, false)));
    }
    const events = path.join(input.home, HOME_FILES.events);
    const size = await ctx.use(
      recover(sizeOf(events), { StateError: (): number | undefined => undefined }),
    );
    if (size !== undefined && size > input.rotateBytes) {
      await ctx.use(rotateEvents(input.home, input.keep ?? EVENTS_KEEP));
    }
  });
}
