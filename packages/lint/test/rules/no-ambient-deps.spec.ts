import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noAmbientDepsRule } from '../../src/rules/no-ambient-deps.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  // @rule:no-ambient-deps @phase3 @catalogue:32 @fix:none @QG-10
  {
    name: '[no-ambient-deps] valid, reads through deps, literal constants, helper calls, builds and built-in classes are accepted',
    code: lines(
      "import { op } from '@better-effect/core';",
      "import { formatName } from './format';",
      'const LIMIT = 10;',
      "const NAMES = ['a', 'b'];",
      'const cache = new Map<string, number>();',
      'const sub = op()(async () => 1);',
      'function helper(x: number): number {',
      '  return x + LIMIT;',
      '}',
      'export const work = op()(async ({ deps, use }) => {',
      "  const rows = await deps.db.query('select 1');",
      '  await use(sub);',
      "  return [rows, formatName('a'), helper(1), NAMES.length, cache.size, Date.now(), Math.random()];",
      '});',
    ),
  },
  // @rule:no-ambient-deps @phase3 @catalogue:32 @fix:none @QG-10
  {
    name: '[no-ambient-deps] valid, writes outside an op body and airlock callbacks are not judged',
    code: lines(
      "import { airlock } from '@better-effect/core';",
      "import { Pool } from 'pg-lite';",
      'const db = new Pool({});',
      "const guard = airlock({ classify: () => 'defect' });",
      "export const query = guard(async () => db.query('select 1'));",
      'export function log(): void {',
      "  console.log(process.env['X']);",
      '}',
    ),
  },
  // @rule:no-ambient-deps @phase3 @catalogue:32 @fix:none @QG-10
  {
    name: '[no-ambient-deps] exceptional, a parameter or local that shadows an ambient name is not reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      "import { Pool } from 'pg-lite';",
      'const db = new Pool({});',
      'export const shadow = op()(async ({ console, db }) => {',
      '  const process = { env: {} };',
      '  console.log(db, process.env);',
      '});',
      'export const keep = db;',
    ),
  },
];

const invalid: InvalidCase[] = [
  // @rule:no-ambient-deps @phase3 @catalogue:32 @fix:none @QG-10
  {
    name: '[no-ambient-deps] a module-level client created with new and read in an op is reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      "import { Pool } from 'pg-lite';",
      'declare const cfg: object;',
      'const db = new Pool(cfg);',
      'export const find = op()(async () => {',
      "  return db.query('select 1');",
      '});',
    ),
    errors: [reportAt('ambientDep', 6, 10, { name: 'db' })],
    output: null,
  },
  // @rule:no-ambient-deps @phase3 @catalogue:32 @fix:none @QG-10
  {
    name: '[no-ambient-deps] a module-level client made by an imported factory is reported on every read',
    code: lines(
      "import { op } from '@better-effect/core';",
      "import { createClient } from 'http-kit';",
      'const client = createClient();',
      'export const call = op()(async () => {',
      '  client.warm();',
      "  return client.get('/x');",
      '});',
    ),
    errors: [
      reportAt('ambientDep', 5, 3, { name: 'client' }),
      reportAt('ambientDep', 6, 10, { name: 'client' }),
    ],
    output: null,
  },
  // @rule:no-ambient-deps @phase3 @catalogue:32 @fix:none @QG-10
  {
    name: '[no-ambient-deps] a client made by a member of an imported namespace is reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      "import * as lib from 'wire-kit';",
      "const link = lib.connect('main');",
      'export const send = op()(async () => {',
      "  return link.send('x');",
      '});',
    ),
    errors: [reportAt('ambientDep', 5, 10, { name: 'link' })],
    output: null,
  },
  // @rule:no-ambient-deps @phase3 @catalogue:32 @fix:none @QG-10
  {
    name: '[no-ambient-deps] process.env in an op body is reported on process',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const key = op()(async () => {',
      '  const value = 1;',
      "  return process.env['API_KEY'] ?? value;",
      '});',
    ),
    errors: [reportAt('ambientDep', 4, 10, { name: 'process' })],
    output: null,
  },
  // @rule:no-ambient-deps @phase3 @catalogue:32 @fix:none @QG-10
  {
    name: '[no-ambient-deps] console in an op body is reported, the logger comes from deps',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const say = op()(async ({ deps }) => {',
      '  console.log(deps.name);',
      '});',
    ),
    errors: [reportAt('ambientDep', 3, 3, { name: 'console' })],
    output: null,
  },
  // @rule:no-ambient-deps @phase3 @catalogue:32 @fix:none @QG-10
  {
    name: '[no-ambient-deps] a read inside a callback nested in the op body is reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const each = op()(async () => {',
      '  [1, 2].forEach((n) => console.log(n));',
      '});',
    ),
    errors: [reportAt('ambientDep', 3, 25, { name: 'console' })],
    output: null,
  },
  // @rule:no-ambient-deps @phase3 @catalogue:32 @fix:none @QG-10
  {
    name: '[no-ambient-deps] option allow lets a listed name be read',
    code: lines(
      "import { op } from '@better-effect/core';",
      "import { Pool } from 'pg-lite';",
      'const db = new Pool({});',
      'const other = new Pool({});',
      'export const mixed = op()(async () => {',
      "  other.query('x');",
      "  db.query('y');",
      "  console.log('z');",
      '});',
    ),
    options: [{ allow: ['db', 'console'] }],
    errors: [reportAt('ambientDep', 6, 3, { name: 'other' })],
    output: null,
  },
  // @rule:no-ambient-deps @phase3 @catalogue:32 @fix:none @QG-10
  {
    name: '[no-ambient-deps] option globals replaces the list, but process.env stays reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const reads = op()(async () => {',
      '  window.scrollTo(0, 0);',
      "  const e = process.env['MODE'];",
      '  console.log(e);',
      '});',
    ),
    options: [{ globals: ['window'] }],
    errors: [
      reportAt('ambientDep', 3, 3, { name: 'window' }),
      reportAt('ambientDep', 4, 13, { name: 'process' }),
    ],
    output: null,
  },
  // @rule:no-ambient-deps @phase3 @catalogue:32 @fix:none @QG-10
  {
    name: '[no-ambient-deps] same output in all hosts',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const shout = op()(async () => {',
      "  const message = 'hi';",
      '  console.error(message);',
      '});',
    ),
    errors: [reportAt('ambientDep', 4, 3, { name: 'console' })],
    output: null,
  },
];

runRuleCases(
  'no-ambient-deps',
  noAmbientDepsRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-ambient-deps options', () => {
  it('[no-ambient-deps] accepts no option and both lists', () => {
    expect(acceptsOptions('no-ambient-deps', noAmbientDepsRule, [])).toBe(true);
    expect(
      acceptsOptions('no-ambient-deps', noAmbientDepsRule, [
        { allow: ['db'], globals: ['window'] },
      ]),
    ).toBe(true);
  });
  it('[no-ambient-deps] rejects a string, an empty entry and an unknown property', () => {
    expect(acceptsOptions('no-ambient-deps', noAmbientDepsRule, [{ allow: 'db' }])).toBe(false);
    expect(acceptsOptions('no-ambient-deps', noAmbientDepsRule, [{ globals: [''] }])).toBe(false);
    expect(acceptsOptions('no-ambient-deps', noAmbientDepsRule, [{ other: true }])).toBe(false);
  });
});
