import { describe, expect, it } from '@rstest/core';
import { memoryPassStore } from '../src/gate-pass-memory.ts';
import { FAKE_SHA } from '@better-effect/zf-testkit';
import { NOW, gate, whyOf } from './support/gate-bench.ts';
import type { Setup } from './support/gate-bench.ts';

const NEW_SHA = 'b'.repeat(40);
const VOCABULARY_FAIL = {
  match: ['pnpm', 'nx', 'run-many', '-t', 'vocabulary'],
  output: {
    code: 1,
    stdout: ' NX   Running target vocabulary failed\nFailed tasks:\n- tools:vocabulary',
  },
};
const SAME = `The same result after a failed gate: change the tree, or end blocked. No new commit since this gate failed at ${new Date(NOW).toISOString()}, so no gate ran again.`;

function failing(passes: ReturnType<typeof memoryPassStore>, more: Setup = {}): Setup {
  return { passes, rules: [VOCABULARY_FAIL], ...more };
}

describe('the memory of the failed gate: unit tests generated from this BDD description: Given a run whose gate failed at a head, When the result comes again with the same head and the same main, Then the same failure comes back at once with no gate run (GFM-01), a new commit, a moved main or a changed expectedRedFailures run the gates again (GFM-02, GFM-03, GFM-04), and an uncommitted file stays the failure of the clean tree (GFM-05)', () => {
  it('[GFM-01] a result with the same head as the failed gate gets the same failure at once and no gate runs (invalid)', async () => {
    const passes = memoryPassStore();
    const first = await gate(failing(passes));
    expect(first.result).toMatchObject({ kind: 'follow-up', gate: 'vocabulary' });
    const again = await gate(failing(passes));
    expect(again.result).toMatchObject({ kind: 'follow-up', gate: 'vocabulary' });
    expect(whyOf(again.result).startsWith(SAME)).toBe(true);
    expect(again.s.exec.calls).toHaveLength(0);
    expect(
      again.s.log.events.filter((event) => event.event === 'gate-failure-repeated'),
    ).toHaveLength(1);
  });

  it('[GFM-02] a new commit runs the gates again (valid)', async () => {
    const passes = memoryPassStore();
    await gate(failing(passes));
    const again = await gate({ passes, git: { head: NEW_SHA } });
    expect(again.result).toMatchObject({ kind: 'pass', head: NEW_SHA });
    expect(again.s.exec.calls.length).toBeGreaterThan(0);
  });

  it('[GFM-03] a main that moved runs the gates again (valid)', async () => {
    const passes = memoryPassStore();
    await gate(failing(passes));
    const again = await gate({ passes, git: { remote: { 'origin/main': NEW_SHA } } });
    expect(again.result.kind).toBe('pass');
  });

  it('[GFM-04] a changed expectedRedFailures runs the gates again (valid)', async () => {
    const passes = memoryPassStore();
    await gate(failing(passes, { input: { state: 'red', expectedRedFailures: true } }));
    const again = await gate({ passes, input: { state: 'red', expectedRedFailures: false } });
    expect(again.result.kind).not.toBe('follow-up');
    expect(FAKE_SHA).toHaveLength(40);
  });

  it('[GFM-05] the failure of the clean tree is not remembered: a tree that is clean again at the same head runs the gates (valid)', async () => {
    const passes = memoryPassStore();
    const dirty = await gate({ passes, git: { status: ['a.ts'] } });
    expect(dirty.result).toMatchObject({ kind: 'follow-up', gate: 'clean-tree' });
    const clean = await gate({ passes });
    expect(clean.result.kind).toBe('pass');
  });
});
