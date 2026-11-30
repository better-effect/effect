/** One `idempotent(` call found in a source text. */
export interface IdempotentCall {
  /** 1-based line of the call. */
  readonly line: number;
  /** Name of the enclosing op, else the enclosing binding, else `-`. */
  readonly op: string;
}

/** Lists the `idempotent(...)` calls of a source text in source order; an unparsable text has none. */
export function idempotentCalls(text: string): readonly IdempotentCall[] {
  throw new Error(`not implemented: ${String(text.length)}`);
}
