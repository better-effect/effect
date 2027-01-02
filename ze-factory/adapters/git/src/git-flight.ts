import { causeOf, ok, op, panic, run, settle } from '@better-effect/kernel';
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
    await settle(async () => ok(await running))({});
    state.queued = undefined;
    return launch();
  };
  return async (): Promise<A> => {
    if (state.queued !== undefined) return state.queued;
    if (state.running === undefined) return launch();
    state.queued = afterRunning(state.running);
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
