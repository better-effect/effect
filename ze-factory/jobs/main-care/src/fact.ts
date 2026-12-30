export interface Known<A> {
  readonly kind: 'known';
  readonly value: A;
}

export interface Unknown {
  readonly kind: 'unknown';
}

export type Fact<A> = Known<A> | Unknown;
