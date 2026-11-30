// scope: a region that owns concurrent children (stub: the behaviour lands in the GREEN commit).
/* eslint-disable @typescript-eslint/no-empty-object-type, @typescript-eslint/no-unused-vars -- {} is the empty deps default; stub parameters go unused until GREEN */
import type { Op, Scope } from './types.ts';

export interface ScopeOptions {
  readonly onExit?: 'abort' | 'join';
  readonly abandonAfter?: number;
}

// A defect class, not a Tagged failure (DL-17): it never appears in an op's E.
// eslint-disable-next-line @better-effect/no-tag-class-mismatch -- defect class by design
export class AbandonedWork extends Error {
  override readonly name = 'AbandonedWork' as const;
  readonly names: readonly string[];
  readonly ms: number;

  constructor(fields: { readonly names: readonly string[]; readonly ms: number }) {
    super('not implemented');
    this.names = fields.names;
    this.ms = fields.ms;
    throw new Error('not implemented');
  }
}

export function scope<A, E = never, R = {}>(
  _body: (s: Scope<E, R>) => Promise<A>,
  _options?: ScopeOptions,
): Op<A, E, R> {
  throw new Error('not implemented');
}
