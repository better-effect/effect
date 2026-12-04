import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noUnsafeTransientRule } from '../../src/rules/no-unsafe-transient.ts';

// The rule is syntax-only with no fix and no suggestion (`output: null`). The feature shows each source without
// its import line (Background): every case prepends it (`head`; imports that belong to a scenario are part of
// the head too), and the expected positions are located in the body text by `entry`, shifted by the head length.
const lines = (...rows: string[]): string => rows.join('\n');

const HEAD = ["import { airlock } from '@better-effect/core';"];

function valid1(name: string, body: readonly string[], head: readonly string[] = HEAD): ValidCase {
  return { name: `[no-unsafe-transient] ${name}`, code: lines(...head, ...body) };
}

type Id = 'transientUnjustified' | 'transientNotLiteral';
type Expect = readonly [id: Id, line: number, column: number];

function invalid1(
  name: string,
  body: readonly string[],
  errors: readonly Expect[],
  head: readonly string[] = HEAD,
): InvalidCase {
  return {
    name: `[no-unsafe-transient] ${name}`,
    code: lines(...head, ...body),
    errors: errors.map(([id, line, column]) => reportAt(id, head.length + line, column)),
    output: null,
  };
}

/** 1-based position of the first whole-word `name` at or after the first `transient` of the body. */
function entry(body: readonly string[], name: string, id: Id = 'transientUnjustified'): Expect {
  const first = body.findIndex((row) => row.includes('transient') && !row.includes('transient ='));
  if (first < 0) throw new Error('no transient list in body');
  for (let index = first; index < body.length; index += 1) {
    const row = body[index] ?? '';
    const mark = index === first ? row.indexOf('transient') : -1;
    const from = mark < 0 ? 0 : mark + 'transient'.length;
    const found = row
      .slice(from)
      .search(new RegExp(`(?<![\\w$])${name.replace(/\./g, '\\.')}(?![\\w$])`));
    if (found >= 0) return [id, index + 1, from + found + 1];
  }
  throw new Error(`entry not found: ${name}`);
}

const err = (name: string): string => `class ${name} extends Error {}`;
const flagged = (name: string, member = 'readonly transient = true as const'): string =>
  `class ${name} extends Error { ${member} }`;
const list = (entries: string, extra = ''): string =>
  `export const pg = airlock({ classify${extra}, transient: [${entries}] })`;
const stmt = (entries: string, wrapped: string): string =>
  `export const run = (db) => airlock({ classify, transient: [${entries}] })(() => ${wrapped})`;

const valid: ValidCase[] = [
  valid1('a listed class with the flag is valid', [
    'class ConnectionLost extends Error {',
    '  readonly transient = true as const',
    '}',
    list('ConnectionLost'),
  ]),
  valid1('the flag may be written without as const or as a static member', [
    flagged('A', 'readonly transient = true'),
    flagged('B', 'static transient = true'),
    list('A, B'),
  ]),
  valid1('the flag is inherited through a base class of the same file', [
    flagged('Base'),
    'class Child extends Base {}',
    list('Child'),
  ]),
  valid1(
    'a class that extends an imported base may inherit the flag',
    ['class Reset extends NetworkError {}', list('Reset')],
    [...HEAD, "import { NetworkError } from './errors.ts';"],
  ),
  valid1(
    'an imported class is silent',
    [list('ConnectionLost')],
    [...HEAD, "import { ConnectionLost } from './errors.ts';"],
  ),
  valid1('a member access or a same-file binding that is not a class is silent', [
    'const made = makeError()',
    list('errors.Timeout, made'),
  ]),
  valid1('a deadlock class on a transaction-level airlock is valid', [
    flagged('DeadlockDetected'),
    stmt('DeadlockDetected', 'db.transaction(work)'),
  ]),
  valid1(
    'a deadlock class on an airlock that is not invoked at once is valid',
    [list('DeadlockDetected')],
    [...HEAD, "import { DeadlockDetected } from './errors.ts';"],
  ),
  valid1('retry false switches the check off', [err('Boom'), list('Boom', ', retry: false')]),
  valid1('an empty list and an airlock without the property are valid', [
    'export const a = airlock({ classify, transient: [] })',
    'export const b = airlock({ classify })',
  ]),
  valid1('an object that is not an airlock argument is valid', [
    err('A'),
    'export const settings = defineSettings({ transient: [A] })',
  ]),
  valid1(
    'an airlock from another library is valid',
    [err('A'), 'export const x = airlock({ classify, transient: [A] })'],
    ["import { airlock } from 'some-other-lib';"],
  ),
];

