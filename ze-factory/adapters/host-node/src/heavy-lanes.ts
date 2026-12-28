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
  writeAtomicFile,
} from './airlocks/files-io.ts';
import { takeStale } from './stale-take.ts';

export const LANE_FOLDER_MODE = 0o700;
export const LANE_STALE_MS = 120_000;
export const LANE_FILE_NAMES: Readonly<Record<LaneGroup, string>> = Object.freeze({
  long: 'lane',
  short: 'short-lane',
  prepare: 'prepare-lane',
  check: 'check-lane',
});
const JSON_INDENT = 2;
const TOKEN_BYTES = 8;

export interface FileLanesInput {
  readonly folder: string;
  readonly width: number;
  readonly group?: LaneGroup;
  readonly pid: number;
  readonly isAlive: (pid: number) => boolean;
  readonly startOf?: (pid: number) => string | undefined;
  readonly clock: Clock;
  readonly staleMs: number;
  readonly busy?: () => boolean;
}

export const LANE_STALE_FACTOR = 10;
export const HOLDER_START_TTL_MS = 60_000;

interface LaneFacts {
  readonly pid: number;
  readonly start: string | undefined;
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
  const start = propertyOf(parsed.value, 'start', isString);
  return Number.isSafeInteger(pid) && pid > 0 ? { pid, start, beat, token } : undefined;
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

  let ownStart: string | undefined;
  const holderStarts = new Map<number, { readonly start: string; readonly at: number }>();

  const ownStartOf = (): string | undefined => {
    ownStart ??= input.startOf?.(input.pid);
    return ownStart;
  };

  const holderStartOf = (pid: number): string | undefined => {
    const now = input.clock.now();
    const known = holderStarts.get(pid);
    if (known !== undefined && now - known.at < HOLDER_START_TTL_MS) return known.start;
    const start = input.startOf?.(pid);
    if (start === undefined) holderStarts.delete(pid);
    else holderStarts.set(pid, { start, at: now });
    return start;
  };

  const startOf = (pid: number): string | undefined =>
    pid === input.pid ? ownStartOf() : holderStartOf(pid);

  const other = (facts: LaneFacts): boolean => {
    if (facts.start === undefined) return false;
    const now = startOf(facts.pid);
    return now !== undefined && now !== facts.start;
  };

  const stale = (text: string): boolean => {
    const facts = factsOf(text);
    return (
      facts === undefined ||
      !input.isAlive(facts.pid) ||
      other(facts) ||
      input.clock.now() - facts.beat > input.staleMs * LANE_STALE_FACTOR
    );
  };

  const textOf = (holder: LaneHolder, token: string): string => {
    const start = ownStartOf();
    return `${JSON.stringify(
      {
        ...holder,
        pid: input.pid,
        ...(start === undefined ? {} : { start }),
        token,
        beat: input.clock.now(),
      },
      null,
      JSON_INDENT,
    )}\n`;
  };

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
    map(
      takeStale(file, seen, input.pid, input.isAlive, startOf),
      (taken): boolean => taken === 'free',
    );

  const takeLane = (
    lane: number,
    text: string,
    token: string,
  ): Op<LaneTaken | undefined, StateError> =>
    op<{ errors: StateError }>('lane-take')(async (ctx) => {
      const file = fileOf(lane);
      if (await ctx.use(createWithText(file, text, input.pid))) return takenOf(lane, token);
      const seen = await ctx.use(unreadable(readTextFile(file)));
      if (seen !== undefined && !stale(seen)) return undefined;
      if (seen !== undefined && !(await ctx.use(claimStale(file, seen)))) return undefined;
      return (await ctx.use(createWithText(file, text, input.pid)))
        ? takenOf(lane, token)
        : undefined;
    });

  const anyHeld = (): Op<boolean, StateError> =>
    op<{ errors: StateError }>('lanes-held')(async (ctx) => {
      for (let lane = 0; lane < input.width; lane += 1) {
        const seen = await ctx.use(unreadable(readTextFile(fileOf(lane))));
        if (seen !== undefined && !stale(seen)) return true;
      }
      return false;
    });

  const loadHolds = (): Op<boolean, StateError> =>
    op<{ errors: StateError }>('lanes-load-hold')(async (ctx) => {
      if ((input.group ?? 'long') !== 'long' || input.busy?.() !== true) return false;
      return ctx.use(anyHeld());
    });

  return {
    take: (holder: LaneHolder) =>
      op<{ errors: StateError }>('lanes-take')(async (ctx) => {
        await ctx.use(makeFolder(input.folder, LANE_FOLDER_MODE));
        if (holder.follows !== true && (await ctx.use(loadHolds()))) return undefined;
        const token = newToken();
        const text = textOf(holder, token);
        for (let lane = 0; lane < input.width; lane += 1) {
          const taken = await ctx.use(takeLane(lane, text, token));
          if (taken !== undefined) return taken;
        }
        return undefined;
      }),
  };
}
