import { describe, expect, it } from '@rstest/core';
import { sampleOrder } from '@better-effect/zf-testkit';
import { workOrderProblems } from '../src/order-schema.ts';
import { plansAttributes } from '../src/planned-attributes.ts';

const HOW = '## How (one PR closes this issue)';

function listed(...lines: readonly string[]): boolean {
  return plansAttributes([HOW, '', ...lines].join('\n'));
}

describe('a plan that lists .gitattributes', () => {
  it('[PLG-01] a How heading names the file alone, with a line or a note, or beside another file (valid)', () => {
    for (const heading of [
      '### .gitattributes',
      '### `.gitattributes`',
      '### .gitattributes:12-14 (change)',
      '### 3. .gitattributes (change; one line)',
      '### .gitattributes and .oxfmtrc.json (change; one added line in each)',
      '### .oxfmtrc.json, .gitattributes',
      '### .gitattributes\r',
    ]) {
      expect(listed('### src/a.ts', heading)).toBe(true);
    }
  });

  it('[PLG-02] a note, a text line, another folder, another name and another section do not list it (invalid)', () => {
    for (const line of [
      '### src/a.ts (see .gitattributes)',
      'Change .gitattributes',
      '#### .gitattributes',
      '### src/.gitattributes',
      '### .gitattributes.md',
      '## Caveats\n### .gitattributes',
    ]) {
      expect(listed('### src/a.ts', line)).toBe(false);
    }
    expect(plansAttributes('')).toBe(false);
  });

  it('[PLG-03] [regression] the schema takes the flag and names a flag of another type (valid, invalid)', () => {
    expect(workOrderProblems(sampleOrder({ attributesPlanned: true }))).toStrictEqual([]);
    const problems = workOrderProblems({ ...sampleOrder(), attributesPlanned: 'yes' });
    expect(problems.join(' ')).toContain('attributesPlanned');
  });
});
