import { panic } from '@better-effect/kernel';
import { openElementSignal } from './element-signal.ts';
import type { ElementSignal } from './element-signal.ts';
import { FINISHED, open, snapshot } from './open.ts';
import type { Item } from './open.ts';
import { settledOf } from './settled.ts';
import type { Source } from './source.ts';

export type Emit<B> = { readonly kind: 'yield'; readonly value: B } | { readonly kind: 'skip' };

export type Step<T, B> = (
  value: T,
  index: number,
  openSignal: () => AbortSignal,
) => Promise<Emit<B>>;

function iterate<T, B>(source: Source<T>, step: Step<T, B>): AsyncIterator<B, undefined> {
  const upstream = open(source);
  let tail: Promise<unknown> = Promise.resolve();
  let active: Promise<unknown> = Promise.resolve();
  let ending: Promise<unknown> | undefined;
  let element: ElementSignal | undefined;
  let index = 0;
  let pulling = false;
  let sourceEnded = false;

  const stopped = (): boolean => ending !== undefined;
  const close = async (): Promise<void> => {
    if (sourceEnded) return;
    sourceEnded = true;
    await upstream.return?.();
  };
  const track = async <R>(work: () => Promise<R>): Promise<PromiseSettledResult<R>> => {
    const busy = Promise.withResolvers<undefined>();
    active = busy.promise;
    const settled = await settledOf(work);
    busy.resolve(undefined);
    return settled;
  };
  const endWith = async (work: () => Promise<void>): Promise<PromiseSettledResult<void>> => {
    const over = Promise.withResolvers<undefined>();
    ending = over.promise;
    const settled = await settledOf(work);
    over.resolve(undefined);
    return settled;
  };
  const read = async (): Promise<Item<T>> => {
    pulling = true;
    const pulled = await settledOf(async () => snapshot(await upstream.next()));
    pulling = false;
    if (pulled.status === 'rejected') {
      sourceEnded = true;
      return panic(pulled.reason);
    }
    if (pulled.value.done) sourceEnded = true;
    return pulled.value;
  };
  const apply = async (value: T): Promise<Emit<B>> => {
    const position = index;
    index += 1;
    const applied = await settledOf(async () =>
      step(value, position, () => {
        element = openElementSignal();
        return element.signal;
      }),
    );
    const used = element;
    element = undefined;
    await used?.release();
    return applied.status === 'rejected' ? panic(applied.reason) : applied.value;
  };
  const fail = async (reason: unknown): Promise<never> => {
    const closed = await endWith(close);
    return panic(
      closed.status === 'rejected' ? new SuppressedError(closed.reason, reason) : reason,
    );
  };
  const stop = async (): Promise<void> => {
    const closing = pulling ? settledOf(close) : undefined;
    const aborting = element?.abort();
    await active;
    await aborting;
    const closed = await (closing ?? settledOf(close));
    if (closed.status === 'rejected') panic(closed.reason);
  };
  const turn = async (): Promise<IteratorResult<B, undefined>> => {
    while (!stopped()) {
      const pulled = await track(read);
      if (stopped()) break;
      if (pulled.status === 'rejected') return fail(pulled.reason);
      if (pulled.value.done) {
        ending = Promise.resolve();
        return FINISHED;
      }
      const { value } = pulled.value;
      const applied = await track(async () => apply(value));
      if (stopped()) break;
      if (applied.status === 'rejected') return fail(applied.reason);
      if (applied.value.kind === 'yield') return { done: false, value: applied.value.value };
    }
    await ending;
    return FINISHED;
  };
  const queued = async (before: Promise<unknown>): Promise<IteratorResult<B, undefined>> => {
    await before;
    return turn();
  };
  return {
    next: async () => {
      const current = queued(tail);
      tail = settledOf(async () => current);
      return current;
    },
    return: async () => {
      if (stopped()) {
        await ending;
        return FINISHED;
      }
      const outcome = await endWith(stop);
      return outcome.status === 'rejected' ? panic(outcome.reason) : FINISHED;
    },
  };
}

export function transform<T, B>(source: Source<T>, step: Step<T, B>): AsyncIterable<B> {
  return { [Symbol.asyncIterator]: () => iterate(source, step) };
}
