import { describe, expect, it } from '@rstest/core';
import { isOutsidePull } from '../src/outside-cause.ts';

const passed = [{ status: 'success' }];
const key = (...paths: string[]) => ({ paths });
const facts = (files: readonly string[] | undefined, checks = passed) => ({ files, checks });

describe('a cause outside the pull request: unit tests generated from this BDD description: Given the keys of a failed run and the diff and checks of its pull request, When the job asks whether the cause is outside, Then only a run whose named files are all outside the diff and whose head passed counts', () => {
  it('[QFO-01] no named file in the diff and each check passed is outside (valid)', () => {
    expect(isOutsidePull([key('test/a.spec.ts')], facts(['src/b.ts']))).toBe(true);
  });

  it('[QFO-02] the spec of the failed test in the diff is not outside (invalid)', () => {
    expect(isOutsidePull([key('test/a.spec.ts')], facts(['x/test/a.spec.ts']))).toBe(false);
  });

  it('[QFO-03] a file of the output in the diff is not outside (invalid)', () => {
    const rc = key('test/lint-config/repo-scopes.spec.ts', '.oxlintrc.json');
    expect(isOutsidePull([rc], facts(['.oxlintrc.json']))).toBe(false);
  });

  it('[QFO-04] two keys with one in the pull request make the whole run not outside (invalid)', () => {
    const both = [key('test/a.spec.ts'), key('test/b.spec.ts')];
    expect(isOutsidePull(both, facts(['test/b.spec.ts']))).toBe(false);
  });

  it('[QFO-05] a key with no named file is not outside (invalid)', () => {
    expect(isOutsidePull([key()], facts(['src/b.ts']))).toBe(false);
  });

  it('[QFO-06] a failed or a pending check on the head is not outside (invalid)', () => {
    for (const status of ['failure', 'pending']) {
      const checks = [...passed, { status }];
      expect(isOutsidePull([key('a.ts')], facts(['b.ts'], checks))).toBe(false);
    }
  });

  it('[QFO-07] a file name matches in a longer path and not as a part of a name (invalid)', () => {
    const named = [key('test/a.spec.ts')];
    expect(isOutsidePull(named, facts(['packages/x/test/a.spec.ts']))).toBe(false);
    expect(isOutsidePull(named, facts(['packages/x/test/aa.spec.ts']))).toBe(true);
    expect(isOutsidePull(named, facts(['packages/x/latest/a.spec.ts']))).toBe(true);
  });

  it('[QFO-08] an empty diff or an unknown head is not outside (exceptional)', () => {
    expect(isOutsidePull([key('a.ts')], facts([]))).toBe(false);
    expect(isOutsidePull([key('a.ts')], facts(undefined))).toBe(false);
  });
});
