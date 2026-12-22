import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { map, recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Clock, Op } from '@better-effect/kernel';
import { isNumber, isString, propertyOf } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import type { StateError } from '@better-effect/zf-model';
import type { HeavyLanes, LaneGroup, LaneHolder, LaneTaken } from '@better-effect/zf-ports';
import {
  createWithText,
  makeFolder,
  readTextFile,
  removePathOf,
  renamePath,
  writeAtomicFile,
} from './airlocks/files-io.ts';

export const LANE_FOLDER_MODE = 0o700;
export const LANE_STALE_MS = 120_000;
export const LANE_FILE_NAMES: Readonly<Record<LaneGroup, string>> = Object.freeze({
  long: 'lane',
  short: 'short-lane',
});
const JSON_INDENT = 2;
const TOKEN_BYTES = 8;

export interface FileLanesInput {
  readonly folder: string;
  readonly width: number;
  readonly group?: LaneGroup;
  readonly pid: number;
  readonly isAlive: (pid: number) => boolean;
  readonly clock: Clock;
  readonly staleMs: number;
}

interface LaneFacts {
  readonly pid: number;
  readonly beat: number;
  readonly token: string;
}

function factsOf(text: string): LaneFacts | undefined {
  const parsed = parseJson(text);
  if (parsed.kind !== 'ok') return undefined;
  const pid = propertyOf(parsed.value, 'pid', isNumber);
  const beat = propertyOf(parsed.value, 'beat', isNumber);
  const token = propertyOf(parsed.value, 'token', isString);
  if (pid === undefined || beat === undefined || token === undefined) return undefined;
  return Number.isSafeInteger(pid) && pid > 0 ? { pid, beat, token } : undefined;
}

function unreadable(source: Op<string | undefined, StateError>): Op<string | undefined> {
  return recover(source, { StateError: (): string => '' });
}

function newToken(): string {
  return randomBytes(TOKEN_BYTES).toString('hex');
}

export function fileLanes(input: FileLanesInput): HeavyLanes {
  const fileOf = (lane: number): string =>
    path.join(input.folder, `${LANE_FILE_NAMES[input.group ?? 'long']}-${String(lane)}.json`);

  const stale = (text: string): boolean => {
    const facts = factsOf(text);
    return (
      facts === undefined ||
      !input.isAlive(facts.pid) ||
      input.clock.now() - facts.beat > input.staleMs
    );
  };

  const textOf = (holder: LaneHolder, token: string): string =>
    `${JSON.stringify({ ...holder, pid: input.pid, token, beat: input.clock.now() }, null, JSON_INDENT)}\n`;

  const removeIfOwn = (file: string, token: string): Op<void, StateError> =>
    op<{ errors: StateError }>('lane-release')(async (ctx) => {
      const text = await ctx.use(readTextFile(file));
      if (text !== undefined && factsOf(text)?.token === token) {
        await ctx.use(removePathOf(file, false));
      }
    });

  const refreshIfOwn = (file: string, token: string): Op<void, StateError> =>
    op<{ errors: StateError }>('lane-refresh')(async (ctx) => {
      const text = await ctx.use(readTextFile(file));
      if (text === undefined || factsOf(text)?.token !== token) return;
      const parsed = parseJson(text);
      if (parsed.kind !== 'ok' || typeof parsed.value !== 'object' || parsed.value === null) return;
      const next = `${JSON.stringify({ ...parsed.value, beat: input.clock.now() }, null, JSON_INDENT)}\n`;
      await ctx.use(writeAtomicFile(file, next, input.pid));
    });

  const quiet = (source: Op<void, StateError>): Op<void> =>
    recover(source, { StateError: (): undefined => undefined });

  const takenOf = (lane: number, token: string): LaneTaken => ({
    lane,
    release: () => quiet(removeIfOwn(fileOf(lane), token)),
    refresh: () => quiet(refreshIfOwn(fileOf(lane), token)),
  });

  const claimStale = (file: string, seen: string): Op<boolean, StateError> =>
    op<{ errors: StateError }>('lane-claim-stale')(async (ctx) => {
      const aside = `${file}.${String(input.pid)}.${newToken()}.stale`;
      const moved = await ctx.use(
        recover(
          map(renamePath(file, aside), (): boolean => true),
          { StateError: (): boolean => false },
        ),
      );
      if (!moved) return false;
      const moving = await ctx.use(unreadable(readTextFile(aside)));
      await ctx.use(removePathOf(aside, false));
      if (moving === seen) return true;
      if (moving !== undefined && moving !== '') {
        await ctx.use(createWithText(file, moving, input.pid));
      }
      return false;
    });

  const takeLane = (lane: number, holder: LaneHolder): Op<LaneTaken | undefined, StateError> =>
    op<{ errors: StateError }>('lane-take')(async (ctx) => {
      const file = fileOf(lane);
      const token = newToken();
      const text = textOf(holder, token);
      if (await ctx.use(createWithText(file, text, input.pid))) return takenOf(lane, token);
      const seen = await ctx.use(unreadable(readTextFile(file)));
      if (seen !== undefined && !stale(seen)) return undefined;
      if (seen !== undefined && !(await ctx.use(claimStale(file, seen)))) return undefined;
      return (await ctx.use(createWithText(file, text, input.pid)))
        ? takenOf(lane, token)
        : undefined;
    });

  return {
    take: (holder: LaneHolder) =>
      op<{ errors: StateError }>('lanes-take')(async (ctx) => {
        await ctx.use(makeFolder(input.folder, LANE_FOLDER_MODE));
        for (let lane = 0; lane < input.width; lane += 1) {
          const taken = await ctx.use(takeLane(lane, holder));
          if (taken !== undefined) return taken;
        }
        return undefined;
      }),
  };
}
