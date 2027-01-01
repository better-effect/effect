import { ok, panic, settle, timeout } from '@better-effect/core';
import type { KeyValueStore, Op, RunContext } from '@better-effect/core';
import { waitOrAbort } from '@better-effect/kernel/internal';
import { FRESH_RECORD, admit, afterEnding, recordOf, waitLeft } from './breaker-record.ts';
import type { Admission, BreakerRecord, Ending, Limits, Ticket } from './breaker-record.ts';

const STORE_ANSWER_LIMIT = 1000;
const SILENT_STORE_PAUSE = 5000;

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

type Answer<T> =
  | { readonly answered: true; readonly value: T }
  | { readonly answered: false; readonly silent: boolean };

interface Silence {
  readonly heard: <T>(caller: Caller, ask: () => Promise<Answer<T>>) => Promise<Answer<T>>;
  readonly resting: (now: number) => boolean;
}

function entryOf(
  admission: Admission,
  end: (ticket: Ticket, ending: Ending) => Promise<void> | void,
): Entry {
  if (admission.ticket === undefined) return { retryAfter: admission.retryAfter };
  const { ticket } = admission;
  return { record: (ending): Promise<void> | void => end(ticket, ending) };
}

function timedNow(admission: Admission, limits: Limits, now: number): Admission {
  const { record } = admission;
  if (record.state !== 'open') return admission;
  return { record, retryAfter: waitLeft(record, limits, now) };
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

async function answerOf<T>(
  step: () => Promise<T>,
  ctx: RunContext | undefined,
): Promise<Answer<Awaited<T>>> {
  const call: Op<Awaited<T>, never, object> = async (_deps, own) => {
    own?.signal?.throwIfAborted();
    return ok(await waitOrAbort(step(), own?.signal));
  };
  const asked = await settle(timeout(call, STORE_ANSWER_LIMIT))({}, ctx);
  if (ctx?.signal?.aborted === true) return panic(ctx.signal.reason);
  const done = asked.kind === 'ok' ? asked.value : asked;
  return done.kind === 'ok'
    ? { answered: true, value: done.value }
    : { answered: false, silent: done.kind === 'failure' };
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
): Promise<Answer<unknown>> {
  const given = { ...record, trials: [...record.trials] };
  return await answerOf(async () => await store.set(key, given), ctx);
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

function silence(): Silence {
  let silentFrom: number | undefined;
  return {
    heard: async <T>(caller: Caller, ask: () => Promise<Answer<T>>): Promise<Answer<T>> => {
      let silent = true;
      try {
        const answer = await ask();
        silent = !answer.answered && answer.silent;
        return answer;
      } finally {
        silentFrom = silent ? caller.now() : undefined;
      }
    },
    resting: (now): boolean => {
      const elapsed = silentFrom === undefined ? -1 : now - silentFrom;
      return elapsed >= 0 && elapsed < SILENT_STORE_PAUSE;
    },
  };
}

export function storeGate(place: Place, limits: Limits): Gate {
  const inLine = lineUp();
  const pause = silence();
  let seen = FRESH_RECORD;
  let outage: Memory | undefined;
  let asking = false;

  const fallBack = (): Memory => {
    outage ??= memoryGate(limits, seen);
    return outage;
  };

  const loadFor = async (caller: Caller): Promise<Answer<BreakerRecord>> =>
    await pause.heard(caller, async () => await load(place, caller.ctx));

  const saveFor = async (record: BreakerRecord, caller: Caller): Promise<Answer<unknown>> =>
    await pause.heard(caller, async () => await save(place, record, caller.ctx));

  const written = async (ticket: Ticket, ending: Ending, caller: Caller): Promise<boolean> => {
    const unlinked: Caller = { ctx: withoutSignal(caller.ctx), now: caller.now };
    const read = await loadFor(unlinked);
    if (!read.answered) return false;
    seen = read.value;
    const next = afterEnding(read.value, ticket, ending, limits, caller.now());
    if (next === read.value) return true;
    const saved = await saveFor(next, unlinked);
    if (saved.answered) seen = next;
    return saved.answered;
  };

  const stored = (admission: Admission, caller: Caller): Entry =>
    entryOf(admission, async (ticket, ending) => {
      await inLine(async () => {
        if (outage === undefined && (await written(ticket, ending, caller))) return;
        fallBack().end(ticket, ending, caller.now());
      });
    });

  const fromStore = async (caller: Caller): Promise<Entry> => {
    const read = await loadFor(caller);
    if (!read.answered) return fallBack().admit(caller);
    seen = read.value;
    const admission = admit(read.value, limits, caller.now());
    if (admission.record !== read.value) {
      const saved = await saveFor(admission.record, caller);
      if (!saved.answered) return fallBack().admit(caller);
      seen = admission.record;
    }
    return stored(admission, caller);
  };

  const askAgain = async (memory: Memory, caller: Caller): Promise<Entry> => {
    const read = await loadFor(caller);
    if (!read.answered) return memory.admit(caller);
    const admission = admit(read.value, limits, caller.now());
    const saved = await saveFor(admission.record, caller);
    if (!saved.answered) return memory.admit(caller);
    seen = admission.record;
    outage = undefined;
    return stored(timedNow(admission, limits, caller.now()), caller);
  };

  const inOutage = async (memory: Memory, caller: Caller): Promise<Entry> => {
    if (asking || pause.resting(caller.now())) return memory.admit(caller);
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
