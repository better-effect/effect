import { NamedError } from './named-error.ts';
import { panic } from './panic.ts';

export interface Ok<A> {
  readonly kind: 'ok';
  readonly value: A;
}

export interface Err<E> {
  readonly kind: 'failure';
  readonly error: E;
  readonly errors?: readonly unknown[];
}

export type Result<A, E> =
  | Ok<A>
  | Err<E>
  | { readonly kind: 'defect'; readonly defect: unknown; readonly errors?: readonly unknown[] }
  | { readonly kind: 'aborted'; readonly reason: unknown; readonly errors?: readonly unknown[] };

export function ok<A>(value: A): Ok<A> {
  return { kind: 'ok', value };
}

export function err<E>(error: E): Err<E> {
  return { kind: 'failure', error };
}

class UnwrapError extends NamedError('UnwrapError')<{
  readonly message: string;
  readonly cause: unknown;
}> {}

export function unwrap<A, E>(result: Result<A, E>): A {
  switch (result.kind) {
    case 'ok':
      return result.value;
    case 'failure':
      return panic(
        result.error instanceof Error
          ? result.error
          : new UnwrapError({ message: 'unwrap: typed failure', cause: result.error }),
      );
    case 'defect':
      return panic(result.defect);
    case 'aborted':
      return panic(result.reason);
    default:
      return result satisfies never;
  }
}

export function causeOf(result: Exclude<Result<unknown, unknown>, Ok<unknown>>): unknown {
  switch (result.kind) {
    case 'failure':
      return result.error;
    case 'defect':
      return result.defect;
    case 'aborted':
      return result.reason;
    default:
      return result satisfies never;
  }
}

export type OpResult<A, E> = Ok<A> | Err<E>;
