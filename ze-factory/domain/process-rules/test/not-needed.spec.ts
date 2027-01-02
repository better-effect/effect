import { describe, expect, it } from '@rstest/core';
import { concludesNotNeeded, isMarkerOf } from '../src/index.ts';

describe('not needed: unit tests generated from this BDD description: Given the texts of plans and markers, When the runner or a job reads them, Then only the forms of today count', () => {
  it('[PNN-01] [regression] the forms of "not needed" that count today: with a heading, with "Conclusion:", with "This issue is" (valid)', () => {
    const texts = [
      '## Not needed',
      'Not needed: the docs say it',
      'Conclusion: not needed',
      '### Plan conclusion: Not needed',
      'This issue is not needed.',
    ];
    expect(texts.map(concludesNotNeeded)).toStrictEqual(texts.map(() => true));
  });

  it('[PNN-02] [regression] a list item, "is not needed" inside a sentence and "not neededx" do not count (invalid)', () => {
    const texts = ['- not needed', 'The port is not needed here.', 'not neededx', ''];
    expect(texts.map(concludesNotNeeded)).toStrictEqual(texts.map(() => false));
  });

  it('[PNN-03] [regression] issue=#12 in the first three lines names issue 12, and no such text names each issue (valid)', () => {
    const named = 'VERDICT: APPROVED\nissue=#12';
    expect([isMarkerOf(named, 12), isMarkerOf(named, 13)]).toStrictEqual([true, false]);
    expect(isMarkerOf('VERDICT: APPROVED', 13)).toBe(true);
    expect(isMarkerOf('a\nb\nc\nissue=#12', 13)).toBe(true);
  });
});
