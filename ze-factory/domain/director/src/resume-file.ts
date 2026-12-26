import { parseJson } from '@better-effect/tools-io';
import { HOME_FILES, homeOf } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import { op } from '@better-effect/kernel';
import { isRecord, isString } from '@better-effect/kernel/guards';
import type { Op } from '@better-effect/kernel';
import type { QueuePlace } from '@better-effect/zf-heavy-queue';
import type { HeavyKind, PauseEnds } from '@better-effect/zf-ports';
import type { LoopDeps } from './loop-context.ts';

export interface ResumeData {
  readonly startId: string;
  readonly at: number;
  readonly pausedUntil: PauseEnds;
  readonly queue: readonly QueuePlace[];
  readonly stop?: 'drain';
}

type HomeDeps = Pick<LoopDeps, 'env' | 'files' | 'host'>;

function fieldOf(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
}

function isTime(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

const KINDS: readonly HeavyKind[] = Object.freeze(['gate', 'prepare', 'request', 'upkeep']);

function queuedOf(value: unknown): readonly QueuePlace[] {
  if (!isRecord(value)) return [];
  const { slot, issue, label, since, passed, leftAt } = value;
  const kind = KINDS.find((each) => each === value['kind']);
  if (!isString(slot) || !isString(label) || kind === undefined) return [];
  if (!isTime(issue) || !isTime(since) || !isTime(passed) || !isTime(leftAt)) return [];
  return [{ slot, issue, kind, label, since, passed, leftAt }];
}

function pausesOf(value: unknown): PauseEnds {
  if (!isRecord(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, number] => isTime(entry[1])),
  );
}

export function parseResume(text: string): ResumeData | undefined {
  const parsed = parseJson(text);
  const value = parsed.kind === 'ok' ? parsed.value : undefined;
  const startID = fieldOf(value, 'startId');
  const at = fieldOf(value, 'at');
  if (typeof startID !== 'string' || !isTime(at)) return undefined;
  const queue = fieldOf(value, 'queue');
  return {
    startId: startID,
    at,
    pausedUntil: pausesOf(fieldOf(value, 'pausedUntil')),
    queue: Array.isArray(queue) ? queue.flatMap(queuedOf) : [],
    ...(fieldOf(value, 'stop') === 'drain' ? { stop: 'drain' as const } : {}),
  };
}

export function writeResume(deps: HomeDeps, data: ResumeData): Op<void, StateError> {
  const home = homeOf(deps.env, deps.host.userHome);
  return deps.files.runs.write(home, HOME_FILES.resume, `${JSON.stringify(data)}\n`);
}

export function readResume(
  deps: HomeDeps,
  previousStart: string | undefined,
): Op<ResumeData | undefined, StateError> {
  return op<{ errors: StateError }>('resume-read')(async (ctx) => {
    if (previousStart === undefined) return undefined;
    const home = homeOf(deps.env, deps.host.userHome);
    const text = await ctx.use(deps.files.runs.read(home, HOME_FILES.resume));
    const data = text === undefined ? undefined : parseResume(text);
    return data?.startId === previousStart ? data : undefined;
  });
}
