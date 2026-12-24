import { describe, expect, it } from '@rstest/core';
import type { ResultEffect } from '@better-effect/zf-model';
import { runBench, seedBench } from '../src/testkit/effects-bench.ts';
import { writes } from './review-kit.ts';

const BODIES = { 'bodies/0.md': 'SETTLED by DL-27: answer-plan-findings.\nThe rule settles it.' };
const settled: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'settled',
  bodyFile: 'bodies/0.md',
};
const remove = (label: string): ResultEffect => ({ kind: 'remove-label', label });

function benchOf(effects: readonly ResultEffect[], labels: readonly string[]) {
  return seedBench({ state: 'plan', labels, effects });
}

describe('remove-label: unit tests generated from this BDD description: Given a result that settles a question by a rule, When it removes wait:owner after its settled comment and the issue holds the label, Then the label is removed (RMV-01); When the settled comment is missing, Then the result is refused (RMV-02); When the label is another label, Then it is refused (RMV-03); When the issue lost the label meanwhile, Then it is refused and nothing is written (RMV-04)', () => {
  it('[RMV-01] a settled comment then remove-label wait:owner passes while the issue holds the label (valid)', async () => {
    const bench = benchOf([settled, remove('wait:owner')], ['stage:plan', 'wait:owner']);
    expect(await runBench(bench, BODIES)).toMatchObject({ kind: 'done', effectsDone: 2 });
    expect(writes(bench)).toStrictEqual(['postComment', 'removeLabel']);
    expect(bench.tracker.labelsOf(3562)).toStrictEqual(['stage:plan']);
  });

  it('[RMV-02] remove-label wait:owner with no settled comment before it is refused (invalid)', async () => {
    const bench = benchOf([remove('wait:owner')], ['stage:plan', 'wait:owner']);
    expect(await runBench(bench, BODIES)).toStrictEqual({
      kind: 'refused',
      index: 0,
      why: 'remove-label of wait:owner follows a settled comment of the same result',
    });
    expect(writes(bench)).toStrictEqual([]);
  });

  it('[RMV-03] remove-label of another label is refused (invalid)', async () => {
    const bench = benchOf([settled, remove('scope:x')], ['stage:plan', 'wait:owner', 'scope:x']);
    expect(await runBench(bench, BODIES)).toStrictEqual({
      kind: 'refused',
      index: 1,
      why: 'a result removes only the label wait:owner',
    });
    expect(writes(bench)).toStrictEqual([]);
  });

  it('[RMV-04] an issue that lost the label meanwhile refuses the effect and writes nothing (exceptional)', async () => {
    const bench = benchOf([settled, remove('wait:owner')], ['stage:plan']);
    expect(await runBench(bench, BODIES)).toStrictEqual({
      kind: 'refused',
      index: 1,
      why: 'the issue does not hold wait:owner',
    });
    expect(writes(bench)).toStrictEqual([]);
  });
});
