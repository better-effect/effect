import { describe, expect, it } from '@rstest/core';
import { askModel, vendorPairsOf } from '@better-effect/zf-job-contract';
import { JOB_NAMES, JOBS } from '../src/index.ts';

describe('the jobs of the registry', () => {
  it('[ZFR-24] [regression] the jobs stand in the order of the start, each name is valid and stands once (valid)', () => {
    expect(JOB_NAMES).toStrictEqual(JOBS.map((job) => job.name));
    expect(JOB_NAMES).toStrictEqual([
      'sweep',
      'watch',
      'polish',
      'heal',
      'triage',
      'main-care',
      'pr-care',
      'close-finished',
      'questions',
      'review-learning',
      'test-care',
    ]);
    expect(JOB_NAMES.every((name) => /^[a-z][a-z0-9-]{0,19}$/u.test(name))).toBe(true);
    expect(new Set(JOB_NAMES).size).toBe(JOB_NAMES.length);
  });

  it('[ZFR-25] each interval is a whole number of 1 to 1440 minutes, and the jobs of a vendor pair are registered (valid)', () => {
    for (const { fallbackMinutes } of JOBS) {
      expect(Number.isInteger(fallbackMinutes)).toBe(true);
      expect(fallbackMinutes).toBeGreaterThanOrEqual(1);
      expect(fallbackMinutes).toBeLessThanOrEqual(1440);
    }
    expect(vendorPairsOf(JOBS)).toStrictEqual([{ job: 'watch', other: 'sweep' }]);
  });

  it('[ZFR-5283-1] the triage of the list makes its own input and has work between two passes (valid)', () => {
    const triage = JOBS.find(({ name }) => name === 'triage');
    expect(triage?.between).toBeDefined();
    expect(triage?.prepare).not.toBe(askModel);
  });

  it('[ZFR-5730-1] [regression] polish prepares its own input (valid)', () => {
    const polish = JOBS.find((job) => job.name === 'polish');
    expect(polish?.prepare).toBeTypeOf('function');
    expect(polish?.prepare).not.toBe(askModel);
  });
});
