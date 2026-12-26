import { cwd } from 'node:process';
import { describe, expect, it } from '@rstest/core';
import { noUnwrapAliasRule } from '../../src/rules/no-unwrap-alias.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';

const NAME = 'no-unwrap-alias';
const ALIAS = 'unwrapAlias';
const FILE = 'src/airlocks/edge.ts';
const CACHE_FILE = 'packages/cache/src/edge.ts';
const KERNEL_FILE = 'packages/kernel/src/result.ts';
const OPTIONS: unknown[] = [{ unwrapModules: ['packages/kernel/src/result'] }];

const lines = (...rows: readonly string[]): string => rows.join('\n');
const CORE = "import { unwrap } from '@better-effect/core';";
const NAMESPACE = "import * as be from '@better-effect/core';";

const allowed = (title: string, code: string, filename = FILE): ValidCase => ({
  name: `${title} (valid)`,
  filename,
  code,
  options: OPTIONS,
});

const reported = (
  title: string,
  code: string,
  line: number,
  column: number,
  name: string,
  filename = FILE,
): InvalidCase => ({
  name: `${title} (invalid)`,
  filename,
  code,
  errors: [reportAt(ALIAS, line, column, { name })],
  options: OPTIONS,
});

const valid: readonly ValidCase[] = [
  allowed(
    '[NUA-09] an imported unwrap exported under its own name is fine',
    lines(CORE, 'export { unwrap };'),
  ),
  allowed(
    '[NUA-10] an arrow function that forwards to unwrap is left to the other rules',
    lines(CORE, 'export const open = (result: never): unknown => unwrap(result);'),
  ),
  allowed(
    '[NUA-11] a local alias that is not exported is fine',
    lines(CORE, 'const open = unwrap;', 'export const value = open(load());'),
  ),
  allowed(
    '[NUA-12] an unwrap of another module may be renamed, imported or re-exported',
    lines(
      "import { unwrap } from 'other-lib';",
      'export { unwrap as open };',
      "export { unwrap as close } from 'other-lib';",
    ),
  ),
  allowed(
    '[NUA-13] a re-export of unwrap under its own name is fine',
    "export { unwrap } from '@better-effect/core';",
  ),
  allowed(
    '[NUA-14] the kernel file that defines unwrap reports nothing',
    lines(
      'function unwrap(result: never): unknown {',
      '  return result;',
      '}',
      'export { unwrap as open };',
    ),
    KERNEL_FILE,
  ),
  allowed(
    '[NUA-15] a type export of unwrap under another name is fine',
    lines(CORE, 'export type { unwrap as Open };'),
  ),
  allowed(
    '[NUA-16] an exported variable that is not a constant is not judged',
    lines(CORE, 'export let open = unwrap;'),
  ),
];

const invalid: readonly InvalidCase[] = [
  reported(
    '[NUA-01] an imported unwrap exported under another name is reported',
    lines(CORE, 'export { unwrap as open };'),
    2,
    20,
    'open',
  ),
  reported(
    '[NUA-02] unwrap exported as the default is reported',
    lines(CORE, 'export { unwrap as default };'),
    2,
    20,
    'default',
  ),
  reported(
    '[NUA-03] a renamed re-export from the core package is reported',
    "export { unwrap as open } from '@better-effect/core';",
    1,
    20,
    'open',
  ),
  reported(
    '[NUA-04] a renamed re-export from a relative path of a listed module is reported',
    "export { unwrap as open } from '../../kernel/src/result.ts';",
    1,
    20,
    'open',
    CACHE_FILE,
  ),
  reported(
    '[NUA-05] a local alias that a later statement exports is reported',
    lines(CORE, 'const open = unwrap;', 'export { open };'),
    3,
    10,
    'open',
  ),
  reported(
    '[NUA-06] an exported constant that holds unwrap is reported',
    lines(CORE, 'export const open = unwrap;'),
    2,
    14,
    'open',
  ),
  reported(
    '[NUA-07] an exported constant that holds unwrap of a namespace import is reported',
    lines(NAMESPACE, 'export const open = be.unwrap;'),
    2,
    14,
    'open',
  ),
  reported(
    '[NUA-08] an exported constant destructured from a namespace import is reported',
    lines(NAMESPACE, 'export const { unwrap: open } = be;'),
    2,
    24,
    'open',
  ),
];

runRuleCases(
  'no-unwrap-alias',
  noUnwrapAliasRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'], cwd: cwd() },
);

describe(`${NAME} options`, () => {
  it('[NUA-17] the schema takes a list of module names and refuses a text, an empty name and an unknown key', () => {
    const given: readonly unknown[] = [
      { unwrapModules: ['a'] },
      { unwrapModules: 'a' },
      { unwrapModules: [''] },
      { borderModules: ['a'] },
    ];
    expect(
      given.map((options) => acceptsOptions(NAME, noUnwrapAliasRule, [options])),
    ).toStrictEqual([true, false, false, false]);
  });
});
