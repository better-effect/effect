import { describe, expect, it } from '@rstest/core';
import { sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { drive, TEXTS } from './support/drive.ts';
import type { Driven } from './support/drive.ts';
import { done, quietSteps } from './support/quiet-steps.ts';
import { testDeps } from './support/context.ts';
import type { TestDeps } from './support/context.ts';

const LIVE = sampleSlot({ phase: 'running', run: sampleRun() });

function rig(drain: 'empty' | 'running'): { readonly parts: TestDeps; readonly driven: Driven } {
  const parts = testDeps({
    steps: { ...quietSteps(), drain: () => done(drain) },
    texts: TEXTS,
    state: sampleState({ slots: [LIVE] }),
  });
  return { parts, driven: drive(parts) };
}

const endsOf = (parts: TestDeps): readonly unknown[] =>
  parts.log.events.filter((event) => event.event === 'stop-ended').map((event) => event.detail);

describe('stop note: unit tests generated from this BDD description: Given a runner with a live claim, When a drain or a stop now ends, Then the event log holds one stop-ended with the kind, the reason, the exit code, the time since the first ask and the live claims, and a runner with no stop or with a drain that goes on writes none', () => {
  it('[ADSPE-01] a drain that is empty writes its end once (valid)', async () => {
    const { parts, driven } = rig('empty');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
    expect(endsOf(parts)).toMatchObject([{ kind: 'drain', reason: 'drain', live: 1 }]);
  });

  it('[ADSPE-02] a drain that goes on writes no end, and the stop now that replaces it writes one with the time since the first ask (invalid, valid)', async () => {
    const { parts, driven } = rig('running');
    parts.signals.send('SIGINT');
    await driven.until(() => false, 4);
    expect(endsOf(parts)).toStrictEqual([]);
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
    const ends = endsOf(parts);
    expect(ends).toMatchObject([{ kind: 'now', reason: 'now' }]);
    expect(JSON.stringify(ends)).toMatch(/"ms":[1-9]\d*/u);
  });
});
