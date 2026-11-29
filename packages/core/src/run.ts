// run: executes an op and settles to a Result. Stub: the signature is final, the body is not written yet.
/* eslint-disable @typescript-eslint/no-generated-empty-object-type -- final signatures use {} as the empty deps default */
import type { Result } from './result.ts';
import type { Op, RunArgs } from './types.ts';

function notImplemented(...inputs: readonly unknown[]): never {
  throw new Error(`not implemented (${String(inputs.length)} inputs)`);
}

export function run<A, E, R>(op: Op<A, E, R>, ...args: RunArgs<R>): Promise<Result<A, E>> {
  return notImplemented(op, args);
}
