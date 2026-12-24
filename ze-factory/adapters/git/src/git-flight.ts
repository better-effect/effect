import { causeOf, op, panic, run } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import type { GitError } from '@better-effect/zf-model';

export function joinNext<A>(
  start: () => Promise<A>,
  idle: () => void = () => undefined,
): () => Promise<A> {
  const state: { running: Promise<A> | undefined; queued: Promise<A> | undefined } = {
    running: undefined,
    queued: undefined,
  };
  const launch = async (): Promise<A> => {
    const flight = start();
    state.running = flight;
    try {
      return await flight;
    } finally {
      if (state.running === flight) {
        state.running = undefined;
        if (state.queued === undefined) idle();
      }
    }
  };
  const afterRunning = async (running: Promise<A>): Promise<A> => {
    await Promise.allSettled([running]);
    state.queued = undefined;
    return launch();
  };
  return async (): Promise<A> => {
    if (state.running === undefined) return launch();
    state.queued ??= afterRunning(state.running);
    return state.queued;
  };
}

function settledOf<A>(join: () => Promise<Result<A, GitError>>, name: string): Op<A, GitError> {
  return op<{ errors: GitError }>(name)(async (ctx) => {
    const result = await join();
    if (result.kind === 'ok') return result.value;
    if (result.kind !== 'failure') return panic(causeOf(result));
    return ctx.fail(result.error);
  });
}

export function sharedOp<A>(name: string, make: () => Op<A, GitError>): () => Op<A, GitError> {
  const join = joinNext(async () => run(make()));
  return () => settledOf(join, name);
}

export function keyedOp<A>(
  name: string,
  make: (key: string) => Op<A, GitError>,
): (key: string) => Op<A, GitError> {
  const flights = new Map<string, () => Promise<Result<A, GitError>>>();
  const joinOf = (key: string): (() => Promise<Result<A, GitError>>) => {
    const known = flights.get(key);
    if (known !== undefined) return known;
    const made = joinNext(
      async () => run(make(key)),
      () => flights.delete(key),
    );
    flights.set(key, made);
    return made;
  };
  return (key) => settledOf(async () => joinOf(key)(), name);
}

export interface FreshInput<A> {
  readonly start: () => Promise<A>;
  readonly freshMs: number;
  readonly now: () => number;
  readonly at: (value: A) => number | undefined;
  readonly idle?: () => void;
}

export interface Fresh<A> {
  readonly join: () => Promise<A>;
  readonly peek: () => A | undefined;
  readonly stale: () => void;
}

interface Flight<A> {
  readonly flight: Promise<A>;
  readonly at: number;
  readonly epoch: number;
}

export function joinFresh<A>(input: FreshInput<A>): Fresh<A> {
  const state: {
    epoch: number;
    running: Flight<A> | undefined;
    queued: Promise<A> | undefined;
    last: { readonly value: A; readonly at: number } | undefined;
  } = { epoch: 0, running: undefined, queued: undefined, last: undefined };
  const within = (at: number): boolean => input.now() - at < input.freshMs;
  const launch = async (): Promise<A> => {
    const own: Flight<A> = { at: input.now(), epoch: state.epoch, flight: input.start() };
    state.running = own;
    try {
      const value = await own.flight;
      const at = input.at(value);
      if (at !== undefined && own.epoch === state.epoch) state.last = { value, at };
      return value;
    } finally {
      if (state.running === own) {
        state.running = undefined;
        if (state.queued === undefined) input.idle?.();
      }
    }
  };
  const afterRunning = async (running: Promise<A>): Promise<A> => {
    await Promise.allSettled([running]);
    state.queued = undefined;
    return launch();
  };
  const peek = (): A | undefined =>
    state.last !== undefined && within(state.last.at) ? state.last.value : undefined;
  const join = async (): Promise<A> => {
    if (state.last !== undefined && within(state.last.at)) return state.last.value;
    const { running } = state;
    if (running !== undefined && running.epoch === state.epoch && within(running.at)) {
      return running.flight;
    }
    if (state.queued !== undefined) return state.queued;
    if (running === undefined) return launch();
    state.queued = afterRunning(running.flight);
    return state.queued;
  };
  const stale = (): void => {
    state.epoch += 1;
    state.last = undefined;
  };
  return { join, peek, stale };
}

export interface FreshOp<A> {
  readonly join: () => Op<A, GitError>;
  readonly peek: () => A | undefined;
  readonly stale: () => void;
}

export function freshOp<A>(
  name: string,
  make: () => Op<A, GitError>,
  window: Pick<FreshInput<A>, 'freshMs' | 'now'> & { readonly at: (value: A) => number },
): FreshOp<A> {
  const fresh = joinFresh<Result<A, GitError>>({
    start: async () => run(make()),
    freshMs: window.freshMs,
    now: window.now,
    at: (result) => (result.kind === 'ok' ? window.at(result.value) : undefined),
  });
  return {
    join: () => settledOf(fresh.join, name),
    peek: () => {
      const result = fresh.peek();
      return result?.kind === 'ok' ? result.value : undefined;
    },
    stale: fresh.stale,
  };
}

export interface KeyedFreshOp<A> {
  readonly join: (key: string) => Op<A, GitError>;
  readonly stale: () => void;
}

export function keyedFreshOp<A>(
  name: string,
  make: (key: string) => Op<A, GitError>,
  window: Pick<FreshInput<A>, 'freshMs' | 'now'>,
): KeyedFreshOp<A> {
  const flights = new Map<string, Fresh<Result<A, GitError>>>();
  const freshOf = (key: string): Fresh<Result<A, GitError>> => {
    const known = flights.get(key);
    if (known !== undefined) return known;
    const made = joinFresh<Result<A, GitError>>({
      start: async () => run(make(key)),
      freshMs: window.freshMs,
      now: window.now,
      at: () => undefined,
      idle: () => flights.delete(key),
    });
    flights.set(key, made);
    return made;
  };
  return {
    join: (key) => settledOf(async () => freshOf(key).join(), name),
    stale: () => {
      for (const flight of flights.values()) flight.stale();
    },
  };
}
