import type { Op, Result, RunContext } from '../../src/index.ts';

export interface CallObject<R = unknown> extends RunContext {
  readonly deps?: R;
}

function isResult<A, E>(value: unknown): value is Result<A, E> {
  if (typeof value !== 'object' || value === null || !('kind' in value)) return false;
  return (
    value.kind === 'ok' ||
    value.kind === 'failure' ||
    value.kind === 'defect' ||
    value.kind === 'aborted'
  );
}

export async function callWith<A, E>(
  target: (...args: never[]) => Promise<Result<A, E>>,
  options?: CallObject,
): Promise<Result<A, E>> {
  const result: unknown = await Reflect.apply(
    target,
    undefined,
    options === undefined ? [] : [options],
  );
  if (!isResult<A, E>(result))
    return Promise.reject(new TypeError('op returned an invalid result'));
  return result;
}

export function asOp<A, E = never, R = unknown>(
  fn: (options?: CallObject<R>) => Promise<Result<A, E>>,
): Op<A, E, R>;
export function asOp<A, E = never, R = unknown>(
  fn: (options?: CallObject<R>) => Promise<Result<A, E>>,
): unknown {
  return fn;
}
