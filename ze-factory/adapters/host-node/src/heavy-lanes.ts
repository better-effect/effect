import path from 'node:path';
import { recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Clock, Op } from '@better-effect/kernel';
import { isNumber, propertyOf } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import type { StateError } from '@better-effect/zf-model';
import type { HeavyLanes, LaneHolder, LaneTaken } from '@better-effect/zf-ports';
import { createWithText, makeFolder, readTextFile, removePathOf } from './airlocks/files-io.ts';

export const LANE_FOLDER_MODE = 0o700;
export const LANE_STALE_MS = 10_800_000;
const JSON_INDENT = 2;

export interface FileLanesInput {
  readonly folder: string;
  readonly width: number;
  readonly pid: number;
  readonly isAlive: (pid: number) => boolean;
  readonly clock: Clock;
  readonly staleMs: number;
}

interface LaneFacts {
  readonly pid: number;
  readonly since: number;
}

function factsOf(text: string): LaneFacts | undefined {
  const parsed = parseJson(text);
  if (parsed.kind !== 'ok') return undefined;
  const pid = propertyOf(parsed.value, 'pid', isNumber);
  const since = propertyOf(parsed.value, 'since', isNumber);
  if (pid === undefined || since === undefined) return undefined;
  return Number.isSafeInteger(pid) && pid > 0 ? { pid, since } : undefined;
}

function unreadable(source: Op<string | undefined, StateError>): Op<string | undefined> {
  return recover(source, { StateError: (): string => '' });
}

export function fileLanes(input: FileLanesInput): HeavyLanes {
  const fileOf = (lane: number): string => path.join(input.folder, `lane-${String(lane)}.json`);

  const stale = (text: string): boolean => {
    const facts = factsOf(text);
    return (
      facts === undefined ||
      !input.isAlive(facts.pid) ||
      input.clock.now() - facts.since > input.staleMs
    );
  };

  const removeIfOwn = (file: string): Op<void, StateError> =>
    op<{ errors: StateError }>('lane-release')(async (ctx) => {
      const text = await ctx.use(readTextFile(file));
      if (text !== undefined && factsOf(text)?.pid === input.pid) {
        await ctx.use(removePathOf(file, false));
      }
    });

  const releaseOf = (file: string): Op<void> =>
    recover(removeIfOwn(file), { StateError: (): undefined => undefined });

  const takenOf = (lane: number): LaneTaken => ({ lane, release: () => releaseOf(fileOf(lane)) });

  const takeLane = (lane: number, text: string): Op<LaneTaken | undefined, StateError> =>
    op<{ errors: StateError }>('lane-take')(async (ctx) => {
      const file = fileOf(lane);
      if (await ctx.use(createWithText(file, text, input.pid))) return takenOf(lane);
      const seen = await ctx.use(unreadable(readTextFile(file)));
      if (seen !== undefined && !stale(seen)) return undefined;
      const again = await ctx.use(unreadable(readTextFile(file)));
      if (again === seen) await ctx.use(removePathOf(file, false));
      return (await ctx.use(createWithText(file, text, input.pid))) ? takenOf(lane) : undefined;
    });

  return {
    take: (holder: LaneHolder) =>
      op<{ errors: StateError }>('lanes-take')(async (ctx) => {
        await ctx.use(makeFolder(input.folder, LANE_FOLDER_MODE));
        const text = `${JSON.stringify({ ...holder, pid: input.pid }, null, JSON_INDENT)}\n`;
        for (let lane = 0; lane < input.width; lane += 1) {
          const taken = await ctx.use(takeLane(lane, text));
          if (taken !== undefined) return taken;
        }
        return undefined;
      }),
  };
}
