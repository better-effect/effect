import { spansLength, withSpan } from '@better-effect/zf-model';
import type { WaitSpan } from '@better-effect/zf-model';

export function waitUnion(): (from: number, to: number) => number {
  let known: readonly WaitSpan[] = [];
  return (from, to) => {
    const before = spansLength(known);
    known = withSpan(known, { from, to });
    return spansLength(known) - before;
  };
}
