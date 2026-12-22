import type { Op, Result, RunContext } from '../../src/index.ts';

// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- mirror the public no-deps default
export interface CallObject<R = {}> extends RunContext {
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
  options?: CallObject<unknown>,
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

// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- match Op's no-deps default
export function asOp<A, E = never, R = {}>(
  fn: (options?: CallObject<R>) => Promise<Result<A, E>>,
): Op<A, E, R>;
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- keep the implementation generic with Op
export function asOp<A, E = never, R = {}>(
  fn: (options?: CallObject<R>) => Promise<Result<A, E>>,
): unknown {
  return fn;
}
