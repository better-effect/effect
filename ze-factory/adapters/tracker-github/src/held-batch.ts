import { causeOf, op, panic, run } from '@better-effect/kernel';
import type { Clock, Op, Result } from '@better-effect/kernel';
import { isUnsent } from '@better-effect/zf-model';
import type { TrackerError } from '@better-effect/zf-model';
import type { HeldItems, ItemsOptions } from '@better-effect/zf-ports';

export const BATCH_ITEMS = 25;

type Read = (numbers: readonly number[], options?: ItemsOptions) => Op<HeldItems, TrackerError>;

interface Times {
  readonly now: () => number;
  readonly sleep: Clock['sleep'];
}

function clockOf(ctx: Times): Clock {
  return { now: () => ctx.now(), sleep: async (ms, options) => ctx.sleep(ms, options) };
}

export interface Gathered<A, B> {
  readonly entries: A[];
  readonly answer: Promise<Result<B, TrackerError>>;
}

export function gatherer<A, B>(input: {
  readonly gapMs: number;
  readonly most: number;
  readonly send: (entries: readonly A[]) => Op<B, TrackerError>;
}): (entry: A, ctx: Times) => Gathered<A, B> {
  let open: Gathered<A, B> | undefined;
  return (entry, ctx) => {
    if (open !== undefined && open.entries.length < input.most) {
      open.entries.push(entry);
      return open;
    }
    const entries: A[] = [entry];
    const work = op<{ errors: TrackerError }>('tracker-batch')(async (task) => {
      await task.sleep(input.gapMs);
      if (open?.entries === entries) open = undefined;
      return task.use(input.send(entries));
    });
    open = { entries, answer: run(work, {}, { clock: clockOf(ctx) }) };
    return open;
  };
}

const STOPPED = 'stopped';

export async function heard<B>(
  answer: Promise<Result<B, TrackerError>>,
  signal: AbortSignal,
): Promise<Result<B, TrackerError>> {
  let stop: () => void = () => undefined;
  const stopped = new Promise<typeof STOPPED>((resolve) => {
    stop = () => {
      resolve(STOPPED);
    };
  });
  signal.throwIfAborted();
  signal.addEventListener('abort', stop, { once: true });
  try {
    const got = await Promise.race([answer, stopped]);
    if (got !== STOPPED) return got;
    signal.throwIfAborted();
    return await answer;
  } finally {
    signal.removeEventListener('abort', stop);
  }
}

function onlyOf(items: HeldItems, numbers: readonly number[]): HeldItems {
  return new Map([...items].filter(([n]) => numbers.includes(n)));
}

function endsBatch(error: TrackerError): boolean {
  return error.class === 'rate-limited' || isUnsent(error);
}

interface Asked {
  readonly numbers: readonly number[];
  readonly blockers: readonly number[];
}

function distinct(asked: readonly Asked[], key: keyof Asked): readonly number[] {
  return [...new Set(asked.flatMap((each) => each[key]))];
}

export function batchedItems(read: Read, gapMs: number): Read {
  if (gapMs <= 0) return read;
  const gather = gatherer<Asked, HeldItems>({
    gapMs,
    most: BATCH_ITEMS,
    send: (asked) => read(distinct(asked, 'numbers'), { blockers: distinct(asked, 'blockers') }),
  });
  return (numbers, options) =>
    op<{ errors: TrackerError }>('held-items-batched')(async (ctx) => {
      if (numbers.length === 0) return ctx.use(read(numbers, options));
      const batch = gather({ numbers, blockers: options?.blockers ?? [] }, ctx);
      const got = await heard(batch.answer, ctx.signal);
      if (got.kind === 'ok') return onlyOf(got.value, numbers);
      if (got.kind !== 'failure') return panic(causeOf(got));
      if (batch.entries.length === 1 || endsBatch(got.error)) return ctx.fail(got.error);
      return ctx.use(read(numbers, options));
    });
}
