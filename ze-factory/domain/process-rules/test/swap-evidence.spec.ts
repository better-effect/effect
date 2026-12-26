import { describe, expect, it } from '@rstest/core';
import {
  closeEvidenceProblem,
  NO_EVIDENCE,
  saysNotNeeded,
  statesNoRedFiles,
} from '../src/swap-evidence.ts';
import { rowRules } from '../src/transition-rows.ts';

const URL = 'https://example.test/1';

describe('the evidence of a conclusion', () => {
  it('[SWE-01] a line that starts with "Not needed" is the conclusion, also as a heading or in bold (valid)', () => {
    for (const text of [
      'Not needed: done in #5',
      'text\n## Not needed',
      '**Not needed**: x',
      'Plan conclusion: this issue is not needed.',
    ]) {
      expect(saysNotNeeded(text)).toBe(true);
    }
  });

  it('[SWE-02] the words inside a sentence and an empty body are no conclusion (invalid)', () => {
    expect(saysNotNeeded('A second read is not needed here.')).toBe(false);
    expect(saysNotNeeded('')).toBe(false);
  });

  it('[SWE-03] a red-files block that names a path wins over the statement, with bold text too (exceptional)', () => {
    const plan = 'PLAN READY\n**RED files:** none\n<!-- red-files\na.json\n-->';
    expect(statesNoRedFiles('', plan)).toBe(false);
    expect(statesNoRedFiles('**RED files:** none', undefined)).toBe(true);
  });

  it('[SWE-04] each close row needs its own conclusion, and no other row closes from plan (valid, invalid)', () => {
    const verified = { ...NO_EVIDENCE, approvedEnd: { conclusion: 'verified', url: URL } } as const;
    const open = rowRules().filter((row) => closeEvidenceProblem(row, verified) === undefined);
    expect(open.map((row) => row.key)).toStrictEqual(['verify-confirm']);
    const none = rowRules().filter((row) => closeEvidenceProblem(row, NO_EVIDENCE) === undefined);
    expect(none).toStrictEqual([]);
  });
});
