// Result data: a plain two-field object. Stubs until GREEN (T-102).

export type Ok<A> = { readonly ok: true; readonly value: A };

export type Err<E> = { readonly ok: false; readonly error: E };

export type Result<A, E> = Ok<A> | Err<E>;

function notImplemented(...inputs: readonly unknown[]): never {
  throw new Error(`not implemented (${String(inputs.length)} inputs)`);
}

export function ok<A>(value: A): Ok<A> {
  return notImplemented(value);
}

export function err<E>(error: E): Err<E> {
  return notImplemented(error);
}
