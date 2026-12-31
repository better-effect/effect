import { describe, expect, it } from '@rstest/core';
import { fenceCheck } from '../src/polish.ts';

describe('fenceCheck', () => {
  const dir = 'be-migration';
  const reason = 'tied to the old library internals (marked by the codemod)';

  it('flags each fence violation with its message', () => {
    const report = fenceCheck(
      [
        { file: 'be-migration/x.json', before: 'a', after: 'b' },
        { file: 'a.spec.ts', before: 'expect(1)' },
        { file: 'b.spec.ts', before: 'it("a", () => {})', after: 'it.skip("a", () => {})' },
        { file: 'c.spec.ts', before: 'expect(a).toBe(1)', after: 'expect(a).toBeTruthy()' },
        { file: 'src/app.ts', before: 'x', after: 'y' },
      ],
      new Set(),
      dir,
    );
    expect(report.violations).toStrictEqual([
      'be-migration/x.json: edit under the report folder be-migration',
      'a.spec.ts: test file deleted',
      'b.spec.ts: test skipped or marked todo',
      'c.spec.ts: matcher loosened',
      'c.spec.ts: assertion removed or changed',
    ]);
    expect(report.assertionsRemoved).toBe(true);
    expect(report.testsRewritten).toStrictEqual([]);
  });

  it('records marked tests as rewritten and rejects unmarked ones', () => {
    const marked = new Set(['m.spec.ts', 'n.spec.ts']);
    const report = fenceCheck(
      [
        { file: 'm.spec.ts', before: 'expect(1)', after: 'nothing' },
        { file: 'n.spec.ts', before: 'expect(1)', after: 'expect(1) // renamed' },
        { file: 'o.spec.ts', before: 'expect(1)', after: 'nothing' },
      ],
      marked,
      dir,
    );
    expect(report.testsRewritten).toStrictEqual([
      { file: 'm.spec.ts', testId: 'm.spec.ts', reason },
      { file: 'n.spec.ts', testId: 'n.spec.ts', reason },
    ]);
    expect(report.violations).toStrictEqual(['o.spec.ts: assertion removed or changed']);
  });
});
