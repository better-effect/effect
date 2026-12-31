import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { heldLimitsFromFile, heldLimitsOfText } from '../src/index.ts';

describe('held limits of the limits file: unit tests generated from this BDD description: Given the text of the limits file, When the pick tool reads its two WIP lines, Then a number is the limit, a line that is not there is no limit, a line with no number holds all new work, and a file that is not there is no limit', () => {
  it('[LFL-01] two lines with a number give the two limits (valid)', () => {
    expect(heldLimitsOfText('- `wip-plan`: 15. x\n- `wip-code`: 0. y')).toStrictEqual({
      plan: 15,
      code: 0,
    });
  });

  it('[LFL-02] a line with no whole number holds all new work, as the runner does (invalid)', () => {
    expect(heldLimitsOfText('- `wip-plan`: -1. x\n- `wip-code`: many. y')).toStrictEqual({
      plan: 0,
      code: 0,
    });
  });

  it('[LFL-03] no line and no file are no limit (exceptional)', () => {
    expect(heldLimitsOfText('- `lease`: 30 minutes.')).toStrictEqual({
      plan: undefined,
      code: undefined,
    });
    expect(heldLimitsFromFile(path.join(import.meta.dirname, 'no-such-file.md'))).toStrictEqual({});
  });
});
