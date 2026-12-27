import { cwd } from 'node:process';
import { noUnwrapAliasRule } from '../../src/rules/no-unwrap-alias.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';

const FILE = 'src/airlocks/edge.ts';
const NAMESPACE = "import * as be from '@better-effect/core';";

const KEYS: readonly string[] = [
  "'unwrap'",
  '`unwrap`',
  "'unwrap' as const",
  "'unwrap'!",
  "'unwrap' satisfies string",
  "<const>'unwrap'",
  '(`unwrap` as const)!',
];

const POSITIONS: readonly ((key: string) => string)[] = [
  (key) => `export const open = be[${key}];`,
  (key) => `export const open = be?.[${key}];`,
  (key) => `export const { [${key}]: open } = be;`,
  (key) => `const take = be[${key}]; export { take as open };`,
  (key) => `const { [${key}]: take } = be; export { take as open };`,
];

const EXTRA: readonly string[] = [
  'export const { [`unwrap`]: open = be.map } = be;',
  'const lib = be; export const { [`unwrap`]: open } = lib;',
  "const lib = be; export const open = lib['unwrap' as const];",
  'export const open = (be?.unwrap)!;',
  'export const open = be?.unwrap;',
];

const reported = (code: string, names: readonly string[]): InvalidCase => ({
  name: `${code} (invalid)`,
  filename: FILE,
  code: [NAMESPACE, code].join('\n'),
  errors: names.map((name) => ({ messageId: 'unwrapAlias', data: { name } })),
});

const allowed = (code: string): ValidCase => ({
  name: `${code} (valid)`,
  filename: FILE,
  code: [NAMESPACE, code].join('\n'),
});

const invalid: readonly InvalidCase[] = [
  ...KEYS.flatMap((key) => POSITIONS.map((position) => reported(position(key), ['open']))),
  ...EXTRA.map((code) => reported(code, ['open'])),
  reported('export const { unwrap: first, [`unwrap`]: second } = be;', ['first', 'second']),
];

const valid: readonly ValidCase[] = [
  allowed("const unwrap = 'map'; export const open = be[unwrap];"),
  allowed('export const open = be[key as never];'),
  allowed('export const { [key]: open } = be;'),
  allowed("export const open = be['map' as const];"),
  allowed("export const open = be[''];"),
  allowed('export const open = be[`un${part}`];'),
  allowed('export const open = be?.unwrap(load());'),
  allowed("export const unwrap = be['unwrap' as const];"),
];

runRuleCases(
  'no-unwrap-alias',
  noUnwrapAliasRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'], cwd: cwd() },
);
