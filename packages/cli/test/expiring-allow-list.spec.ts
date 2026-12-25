import { describe, expect, it } from '@rstest/core';
import { allowListVerdict, parseAllowList, utcDate } from '../src/check/expiring-allow-list.ts';
import type { AllowListEntry, ParsedAllowList } from '../src/check/expiring-allow-list.ts';

const entry = (name: string, until = '2027-01-31', reason = 'migration'): AllowListEntry => ({
  name,
  until,
  reason,
});

const parse = (text: string): ParsedAllowList => parseAllowList(text, 'list.json');
const rejected = (error: string): ParsedAllowList => ({ entries: [], errors: [error] });

describe('cli/check/expiring-allow-list', () => {
  it('[XAL-01] parses a valid allow-list entry', () => {
    expect(
      parseAllowList(
        '[{"name":"effect","until":"2027-01-31","reason":"migration of the billing service"}]',
        'list.json',
      ),
    ).toEqual({
      entries: [entry('effect', '2027-01-31', 'migration of the billing service')],
      errors: [],
    });
  });

  it('[XAL-02] rejects text that is not JSON', () => {
    expect(parse('{')).toEqual(rejected('list.json: not valid JSON'));
  });

  it('[XAL-03] rejects a top level that is not an array', () => {
    expect(parse('{}')).toEqual(rejected('list.json: the top level must be a JSON array'));
  });

  it('[XAL-04] rejects an entry that is not an object', () => {
    expect(parse('[1]')).toEqual(rejected('list.json: entry 0 is not an object'));
  });

  it('[XAL-05] rejects an entry without a name', () => {
    const parsed = parse('[{"until":"2027-01-31","reason":"migration"}]');
    expect(parsed).toEqual(rejected('list.json: entry 0: "name" must be a non-empty string'));
  });

  it('[XAL-06] rejects an entry with an empty reason', () => {
    const parsed = parse('[{"name":"effect","until":"2027-01-31","reason":""}]');
    expect(parsed).toEqual(rejected('list.json: entry 0: "reason" must be a non-empty string'));
  });

  it('[XAL-07] rejects an entry without an expiry date', () => {
    const parsed = parse('[{"name":"effect","reason":"migration"}]');
    expect(parsed).toEqual(
      rejected('list.json: entry 0: "until" must be a date YYYY-MM-DD, got nothing'),
    );
  });

  it('[XAL-08] rejects an expiry date in another date format', () => {
    const parsed = parse('[{"name":"effect","until":"31.01.2027","reason":"migration"}]');
    expect(parsed).toEqual(
      rejected('list.json: entry 0: "until" must be a date YYYY-MM-DD, got "31.01.2027"'),
    );
  });

  it('[XAL-09] rejects an expiry date that is not in the calendar', () => {
    const parsed = parse('[{"name":"effect","until":"2027-02-30","reason":"migration"}]');
    expect(parsed).toEqual(
      rejected('list.json: entry 0: "until" is not a calendar date: "2027-02-30"'),
    );
  });

  it('[XAL-10] rejects a second entry with the same name', () => {
    const parsed = parse(
      '[{"name":"effect","until":"2027-01-31","reason":"one"},{"name":"effect","until":"2027-02-01","reason":"two"}]',
    );
    expect(parsed).toEqual(
      rejected('list.json: entry 1: "name" effect is already listed in entry 0'),
    );
  });

  it('[XAL-11] reports every invalid field and entry in input order', () => {
    expect(
      parseAllowList(
        '[{"name":"","until":"2027-02-30","reason":""},{"name":"effect","until":"bad","reason":"ok"}]',
        'list.json',
      ),
    ).toEqual({
      entries: [],
      errors: [
        'list.json: entry 0: "name" must be a non-empty string',
        'list.json: entry 0: "until" is not a calendar date: "2027-02-30"',
        'list.json: entry 0: "reason" must be a non-empty string',
        'list.json: entry 1: "until" must be a date YYYY-MM-DD, got "bad"',
      ],
    });
  });

  it('[XAL-12] accepts an early-year leap day', () => {
    expect(
      parseAllowList('[{"name":"effect","until":"0004-02-29","reason":"migration"}]', 'list.json'),
    ).toEqual({
      entries: [entry('effect', '0004-02-29')],
      errors: [],
    });
  });

  it('[XAL-13] gives an error for an entry that expired yesterday', () => {
    const expired = entry('effect', '2027-01-30');
    expect(allowListVerdict('effect', [expired], '2027-01-31')).toEqual({
      kind: 'error',
      entry: expired,
    });
  });

  it('[XAL-14] gives a warning for an entry that expires today', () => {
    const lastDay = entry('effect', '2027-01-31');
    expect(allowListVerdict('effect', [lastDay], '2027-01-31')).toEqual({
      kind: 'warning',
      entry: lastDay,
    });
  });

  it('[XAL-15] gives a warning for an entry that expires tomorrow', () => {
    const current = entry('effect', '2027-02-01');
    expect(allowListVerdict('effect', [current], '2027-01-31')).toEqual({
      kind: 'warning',
      entry: current,
    });
  });

  it('[XAL-16] matches exact names only', () => {
    expect(
      allowListVerdict('@effect/platform-node', [entry('@effect/platform')], '2027-01-31'),
    ).toEqual({
      kind: 'not-listed',
    });
  });

  it('[XAL-17] returns the UTC date for dates expressed in different time zones', () => {
    expect(utcDate(new Date('2027-01-31T23:59:59.999Z'))).toBe('2027-01-31');
    expect(utcDate(new Date('2027-02-01T00:30:00+01:00'))).toBe('2027-01-31');
  });

  it('[XAL-18] snapshots the entries array through a proxy once', () => {
    let reads = 0;
    const entries = new Proxy([entry('effect')], {
      get(target, property) {
        if (property === 'length') reads += 1;
        if (property === 'length') return target.length;
        if (property === '0') return target[0];
        return undefined;
      },
    });
    expect(allowListVerdict('effect', entries, '2027-01-31')).toEqual({
      kind: 'warning',
      entry: entry('effect'),
    });
    expect(reads).toBe(1);
  });

  it('[XAL-19] treats an entry with a throwing getter as a non-match', () => {
    const hostile: AllowListEntry = Object.defineProperty(entry('effect'), 'name', {
      get: () => new URL('!'),
    });
    expect(allowListVerdict('effect', [hostile], '2027-01-31')).toEqual({ kind: 'not-listed' });
  });

  it('[XAL-20] reads changing entry getters only once', () => {
    const reads = { name: 0, until: 0, reason: 0 };
    const changing: AllowListEntry = Object.defineProperties(entry('effect'), {
      name: { get: () => (++reads.name === 1 ? 'effect' : 'different') },
      until: { get: () => (++reads.until === 1 ? '2027-01-31' : '2020-01-01') },
      reason: { get: () => (++reads.reason === 1 ? 'migration' : 'changed') },
    });
    expect(allowListVerdict('effect', [changing], '2027-01-31')).toEqual({
      kind: 'warning',
      entry: entry('effect', '2027-01-31', 'migration'),
    });
    expect(reads).toEqual({ name: 1, until: 1, reason: 1 });
  });
});
