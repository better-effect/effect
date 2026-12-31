import { describe, expect, it } from '@rstest/core';
import { sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { drainingLine } from '../src/stop-policy.ts';
import type { StopSignal } from '../src/steps.ts';
import { build, drive } from './support/drive.ts';
import { done } from './support/quiet-steps.ts';

const CAP: StopSignal = {
  kind: 'drain',
  by: 'cap',
  reason: 'cap',
  why: '--max-minutes 60 reached',
};

describe('loop drain note: unit tests generated from this BDD description: Given a drain that a cap started, When a person presses ctrl+c once, Then the runner prints once that it already drains, with the cause, and a second signal stops now with no such line', () => {
  it('[ADLP-42] a first ctrl+c during a cap drain prints that the drain is on, once, and the second signal prints nothing more of it (valid)', async () => {
    const parts = build(
      {
        capsReached: () => CAP,
        drain: () => done('running' as const),
      },
      sampleState({ slots: [sampleSlot({ phase: 'running', run: sampleRun() })] }),
    );
    const driven = drive(parts);
    await driven.tick();
    await driven.tick();
    const lines = (): string[] => parts.log.lines.filter((text) => text.includes('already drains'));
    expect(lines()).toStrictEqual([]);
    parts.signals.send('SIGINT');
    await driven.tick();
    await driven.tick();
    expect(lines()).toStrictEqual([`contribute  ${drainingLine(CAP.why)}`]);
    parts.signals.send('SIGINT');
    expect(await driven.until(() => driven.end() !== undefined)).toBe(true);
    expect(lines()).toHaveLength(1);
  });
});
