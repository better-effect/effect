import { describe, expect, it } from '@rstest/core';
import { chooseSwitch } from '../src/pack-switch.ts';

const CLOSED = '- When the issue is closed: go back to your task.';
const BOTH =
  '- When it is "conflict" or "failed check", and a verdict came before it: read `p/r/both.md`.';
const GAP = '- When it is "plan gap": read `p/r/gap.md`.';
const CHANGES = '- When it is a verdict that requests changes: read `p/r/changes.md`.';
const SETTLED = '- When the marker is `SETTLED` and it asks for a change: read `p/r/settled.md`.';
const OTHER = '- Otherwise: read `p/r/other.md`.';
const LINES = [CLOSED, BOTH, GAP, CHANGES, SETTLED, OTHER];

describe('pack-switch: unit tests generated from this BDD description: Given the lines of a route by the newest marker, When the lines for one marker are chosen, Then a line with no further condition ends the choice (PSW-01), a line with a further condition keeps the last line too (PSW-02), an item with no marker follows only the lines that name no marker (PSW-03), a marker that no line names falls to the last line (PSW-04), and a condition of the last name of a list binds that name only (PSW-05)', () => {
  it('[PSW-01] follows the line of the marker and stops there, and shows the lines of a standing conflict or verdict (valid)', () => {
    const choice = chooseSwitch(LINES, 'plan-gap');
    expect(choice.followed).toStrictEqual([GAP]);
    expect(choice.shown).toStrictEqual([CLOSED, BOTH, GAP, CHANGES, OTHER]);
    expect(choice.left).toBe(1);
  });

  it('[PSW-02] follows a line with a further condition and the last line, because the condition can be false (valid)', () => {
    expect(chooseSwitch(LINES, 'settled').followed).toStrictEqual([SETTLED, CLOSED, OTHER]);
    expect(chooseSwitch(LINES, 'failed-check').followed).toStrictEqual([BOTH, CLOSED, OTHER]);
  });

  it('[PSW-03] an item with no marker shows and follows the lines that name no marker (exceptional)', () => {
    expect(chooseSwitch(LINES, undefined)).toStrictEqual({
      shown: [CLOSED, OTHER],
      followed: [CLOSED, OTHER],
      left: 4,
    });
  });

  it('[PSW-04] a marker that no line names follows the last line, and text that is no line of the list is skipped (invalid)', () => {
    expect(chooseSwitch([...LINES, 'a sentence'], 'pick').followed).toStrictEqual([CLOSED, OTHER]);
    expect(chooseSwitch([], 'pick')).toStrictEqual({ shown: [], followed: [], left: 0 });
  });

  it('[PSW-05] a condition after the last name of a comma list binds the last name only, and the names of a ready marker are known (valid)', () => {
    const list = '- When it is "conflict", or "merge withdrawn" with a reason: read `p/r/a.md`.';
    const ready = '- When it is "green ready", and its `sha=` is the head: read `p/r/b.md`.';
    expect(chooseSwitch([list, OTHER], 'conflict').followed).toStrictEqual([list]);
    expect(chooseSwitch([list, OTHER], 'merge-withdrawn').followed).toStrictEqual([list, OTHER]);
    expect(chooseSwitch([ready, OTHER], 'implementation-ready').followed).toStrictEqual([
      ready,
      OTHER,
    ]);
  });
});
