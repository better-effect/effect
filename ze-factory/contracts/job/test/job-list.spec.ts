import { describe, expect, it } from '@rstest/core';
import {
  askModel,
  jobOf,
  partnerIn,
  vendorLineOf,
  vendorPairOf,
  vendorPairsOf,
} from '../src/index.ts';
import type { JobPlugin } from '../src/index.ts';

const LEAD: JobPlugin = { name: 'lead', fallbackMinutes: 5, prepare: askModel };
const CHECK: JobPlugin = {
  name: 'check',
  fallbackMinutes: 15,
  otherVendorThan: 'lead',
  prepare: askModel,
};
const ALONE: JobPlugin = { name: 'alone', fallbackMinutes: 10, prepare: askModel };
const PLUGINS = [LEAD, CHECK, ALONE];

describe('the list of the jobs', () => {
  it('[JCT-01] a job is found by its name, and an unknown name gives nothing (valid, invalid)', () => {
    expect(jobOf(PLUGINS, 'check')).toBe(CHECK);
    expect(jobOf(PLUGINS, 'chec')).toBeUndefined();
    expect(jobOf([], 'lead')).toBeUndefined();
  });

  it('[JCT-02] one job names the pair and both jobs of the pair find it, and a job with no rule has none (valid, invalid)', () => {
    const pair = { job: 'check', other: 'lead' };
    expect(vendorPairsOf(PLUGINS)).toStrictEqual([pair]);
    expect(vendorPairOf(PLUGINS, 'check')).toStrictEqual(pair);
    expect(vendorPairOf(PLUGINS, 'lead')).toStrictEqual(pair);
    expect(vendorPairOf(PLUGINS, 'alone')).toBeUndefined();
    expect(partnerIn(pair, 'check')).toBe('lead');
    expect(partnerIn(pair, 'lead')).toBe('check');
  });

  it('[JCT-03] the vendor line names the job of the rule first (valid)', () => {
    expect(vendorLineOf({ job: 'check', other: 'lead' })).toBe(
      'the check runs on a model of another vendor than the lead',
    );
  });
});
