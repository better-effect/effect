import { describe, expect, it } from '@rstest/core';
import { check, pullOf } from '@better-effect/zf-process-rules/testkit';
import { failedChecksOf, failedChecksText, loggedFailures } from '../src/failed-checks.ts';
import { failedRuns } from '../src/inputs.ts';

const namesOf = (checks: Parameters<typeof loggedFailures>[0]): readonly string[] =>
  loggedFailures(checks).map((each) => each.name);

describe('failed-checks: unit tests generated from this BDD description: Given the checks of a PR, When the order names the failed ones, Then a failed job stands without the CI check that repeats it (ADFC-01), a failed CI with no failed job is named with the reason and never as none (ADFC-02, ADFC-03), a CI that fails only with Verdict gets no log and a CI with no reason gets one (ADFC-02, ADFC-03), and a PR with no failed CI says none (ADFC-04)', () => {
  it('[ADFC-01] a failed job is listed and CI, Verdict and review/verdict beside it are not (valid)', () => {
    const checks = [
      check('Unit tests', 'failure', 5),
      check('CI', 'failure', 5),
      check('Verdict', 'failure', 5),
      check('review/verdict', 'failure'),
    ];
    expect(failedChecksOf(pullOf({ checks }))).toStrictEqual(['Unit tests']);
    expect(namesOf(checks)).toStrictEqual(['Unit tests']);
    expect(failedChecksText(['Unit tests', 'Gates'])).toBe('Unit tests, Gates');
  });

  it('[ADFC-02] a CI that failed only with Verdict is named with its reason and has no log to read (valid)', () => {
    const checks = [check('Verdict', 'failure', 5), check('CI', 'failure', 5)];
    const names = failedChecksOf(pullOf({ checks }));
    expect(names).toStrictEqual(['Verdict', 'CI']);
    expect(failedChecksText(names)).toContain('Verdict, CI (`Verdict` fails until the code review');
    expect(failedChecksText(names)).toContain('do not ask for it');
    expect(failedRuns(checks)).toStrictEqual([]);
  });

  it('[ADFC-03] a CI that failed with no failed job and no failed Verdict is named and its log is read (exceptional)', () => {
    const checks = [check('Verdict', 'success', 5), check('CI', 'failure', 7)];
    const names = failedChecksOf(pullOf({ checks }));
    expect(names).toStrictEqual(['CI']);
    expect(failedChecksText(names)).toContain('Read its log in the inputs');
    expect(failedRuns(checks)).toStrictEqual([7]);
    expect(failedRuns([check('CI', 'failure', null)])).toStrictEqual([]);
  });

  it('[ADFC-04] no PR, no failed check, and a failed review status alone say none (invalid)', () => {
    expect(failedChecksOf(undefined)).toStrictEqual([]);
    expect(failedChecksOf(pullOf({ checks: [check('CI', 'pending')] }))).toStrictEqual([]);
    expect(failedChecksOf(pullOf({ checks: [check('review/verdict', 'failure')] }))).toStrictEqual(
      [],
    );
    expect(failedChecksText([])).toBe('none');
  });
});
