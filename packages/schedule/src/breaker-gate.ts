import { DEFAULT_CLOCK, causeOf, ok, panic, scope, settle, timeout } from '@better-effect/core';
import type { KeyValueStore, Op, RunContext } from '@better-effect/core';
import { FRESH_RECORD, admit, afterEnding, recordOf } from './breaker-record.ts';
import type { Admission, BreakerRecord, Ending, Limits, Ticket } from './breaker-record.ts';

const STORE_ANSWER_LIMIT = 1000;

export interface Caller {
  readonly ctx: RunContext | undefined;
  readonly now: () => number;
}

export type Entry =
  | { readonly record: (ending: Ending) => Promise<void> | void; readonly retryAfter?: undefined }
  | { readonly retryAfter: number; readonly record?: undefined };

export interface Gate {
  readonly admit: (caller: Caller) => Entry | Promise<Entry>;
}

interface Memory {
  readonly admit: (caller: Caller) => Entry;
  readonly end: (ticket: Ticket, ending: Ending, now: number) => void;
}

interface Place {
  readonly store: KeyValueStore<BreakerRecord>;
  readonly key: string;
}

type Answer<T> = { readonly answered: true; readonly value: T } | { readonly answered: false };

function entryOf(
  admission: Admission,
  end: (ticket: Ticket, ending: Ending) => Promise<void> | void,
): Entry {
  if (admission.ticket === undefined) return { retryAfter: admission.retryAfter };
  const { ticket } = admission;
  return { record: (ending): Promise<void> | void => end(ticket, ending) };
}

export function memoryGate(limits: Limits, from: BreakerRecord = FRESH_RECORD): Memory {
  let record = from;
  const end = (ticket: Ticket, ending: Ending, now: number): void => {
    record = afterEnding(record, ticket, ending, limits, now);
  };
  return {
    end,
    admit: (caller) => {
      const admission = admit(record, limits, caller.now());
      record = admission.record;
      return entryOf(admission, (ticket, ending) => {
        end(ticket, ending, caller.now());
      });
    },
  };
}

async function unlessAborted<T>(
  step: () => Promise<T>,
  signal: AbortSignal | undefined,
): Promise<T> {
  if (signal === undefined) return await step();
  const waiting = scope(
    async (waiter) => {
      const work = step();
      await Promise.race([work, DEFAULT_CLOCK.sleep(Infinity, { signal: waiter.signal })]);
      return await work;
    },
    { onExit: 'abort' },
  );
  const done = await waiting({}, { signal });
  return done.kind === 'ok' ? done.value : panic(causeOf(done));
}

async function answerOf<T>(
  step: () => Promise<T>,
  ctx: RunContext | undefined,
): Promise<Answer<Awaited<T>>> {
  const call: Op<Awaited<T>, never, object> = async (_deps, own) =>
    ok(await unlessAborted(step, own?.signal));
  const asked = await settle(timeout(call, STORE_ANSWER_LIMIT))({}, ctx);
  if (ctx?.signal?.aborted === true) return panic(ctx.signal.reason);
  const done = asked.kind === 'ok' ? asked.value : asked;
  return done.kind === 'ok' ? { answered: true, value: done.value } : { answered: false };
}

async function load(
  { store, key }: Place,
  ctx: RunContext | undefined,
): Promise<Answer<BreakerRecord>> {
  return await answerOf(async () => recordOf(await store.get(key)), ctx);
}

async function save(
  { store, key }: Place,
  record: BreakerRecord,
  ctx: RunContext | undefined,
): Promise<boolean> {
  const given = { ...record, trials: [...record.trials] };
  const written = await answerOf(async () => await store.set(key, given), ctx);
  return written.answered;
}

function withoutSignal(ctx: RunContext | undefined): RunContext {
  const unlinked = { ...ctx };
  Reflect.deleteProperty(unlinked, 'signal');
  return unlinked;
}

function lineUp(): <T>(step: () => Promise<T>) => Promise<T> {
  let last: Promise<unknown> = Promise.resolve();
  return async <T>(step: () => Promise<T>): Promise<T> => {
    const before = last;
    const done = Promise.withResolvers<undefined>();
    last = done.promise;
    await before;
    try {
      return await step();
    } finally {
      done.resolve(undefined);
    }
  };
}

export function storeGate(place: Place, limits: Limits): Gate {
  const inLine = lineUp();
  let seen = FRESH_RECORD;
  let outage: Memory | undefined;
  let asking = false;

  const fallBack = (): Memory => {
    outage ??= memoryGate(limits, seen);
    return outage;
  };

  const written = async (ticket: Ticket, ending: Ending, caller: Caller): Promise<boolean> => {
    const ctx = withoutSignal(caller.ctx);
    const read = await load(place, ctx);
    if (!read.answered) return false;
    seen = read.value;
    const next = afterEnding(read.value, ticket, ending, limits, caller.now());
    if (next === read.value) return true;
    const saved = await save(place, next, ctx);
    if (saved) seen = next;
    return saved;
  };

  const stored = (admission: Admission, caller: Caller): Entry =>
    entryOf(admission, async (ticket, ending) => {
      await inLine(async () => {
        if (outage === undefined && (await written(ticket, ending, caller))) return;
        fallBack().end(ticket, ending, caller.now());
      });
    });

  const fromStore = async (caller: Caller): Promise<Entry> => {
    const read = await load(place, caller.ctx);
    if (!read.answered) return fallBack().admit(caller);
    seen = read.value;
    const admission = admit(read.value, limits, caller.now());
    if (admission.record !== read.value) {
      if (!(await save(place, admission.record, caller.ctx))) return fallBack().admit(caller);
      seen = admission.record;
    }
    return stored(admission, caller);
  };

  const askAgain = async (memory: Memory, caller: Caller): Promise<Entry> => {
    const read = await load(place, caller.ctx);
    if (!read.answered) return memory.admit(caller);
    const admission = admit(read.value, limits, caller.now());
    if (!(await save(place, admission.record, caller.ctx))) return memory.admit(caller);
    seen = admission.record;
    outage = undefined;
    return stored(admission, caller);
  };

  const inOutage = async (memory: Memory, caller: Caller): Promise<Entry> => {
    if (asking) return memory.admit(caller);
    asking = true;
    try {
      return await askAgain(memory, caller);
    } finally {
      asking = false;
    }
  };

  return {
    admit: async (caller) => {
      const held =
        outage ??
        (await inLine(async () => {
          caller.ctx?.signal?.throwIfAborted();
          return outage ?? (await fromStore(caller));
        }));
      return 'admit' in held ? await inOutage(held, caller) : held;
    },
  };
}
