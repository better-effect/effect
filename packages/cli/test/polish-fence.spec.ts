import { describe, expect, it } from '@rstest/core';
import { ON, SPEC_BEFORE, TEST_FILE, fake, outcomeOf, testRound } from './support/polish-fake.ts';

describe('[polish]', () => {
  it('[DL-56] a fence violation keeps the commits of earlier rounds', async () => {
    const f = fake({
      initial: 20,
      scripts: [{ after: 10 }, testRound("it('a', () => {\n  expect(f()).toEqual(1);\n});\n")],
    });
    const { result } = await outcomeOf(ON, f);
    expect(f.commits).toHaveLength(1);
    expect(f.discards).toHaveLength(1);
    expect(result.stoppedBecause).toBe('fence-violated');
    expect(result.rounds.map((r) => r.round)).toStrictEqual([1, 2]);
  });

  it('[DL-56] a test marked as tied to the old library may be rewritten and is listed', async () => {
    const file = 'test/legacy.spec.ts';
    const after = "it('a', () => {\n  expect(h()).toEqual(1);\n  expect(g()).toBe(2);\n});\n";
    const f = fake({
      initial: 1,
      scripts: [testRound(after, file)],
      marked: new Set([file]),
    });
    const { result, testsRewritten } = await outcomeOf(ON, f);
    expect(f.commits).toHaveLength(1);
    expect(testsRewritten).toHaveLength(1);
    expect(testsRewritten[0]?.file).toBe(file);
    expect(testsRewritten[0]?.testId).not.toBe('');
    expect(testsRewritten[0]?.reason).not.toBe('');
    expect(result.assertionsUnchanged).toBe(false);
  });

  it('[DL-56] a marked test still may not be skipped or deleted', async () => {
    const file = 'test/legacy.spec.ts';
    for (const after of [
      "it.skip('a', () => {\n  expect(f()).toEqual(1);\n  expect(g()).toBe(2);\n});\n",
      undefined,
    ]) {
      const f = fake({ initial: 1, scripts: [testRound(after, file)], marked: new Set([file]) });
      const { result, exitCode } = await outcomeOf(ON, f);
      expect(f.commits).toStrictEqual([]);
      expect(result.stoppedBecause).toBe('fence-violated');
      expect(exitCode).toBe(4);
    }
  });

  it('[DL-56] a test that is not marked and is only extended is fine', async () => {
    const f = fake({
      initial: 1,
      scripts: [
        {
          after: 0,
          changes: [
            { file: 'test/new.spec.ts', after: "it('n', () => {\n  expect(1).toBe(1);\n});\n" },
            { file: TEST_FILE, before: SPEC_BEFORE, after: `${SPEC_BEFORE}expect(h()).toBe(3);\n` },
            { file: 'src/x.ts', before: 'a', after: 'b' },
          ],
        },
      ],
    });
    const { result, testsRewritten } = await outcomeOf(ON, f);
    expect(f.commits).toHaveLength(1);
    expect(testsRewritten).toStrictEqual([]);
    expect(result.assertionsUnchanged).toBe(true);
  });

  it('[DL-31] an edit under the report folder is a fence violation with exit 1', async () => {
    const f = fake({
      initial: 1,
      scripts: [
        { after: 0, changes: [{ file: 'be-migration/report.json', before: '{}', after: '[]' }] },
      ],
    });
    const { result, exitCode } = await outcomeOf(ON, f);
    expect(f.discards).toHaveLength(1);
    expect(f.commits).toStrictEqual([]);
    expect(result.stoppedBecause).toBe('fence-violated');
    expect(exitCode).toBe(1);
  });
});
