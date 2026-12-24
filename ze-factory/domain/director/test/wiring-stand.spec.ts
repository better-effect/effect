import { describe, expect, it } from '@rstest/core';
import { DEFAULT_CLOCK, op, run } from '@better-effect/kernel';
import { serialLock } from '@better-effect/zf-model';
import { sampleKnowledge } from '@better-effect/zf-testkit';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { standStepOf } from '../src/wiring-stand.ts';
import { testDeps, testHeavy } from './support/context.ts';
import type { TestDeps } from './support/context.ts';

const OLD = 'a'.repeat(40);
const NEW = 'b'.repeat(40);
const FLUSH_MS = 20;

function contextOf(parts: TestDeps): WiringContext {
  return {
    plan: parts.plan,
    deps: parts.deps,
    core: parts.core,
    tracker: parts.tracker,
    git: parts.git,
    cell: parts.cell,
    knowledge: sampleKnowledge(),
    lock: serialLock(),
    heavy: testHeavy(parts),
    memory: newMemory(),
    commonDir: '/clone/.git',
  };
}

const methodsOf = (parts: TestDeps): readonly string[] =>
  parts.git.calls.map((call) => call.method);

describe('wiring stand: unit tests generated from this BDD description: Given the git lock of the wiring that a long job holds, When the loop stands on the base, Then the fetch of the remote runs at once without the git lock and once only, the read of the clone waits for the git lock, a failed fetch with no local base ref fails the step with the git error and reads nothing, the fetches of two stands run one after the other, and a failed fetch with a local base ref goes on with that ref and names the failure (ADWB-01 to ADWB-04)', () => {
  it('[ADWB-01] the fetch runs while another job holds the git lock, and the stand step reads the clone after the lock is free (valid)', async () => {
    const parts = testDeps({ git: { head: OLD, remote: { 'origin/main': NEW } } });
    const c = contextOf(parts);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const held = run(
      c.lock.run(
        op('hold-the-lock')(async () => {
          await gate;
          return { kind: 'ok' as const, value: undefined };
        }),
      ),
    );
    const standing = run(standStepOf(c, [])({ startSha: OLD }));
    await DEFAULT_CLOCK.sleep(FLUSH_MS);
    expect(methodsOf(parts)).toContain('fetch');
    expect(methodsOf(parts)).not.toContain('status');
    release();
    await held;
    const answer = await standing;
    expect(answer.kind).toBe('ok');
    expect(methodsOf(parts).filter((method) => method === 'fetch')).toHaveLength(1);
    expect(methodsOf(parts)).toContain('status');
  });

  it('[ADWB-02] a failed fetch and a base ref that is not known locally fail the step with the git error and the clone is not read (invalid)', async () => {
    const parts = testDeps({ git: { head: OLD, remote: {} } });
    parts.git.failNext('fetch', 'no network', 'fetch failed');
    const answer = await run(standStepOf(contextOf(parts), [])({ startSha: OLD }));
    expect(answer.kind).toBe('failure');
    expect(methodsOf(parts)).not.toContain('status');
  });

  it('[ADWB-03] two stands at once fetch one after the other and both read the clone (exceptional)', async () => {
    const parts = testDeps({ git: { head: OLD, remote: { 'origin/main': NEW } } });
    const step = standStepOf(contextOf(parts), []);
    const both = await Promise.all([run(step({ startSha: OLD })), run(step({ startSha: OLD }))]);
    expect(both.map((answer) => answer.kind)).toStrictEqual(['ok', 'ok']);
    expect(methodsOf(parts).filter((method) => method === 'fetch')).toHaveLength(2);
  });

  it('[ADWB-04] a failed fetch and a base ref that is known locally: the step goes on with the local ref, reads the clone and names the failure (exceptional)', async () => {
    const parts = testDeps({ git: { head: OLD, remote: { 'origin/main': NEW } } });
    parts.git.failNext('fetch', 'no network', 'fetch failed');
    const answer = await run(standStepOf(contextOf(parts), [])({ startSha: OLD }));
    expect(answer.kind).toBe('ok');
    expect(answer.kind === 'ok' ? answer.value.fetchFailed : undefined).toBe('no network');
    expect(methodsOf(parts).filter((method) => method === 'fetch')).toHaveLength(1);
    expect(methodsOf(parts)).toContain('status');
  });
});
