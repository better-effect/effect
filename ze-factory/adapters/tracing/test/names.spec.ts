import { describe, expect, it } from '@rstest/core';
import { opLabels, OTHER_OP, SLOT_TASK } from '../src/names.ts';

describe('the names of the spans: unit tests generated from this BDD description: Given the name of an op, When its label is asked for, Then a plain name stays, a guard is the task of a slot, a waiting op gives no span, and a name that is no plain word is replaced', () => {
  it('[TRNM-01] a plain name stays, and the index of an effect is left out (valid)', () => {
    const labels = opLabels();
    expect(labels('git.fetch')).toStrictEqual({ name: 'git.fetch', spans: true });
    expect(labels('order:tree').name).toBe('order:tree');
    expect(labels('effects:3:push').name).toBe('effects:push');
    expect(labels('git.fetch')).toBe(labels('git.fetch'));
  });

  it('[TRNM-02] a guard and a waiting op are counted and give no span (valid)', () => {
    const labels = opLabels();
    expect(labels('guard-w1')).toStrictEqual({ name: SLOT_TASK, spans: false });
    expect(labels('heavy-step').spans).toBe(false);
    expect(labels('loop-nap').spans).toBe(false);
  });

  it('[TRNM-03] a sentence, a path, a token and a long name become one other name (invalid)', () => {
    const labels = opLabels();
    const wrong = ['fix the bug', '/home/octo/x', `ghx_${'a1B2'.repeat(9)}`, 'a'.repeat(61), ''];
    expect(wrong.map((name) => labels(name).name)).toStrictEqual(wrong.map(() => OTHER_OP));
  });

  it('[TRNM-04] more names than the list keeps still get their label (exceptional)', () => {
    const labels = opLabels();
    for (let name = 0; name < 2001; name += 1) labels(`op-${String(name)}`);
    expect(labels('op-late')).toStrictEqual({ name: 'op-late', spans: true });
  });
});
