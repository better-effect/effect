// run: executes an op and settles to a Result; runOrThrow unwraps it and turns a typed failure into OpFailure.
import { invoke } from './internal/invoke.ts';
import type { Result } from './result.ts';
import type { Op, RunArgs } from './types.ts';

export const TYPED_FAILURE_MESSAGE = 'typed failure';

export async function run<A, E, R>(op: Op<A, E, R>, ...args: RunArgs<R>): Promise<Result<A, E>> {
  const [deps, ctx] = args;
  // Deps are optional only when nothing is required, so an empty fresh object is a valid stand-in.
  const given = deps ?? ({} as R);
  return invoke(op, given, ctx ?? {});
}

export async function runOrThrow<A, E, R>(op: Op<A, E, R>, ...args: RunArgs<R>): Promise<A> {
  const result = await run(op, ...args);
  if (result.ok) {
    return result.value;
  }
  throw new OpFailure(result.error);
}

function readField(source: object, key: string): unknown {
  try {
    return Reflect.get(source, key);
  } catch {
    return undefined;
  }
}

function messageOf(error: unknown): string {
  if (typeof error === 'string') {
    return error;
  }
  if (error instanceof Error) {
    const message = readField(error, 'message');
    const text = typeof message === 'string' ? message : '';
    const tag = readField(error, '_tag');
    if (typeof tag === 'string') {
      return text === '' || text === tag ? tag : `${tag}: ${text}`;
    }
    return text;
  }
  return TYPED_FAILURE_MESSAGE;
}

export class OpFailure<E = unknown> extends Error {
  declare readonly name: 'OpFailure';
  readonly error: E;
  declare readonly cause: E;
  constructor(error: E) {
    super(messageOf(error), { cause: error });
    this.error = error;
  }
}

Object.defineProperty(OpFailure.prototype, 'name', {
  value: 'OpFailure',
  writable: true,
  configurable: true,
});
