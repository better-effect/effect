import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noOkFlagUnionRule } from '../../src/rules/no-ok-flag-union.ts';

const ID = 'no-ok-flag-union';

const lines = (...rows: string[]): string => rows.join('\n');

function reported(name: string, code: string, column: number): InvalidCase {
  return {
    name,
    code,
    errors: [reportAt('okFlagUnion', 1, column, { name: 'Attempt' })],
    output: null,
  };
}

const invalid: InvalidCase[] = [
  reported(
    '[OFU-01] a generic alias of two object types with an `ok` flag is reported once, at its name',
    'type Attempt<V> = { ok: true; value: V } | { ok: false; error: unknown };',
    6,
  ),
  reported(
    '[OFU-02] an exported alias with readonly flags is reported at its name',
    'export type Attempt = { readonly ok: true } | { readonly ok: false };',
    13,
  ),
  reported(
    '[OFU-03] a quoted key and parentheses around the union do not hide the flag',
    "type Attempt = ({ 'ok': true } | { 'ok': false });",
    6,
  ),
  reported(
    '[OFU-04] another member next to the two flagged members does not exempt the alias',
    'type Attempt = { ok: true } | { ok: false } | undefined;',
    6,
  ),
  reported(
    '[OFU-10] an optional flag counts',
    'type Attempt = { ok?: true; value: string } | { ok?: false; error: unknown };',
    6,
  ),
  reported(
    '[OFU-11] a flagged member inside a nested union counts',
    'type Attempt = { ok: true } | ({ ok: false } | undefined);',
    6,
  ),
];

const valid: ValidCase[] = [
  {
    name: '[OFU-05] a read of `response.ok` and an object value with `ok` are not reported',
    code: lines(
      'export function read(response: Response): unknown {',
      '  const seen = response.ok;',
      '  if (response.ok) return seen;',
      '  return { ok: true };',
      '}',
    ),
  },
  {
    name: '[OFU-06] a flag typed `boolean` and a single object type are not reported',
    code: lines(
      'type Reply = { ok: boolean; status: number };',
      'type Done = { ok: true };',
      'type Either = { ok: boolean; status: number } | { ok: boolean; reason: string };',
    ),
  },
  {
    name: '[OFU-07] the `Result` of core, a union on `kind` and a union with one flagged member are not reported',
    code: lines(
      "import type { Result } from '@better-effect/core';",
      'type Loaded = Result<string, Error>;',
      "type Shape = { kind: 'circle'; r: number } | { kind: 'square'; s: number };",
      'type Partly = { ok: true; value: string } | { reason: string };',
    ),
  },
  {
    name: '[OFU-08] members with no flag to read are skipped without a crash',
    code: lines(
      'type Empty = {} | {};',
      'type Method = { ok(): true } | { ok(): false };',
      'type Indexed = { [key: string]: true } | { [key: string]: false };',
      "type Text = { ok: 'true' } | { ok: 'false' };",
      'type Untyped = { ok; value: string } | { ok; error: unknown };',
    ),
  },
  {
    name: '[OFU-12] a computed key does not count as the flag',
    code: "type Attempt = { ['ok']: true } | { ['ok']: false };",
  },
];

runRuleCases(
  'no-ok-flag-union',
  noOkFlagUnionRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-ok-flag-union options', () => {
  it('[OFU-09] the rule runs with an empty option list and rejects any option', () => {
    expect(acceptsOptions(ID, noOkFlagUnionRule, [])).toBe(true);
    expect(acceptsOptions(ID, noOkFlagUnionRule, [{}])).toBe(false);
    expect(acceptsOptions(ID, noOkFlagUnionRule, [{ keys: ['ok'] }])).toBe(false);
  });
});
