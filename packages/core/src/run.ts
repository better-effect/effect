// run: executes an op and settles to a Result. Stub: the signatures are final, the bodies are not written yet.
import type { Result } from './result.ts';
import type { Op, RunArgs } from './types.ts';

function notImplemented(...inputs: readonly unknown[]): never {
  throw new Error(`not implemented (${String(inputs.length)} inputs)`);
}

export function run<A, E, R>(op: Op<A, E, R>, ...args: RunArgs<R>): Promise<Result<A, E>> {
  return notImplemented(op, args);
}

export function runOrThrow<A, E, R>(op: Op<A, E, R>, ...args: RunArgs<R>): Promise<A> {
  return notImplemented(op, args);
}

export class OpFailure<E = unknown> extends Error {
  declare readonly name: 'OpFailure';
  declare readonly error: E;
  declare readonly cause: E;
  constructor(error: E) {
    super();
    notImplemented(error);
  }
}
