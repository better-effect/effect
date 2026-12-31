import { describe, expect, it } from '@rstest/core';
import { byText, isClaim, makerOf, markerText, runOf } from '../src/model/markers.ts';

describe('marker sentences: unit tests generated from this BDD description: Given the first line of a comment of the tracker, When the bridge reads it as a marker, Then a known marker becomes one plain sentence with the fields that the line has, a line of the runner and a line that is no marker give nothing, and an unknown marker stays as written', () => {
  it('[MK-01] an author marker names the round, and its maker is the worker and the model of the line (valid)', () => {
    const plan = 'PLAN READY round=1 planner=valorkin/mac/hd-worker-9 model=claude-opus-5-5';
    expect(markerText(plan)).toBe('The plan is ready (round 1).');
    expect(makerOf(plan)).toEqual({ worker: 'valorkin/mac/hd-worker-9', model: 'claude-opus-5-5' });
    expect(markerText('RED READY round=2 worker=vl-luna-4 model=gpt-6-luna sha=abc')).toBe(
      'The failing tests are ready (round 2).',
    );
    expect(markerText('GREEN READY round=3 worker=w1 model=m1 sha=abc')).toBe(
      'The code is ready (round 3).',
    );
  });

  it('[MK-08] the maker reads as worker, model, computer and account, and each absent part is left out (valid, invalid, exceptional)', () => {
    const full = { worker: 'me/mac/w9', model: 'm9' };
    expect(byText(full, 'me')).toBe('by w9 (m9) on mac, a runner of me');
    expect(byText({ worker: 'vl-2', model: undefined }, 'vika')).toBe('by vl-2, a runner of vika');
    expect(byText({ worker: undefined, model: 'm1' }, 'vika')).toBe('by a runner of vika');
    expect(byText({ worker: undefined, model: undefined }, '')).toBe('');
    expect(makerOf('VERDICT: APPROVED')).toEqual({ worker: undefined, model: undefined });
    expect(isClaim('CLAIM stage=plan worker=w')).toBe(true);
    expect(isClaim('RECLAIM x')).toBe(false);
  });

  it('[MK-02] a marker with no field keeps the sentence and drops the part of the absent field (valid, invalid)', () => {
    expect(markerText('PLAN READY')).toBe('The plan is ready.');
    expect(markerText('PLAN READY round=2')).toBe('The plan is ready (round 2).');
    expect(markerText('CI RED')).toBe('A check failed.');
    expect(markerText('PICK vendor=x')).toBe('PICK vendor=x');
  });

  it('[MK-03] a verdict, a queue line and a conflict are one sentence each (valid)', () => {
    expect(markerText('VERDICT: APPROVED')).toBe('The reviewer approved it.');
    expect(markerText('VERDICT: CHANGES_REQUESTED')).toBe('The reviewer asked for changes.');
    expect(markerText('QUEUED sha=3219af4ead67')).toBe('It is in the merge queue.');
    expect(markerText('MERGE CONFLICT')).toBe('The branch has a merge conflict.');
    expect(markerText('NEEDS-HUMAN escalation stage=green runs=3')).toBe('It needs a person.');
  });

  it('[MK-04] a marker with free text keeps that text after the sentence (valid)', () => {
    expect(markerText('PLAN GAP: a.json, b.json — the sheet imports them')).toBe(
      'The plan misses files: a.json, b.json — the sheet imports them.',
    );
    expect(markerText('PLAN GAP (lint): a.ts, b.ts')).toBe('The plan misses files: a.ts, b.ts.');
    expect(markerText('CI RED tools:lint')).toBe('A check failed: tools:lint.');
    expect(markerText('ANSWER (owner, 2026-12-23): Q464 A')).toBe('The owner answered: Q464 A.');
    expect(
      markerText('PICK option=A vendor=x model=m run=r order=A,B confidence=high: one path'),
    ).toBe('A model picked option A with high confidence: one path.');
    expect(markerText('DECIDED BY MODELS option=B')).toBe('The models decided: option B.');
  });

  it('[MK-05] a question heading and the question marker are a question for the owner (valid)', () => {
    expect(markerText('## Q485: Which cases? (#504, P1)')).toBe(
      'A question waits for the owner: Q485: Which cases? (#504, P1)',
    );
    expect(markerText('QUESTION')).toBe('A question waits for the owner.');
  });

  it('[MK-06] a line of the runner, a plain comment and an empty line are no note (invalid, exceptional)', () => {
    for (const line of [
      'CLAIM stage=plan worker=w',
      'RELEASED stage=plan worker=w reason=done',
      'TRACE worker=w outcome=completed',
      'CONTRIBUTE START 2026-12-23',
      'thanks, looks good',
      'plan ready',
      '',
    ]) {
      expect(markerText(line)).toBeUndefined();
    }
  });

  it('[MK-07] a marker that the list does not know stays as written (exceptional)', () => {
    expect(markerText('NEW MARKER x=1')).toBe('NEW MARKER x=1');
  });

  it('[MK-09] a trace line is a run with its maker, its issue, its outcome, its tokens, its cost and its time (valid)', () => {
    const run = runOf(
      'TRACE worker=me/mac/w9 model=m9 run=r outcome=handed-off off-path=3 tokens=5020851 cost=2.7345 issue=334 stage=plan agent-s=725',
    );
    expect(run).toEqual({
      maker: { worker: 'me/mac/w9', model: 'm9' },
      issue: 334,
      stage: 'plan',
      told: 'did its part and handed the work on (plan)',
      cost: '5.0M tokens, $2.73',
      time: '12 min',
    });
    expect(
      runOf('TRACE worker=w outcome=completed tokens=7649 cost=0.0031 agent-s=40'),
    ).toMatchObject({ told: 'finished the work', cost: '8k tokens, $0.00', time: '40 s' });
    expect(runOf('TRACE worker=w outcome=failed tokens=12 cost=unpriced')).toMatchObject({
      told: 'failed',
      cost: '12 tokens, no price for this model',
      time: undefined,
    });
  });

  it('[MK-10] a trace with no usage has no cost, an unknown outcome is named, and another line is no run (invalid, exceptional)', () => {
    expect(runOf('TRACE worker=w outcome=blocked tokens=unknown cost=unknown')).toEqual({
      maker: { worker: 'w', model: undefined },
      issue: undefined,
      stage: undefined,
      told: 'stopped, because the work is blocked',
      cost: undefined,
      time: undefined,
    });
    expect(runOf('TRACE worker=w outcome=new-kind issue=x')?.told).toBe('ended its run: new-kind');
    expect(runOf('TRACE worker=w')?.told).toBe('ended its run: unknown');
    expect(runOf('CLAIM stage=plan worker=w')).toBeUndefined();
    expect(runOf('')).toBeUndefined();
  });
});
