// Result data: one plain union read by `kind` (ok, failure, defect, aborted). Typed failures travel as ordinary values.

export type Ok<A> = { readonly kind: 'ok'; readonly value: A };

export type Err<E> = {
  readonly kind: 'failure';
  readonly error: E;
  readonly errors?: readonly unknown[];
};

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

// For edges only: the value, or a throw. An Error failure is thrown as it is; any other failure is wrapped with `cause`.
export function unwrap<A, E>(result: Result<A, E>): A {
  switch (result.kind) {
    case 'ok':
      return result.value;
    case 'failure':
      throw result.error instanceof Error
        ? result.error
        : new Error('unwrap: typed failure', { cause: result.error });
    case 'defect':
      throw result.defect;
    case 'aborted':
      throw result.reason;
    default:
      return result satisfies never;
  }
}

// What an op resolves to when called directly: only the two typed kinds. Defects and aborts reject instead.
export type OpResult<A, E> = Ok<A> | Err<E>;
