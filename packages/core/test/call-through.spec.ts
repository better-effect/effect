import { describe, expect, it } from '@rstest/core';
import { NamedError, err, map, mapError, ok, orElse, recover, tap } from '../src/index.ts';
import type { Op, Result, RunContext } from '../src/index.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';

class NotFound extends NamedError('NotFound') {}

interface Deps {
  readonly tag: string;
}

interface Row {
  readonly name: string;
  readonly fails: boolean;
  readonly wrap: (
    inner: Op<number, NotFound, Deps>,
  ) => (deps: Deps, ctx?: RunContext) => Promise<unknown>;
}

const ROWS: readonly Row[] = [
  { name: 'map', fails: false, wrap: (inner) => map(inner, (value) => value + 1) },
  { name: 'mapError', fails: true, wrap: (inner) => mapError(inner, (error) => error) },
  { name: 'tap', fails: false, wrap: (inner) => tap(inner, () => undefined) },
  { name: 'orElse', fails: true, wrap: (inner) => orElse(inner, () => 0) },
  { name: 'recover', fails: true, wrap: (inner) => recover(inner, { NotFound: () => 0 }) },
];

describe('core/call-through', () => {
  it.each(ROWS)(
    "[regression] $name hands its caller's deps and context to the inner op unchanged",
    async (row) => {
      const seen: { deps: Deps; ctx: RunContext | undefined }[] = [];
      const inner = (deps: Deps, ctx?: RunContext): Promise<Result<number, NotFound>> => {
        seen.push({ deps, ctx });
        return Promise.resolve(row.fails ? err(new NotFound()) : ok(1));
      };
      const deps: Deps = { tag: 'deps' };
      const ctx: RunContext = {
        signal: new AbortController().signal,
        clock: manualClock(),
        random: () => 0.5,
        attempt: 3,
        waitUntil: () => undefined,
        shutdown: new AbortController().signal,
        detachGraceMs: 5,
      };
      await row.wrap(inner)(deps, ctx);
      expect(seen).toHaveLength(1);
      expect(Object.is(seen[0]?.deps, deps)).toBe(true);
      expect(Object.is(seen[0]?.ctx, ctx)).toBe(true);
    },
  );
});