const one = (
  name: string,
  body: readonly string[],
  target: string,
  head?: readonly string[],
): InvalidCase => invalid1(name, body, [entry(body, target)], head);

const commentBody = [
  err('ConnectionLost'),
  'export const pg = airlock({',
  '  classify,',
  '  transient: [',
  '    ConnectionLost, // safe: read-only',
  '  ],',
  '})',
];
const onlyBody = [
  flagged('Throttled'),
  err('Boom'),
  flagged('Busy'),
  list('Throttled, Boom, Busy'),
];
const spreadBody = [list('...common')];
const notLiteralBody = ['export const pg = airlock({ classify, transient: retryable })'];
const shorthandBody = ['export const pg = airlock({ classify, transient })'];

const invalid: InvalidCase[] = [
  one(
    'a listed class without the flag is reported',
    [err('ConnectionLost'), list('ConnectionLost')],
    'ConnectionLost',
  ),
  one(
    'a flag whose value is not true is reported',
    [flagged('ConnectionLost', 'readonly transient = false'), list('ConnectionLost')],
    'ConnectionLost',
  ),
  one('only the unflagged entries are reported', onlyBody, 'Boom'),
  one(
    'a base class of the same file without the flag does not help',
    [err('Base'), 'class Child extends Base {}', list('Child')],
    'Child',
  ),
  one(
    'a const bound to a class expression is checked like a class',
    ['const Reset = class extends Error {}', list('Reset')],
    'Reset',
  ),
  one(
    'a justification comment no longer silences an unflagged class',
    commentBody,
    'ConnectionLost',
  ),
  one(
    'a deadlock class on a statement-level airlock is reported',
    [flagged('DeadlockDetected'), stmt('DeadlockDetected', "db.query('update t set a = 1')")],
    'DeadlockDetected',
  ),
  one(
    'a serialization failure on a statement-level airlock is reported, whatever its case',
    [stmt('SerializationFailure', "db.query('select 1')")],
    'SerializationFailure',
    [...HEAD, "import { SerializationFailure } from './errors.ts';"],
  ),
  one(
    'an entry that is both unflagged and a deadlock is reported once',
    [err('DeadlockDetected'), stmt('DeadlockDetected', "db.query('x')")],
    'DeadlockDetected',
  ),
  invalid1('a transient value that is not an array literal', notLiteralBody, [
    entry(notLiteralBody, 'retryable', 'transientNotLiteral'),
  ]),
  invalid1('a shorthand transient property is not a literal list', shorthandBody, [
    ['transientNotLiteral', 1, shorthandBody.join('').indexOf('transient }') + 1],
  ]),
  invalid1('a spread element inside the list is not a literal entry', spreadBody, [
    ['transientNotLiteral', 1, (spreadBody[0] as string).indexOf('...common') + 1],
  ]),
  one(
    'as const around a literal list is looked through',
    [err('A'), 'export const pg = airlock({ classify, transient: [A] as const })'],
    'A',
  ),
  one(
    'an airlock imported under an alias is followed',
    [err('A'), 'export const x = gate({ classify, transient: [A] })'],
    'A',
    ["import { airlock as gate } from '@better-effect/core';"],
  ),
  one(
    'identical results on all hosts, no type information, idempotent',
    [err('A'), list('A')],
    'A',
  ),
];

runRuleCases(
  'no-unsafe-transient',
  noUnsafeTransientRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-unsafe-transient options', () => {
  it('[no-unsafe-transient] the rule takes no options', () => {
    expect(acceptsOptions('no-unsafe-transient', noUnsafeTransientRule, [])).toBe(true);
    expect(
      acceptsOptions('no-unsafe-transient', noUnsafeTransientRule, [{ marker: 'safe:' }]),
    ).toBe(false);
  });
});
