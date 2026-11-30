// Result data: a plain two-field object. Typed failures travel as ordinary values.

export type Ok<A> = { readonly ok: true; readonly value: A };

export type Err<E> = { readonly ok: false; readonly error: E };

export type Result<A, E> = Ok<A> | Err<E>;

export function ok<A>(value: A): Ok<A> {
  return { ok: true, value };
}

export function err<E>(error: E): Err<E> {
  return { ok: false, error };
}

// For edges only: the value, or a throw (T-1100 red stub).
export function unwrap<A, E>(result: Result<A, E>): A {
  throw new Error(`not implemented: unwrap ${String(result.ok)}`);
}
