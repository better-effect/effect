import path from 'node:path';
import { recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { HOME_FILES } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import { listFolder, removePathOf, renamePath, sizeOf } from './airlocks/files-io.ts';

export const EVENTS_ROTATE_BYTES = 52_428_800;
export const EVENTS_ROTATED_FILE = 'events.1.jsonl';

const TEMP_NAME: Readonly<RegExp> = Object.freeze(
  /^(?:state\.json|answer\.json|stop|director\.lock)\.tmp-(\d+)-[0-9a-f]+$/u,
);

export interface TidyInput {
  readonly home: string;
  readonly isAlive: (pid: number) => boolean;
  readonly rotateBytes: number;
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

export function tidyHome(input: TidyInput): Op<void> {
  return op('tidy-home')(async (ctx) => {
    const names = await ctx.use(
      recover(listFolder(input.home), { StateError: (): readonly string[] => [] }),
    );
    for (const name of deadTempFiles(names, input.isAlive)) {
      await ctx.use(quiet(removePathOf(path.join(input.home, name), false)));
    }
    const events = path.join(input.home, HOME_FILES.events);
    const size = await ctx.use(
      recover(sizeOf(events), { StateError: (): number | undefined => undefined }),
    );
    if (size !== undefined && size > input.rotateBytes) {
      const rotated = path.join(input.home, EVENTS_ROTATED_FILE);
      await ctx.use(quiet(renamePath(events, rotated)));
    }
  });
}
