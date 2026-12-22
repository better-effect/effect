import { describe, expect, it } from '@rstest/core';
import { normalizedLine, roundCauseOf } from '../src/rounds.ts';

const SHA = 'd'.repeat(40);

describe('run report rounds: unit tests generated from this BDD description: Given line 3 of a work-order-N.md file, When the report normalizes and groups it, Then a sha becomes a marker and a number becomes N, a refused effect, a result file problem, a failed gate by its name and an input request each get their group, and any other line is other', () => {
  it('[ADRR-10] a 40 hex sha becomes <sha> and each number becomes N (valid)', () => {
    expect(normalizedLine(`sha= must be none, it is ${SHA} at line 12`)).toBe(
      'sha= must be none, it is <sha> at line N',
    );
  });

  it('[ADRR-11] a refused effect is grouped as refused effect with the effect number normalized (valid)', () => {
    expect(
      roundCauseOf(
        `Your result was refused: effect 3 (comment) was refused: sha= must be ${SHA}, it is none.`,
      ),
    ).toStrictEqual({
      group: 'refused effect',
      key: 'Your result was refused: effect N (comment) was refused: sha= must be <sha>, it is none.',
    });
  });

  it('[ADRR-12] result file problems and a dirty worktree are grouped as result file problems (valid)', () => {
    expect(
      roundCauseOf(
        'Your result was refused: Your result file has 2 problems (result round 1 of 5). Fix each one:',
      ).group,
    ).toBe('result file problems');
    expect(
      roundCauseOf(
        'Your result was refused: The worktree is not clean: commit your work, and keep the effect `push` in the result.',
      ).group,
    ).toBe('result file problems');
  });

  it('[ADRR-13] a failed gate is grouped by the name of the gate, with and without the doubled words (valid)', () => {
    expect(
      roundCauseOf(
        'The gate `The gate preflight failed: changed-lint did not report 0 findings` failed after your result',
      ),
    ).toStrictEqual({ group: 'gate failed', key: 'preflight' });
    expect(
      roundCauseOf('The gate `clean-room` failed after your result (result round 1 of 3).'),
    ).toStrictEqual({
      group: 'gate failed',
      key: 'clean-room',
    });
  });

  it('[ADRR-14] an input request is grouped as input request and an unknown line as other, cut to 90 characters (valid)', () => {
    expect(
      roundCauseOf('You asked for: scratch-worktree origin/main. The agent-director did it:').group,
    ).toBe('input request');
    const other = roundCauseOf(`Something else ${'x'.repeat(200)}`);
    expect(other.group).toBe('other');
    expect(other.key).toHaveLength(90);
  });

  it('[ADRR-15] an empty line is other with an empty key (exceptional)', () => {
    expect(roundCauseOf('')).toStrictEqual({ group: 'other', key: '' });
  });
});
