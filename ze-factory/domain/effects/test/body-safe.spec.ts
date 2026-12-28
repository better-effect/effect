import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import type { ResultEffect } from '@better-effect/zf-model';
import { runBench, seedBench } from '../src/testkit/effects-bench.ts';
import { SAMPLE_RUN_DIR } from '@better-effect/zf-testkit';

const BODY = 'bodies/0.md';
const COMMENT: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'plan-ready',
  bodyFile: BODY,
};

describe('safe body reads of the effects: unit tests generated from this BDD description: Given a result whose body file was a regular file at the intake, When the file is swapped for a link or a FIFO before the write, Then the effect is refused with the refusal text and nothing is posted (SFB-01, SFB-02), and a body above the cap is refused with its cap (SFB-03)', () => {
  it('[SFB-01] a body that became a link after the intake is refused and nothing is posted (invalid)', async () => {
    const bench = seedBench({
      effects: [COMMENT],
      special: { [path.join(SAMPLE_RUN_DIR, BODY)]: 'link' },
    });
    const end = await runBench(bench, { [BODY]: 'PLAN READY' });
    expect(end).toStrictEqual({
      kind: 'refused',
      index: 0,
      why: 'bodies/0.md is a link: write a regular file in the run folder',
    });
    expect(bench.tracker.commentsOf(3562).filter((c) => c.body === 'PLAN READY')).toStrictEqual([]);
  });

  it('[SFB-02] a body that is a FIFO is refused as not a regular file (exceptional)', async () => {
    const bench = seedBench({
      effects: [COMMENT],
      special: { [path.join(SAMPLE_RUN_DIR, BODY)]: 'fifo' },
    });
    const end = await runBench(bench, { [BODY]: 'PLAN READY' });
    expect(end).toStrictEqual({
      kind: 'refused',
      index: 0,
      why: 'bodies/0.md is not a regular file',
    });
  });

  it('[SFB-03] a body above the cap is refused with its cap (invalid)', async () => {
    const bench = seedBench({ effects: [COMMENT] });
    const end = await runBench(bench, { [BODY]: 'x'.repeat(65_537) });
    expect(end).toStrictEqual({
      kind: 'refused',
      index: 0,
      why: 'bodies/0.md holds more than 65536 bytes',
    });
  });
});
