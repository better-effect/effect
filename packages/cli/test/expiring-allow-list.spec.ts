import { describe, expect, it } from '@rstest/core';
import { allowListVerdict, parseAllowList, utcDate } from '../src/check/expiring-allow-list.ts';
import type { AllowListEntry } from '../src/check/expiring-allow-list.ts';

const entry = (name: string, until = '2027-01-31', reason = 'migration'): AllowListEntry => ({
  name,
  until,
  reason,
});

describe('cli/check/expiring-allow-list', () => {
  it('[AL-01] parses a valid allow-list entry', () => {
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

  it.each([
    ['{', 'list.json: not valid JSON'],
    ['{}', 'list.json: the top level must be a JSON array'],
    ['[1]', 'list.json: entry 0 is not an object'],
    [
      '[{"until":"2027-01-31","reason":"migration"}]',
      'list.json: entry 0: "name" must be a non-empty string',
    ],
    [
      '[{"name":"effect","until":"2027-01-31","reason":""}]',
      'list.json: entry 0: "reason" must be a non-empty string',
    ],
    [
      '[{"name":"effect","reason":"migration"}]',
      'list.json: entry 0: "until" must be a date YYYY-MM-DD, got nothing',
    ],
    [
      '[{"name":"effect","until":"31.01.2027","reason":"migration"}]',
      'list.json: entry 0: "until" must be a date YYYY-MM-DD, got "31.01.2027"',
    ],
    [
      '[{"name":"effect","until":"2027-02-30","reason":"migration"}]',
      'list.json: entry 0: "until" is not a calendar date: "2027-02-30"',
    ],
    [
      '[{"name":"effect","until":"2027-01-31","reason":"one"},{"name":"effect","until":"2027-02-01","reason":"two"}]',
      'list.json: entry 1: "name" effect is already listed in entry 0',
    ],
  ] as const)('[AL-02] rejects invalid allow-list text (%s)', (text, error) => {
    expect(parseAllowList(text, 'list.json')).toEqual({ entries: [], errors: [error] });
  });

  it('[AL-02] reports every invalid field and entry in input order', () => {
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

  it('[AL-02] accepts an early-year leap day', () => {
    expect(
      parseAllowList('[{"name":"effect","until":"0004-02-29","reason":"migration"}]', 'list.json'),
    ).toEqual({
      entries: [entry('effect', '0004-02-29')],
      errors: [],
    });
  });

  it.each([
    ['2027-01-30', { kind: 'error', entry: entry('effect', '2027-01-30') }],
    ['2027-01-31', { kind: 'warning', entry: entry('effect') }],
    ['2027-02-01', { kind: 'warning', entry: entry('effect', '2027-02-01') }],
  ] as const)('[AL-03] compares an allow-list date with today (%s)', (until, expected) => {
    expect(allowListVerdict('effect', [entry('effect', until)], '2027-01-31')).toEqual(expected);
  });

  it('[AL-03] matches exact names only', () => {
    expect(
      allowListVerdict('@effect/platform-node', [entry('@effect/platform')], '2027-01-31'),
    ).toEqual({
      kind: 'not-listed',
    });
  });

  it('[AL-04] returns the UTC date for dates expressed in different time zones', () => {
    expect(utcDate(new Date('2027-01-31T23:59:59.999Z'))).toBe('2027-01-31');
    expect(utcDate(new Date('2027-02-01T00:30:00+01:00'))).toBe('2027-01-31');
  });

  it('[AL-05] snapshots the entries array through a proxy once', () => {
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

  it('[AL-06] treats an entry with a throwing getter as a non-match', () => {
    const hostile: AllowListEntry = Object.defineProperty(entry('effect'), 'name', {
      get: () => new URL('!'),
    });
    expect(allowListVerdict('effect', [hostile], '2027-01-31')).toEqual({ kind: 'not-listed' });
  });

  it('[AL-07] reads changing entry getters only once', () => {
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
