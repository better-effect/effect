export interface Known<A> {
  readonly kind: 'known';
  readonly value: A;
}

export interface Unknown {
  readonly kind: 'unknown';
}

export type Fact<A> = Known<A> | Unknown;
export const UNKNOWN: Unknown = Object.freeze({ kind: 'unknown' });
export const known = <A>(value: A): Known<A> => ({ kind: 'known', value });
