import { cwd } from 'node:process';
import { noUnwrapAliasRule } from '../../src/rules/no-unwrap-alias.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';

const OPTIONS: unknown[] = [{ unwrapModules: ['packages/kernel/src/result'] }];
const HEAD = [
  "import { unwrap, unwrap as take } from '@better-effect/core';",
  "import * as be from '@better-effect/core';",
  'function init() { return 1; }',
];
const code = (row: string): string => [...HEAD, row].join('\n');

const reportedRows: readonly string[] = [
  'export const open = (init(), unwrap);',
  'export const open = (init(), take);',
  'export const open = (init(), be.unwrap);',
  'export const open = (init(), be)?.unwrap;',
  'export const open = (init(), init(), (init(), be?.unwrap)!);',
  'export const open = ((init(), be.unwrap) as typeof unwrap);',
  'const local = (init(), unwrap); export { local as open };',
  'const local = (init(), be); export const open = local.unwrap;',
  'export const { unwrap: open } = (init(), be);',
  'const { unwrap: local } = (init(), be); export { local as open };',
  'export const open = be[(init(), "unwrap")];',
  'export const open = be?.[(init(), "unwrap" as const)];',
  'export const { [(init(), "unwrap")]: open } = be;',
  'const { [(init(), "unwrap")]: local } = be; export { local as open };',
];

const quietRows: readonly string[] = [
  'export const open = (unwrap, init());',
  'export const open = (be.unwrap, be.map);',
  'export const open = be[("unwrap", "map")];',
  'export const open = be[(init(), init)];',
  'let local = (init(), unwrap); export { local as open };',
];

const columnOf = (row: string): number => row.lastIndexOf('open') + 1;

const invalid: readonly InvalidCase[] = [
  ...reportedRows.map((row) => ({
    name: `${row} (invalid)`,
    filename: 'src/airlocks/edge.ts',
    code: code(row),
    errors: [reportAt('unwrapAlias', 4, columnOf(row), { name: 'open' })],
    options: OPTIONS,
  })),
  {
    name: 'two names (invalid)',
    filename: 'src/airlocks/edge.ts',
    code: code('export const first = unwrap, second = (init(), unwrap);'),
    errors: [
      reportAt('unwrapAlias', 4, 14, { name: 'first' }),
      reportAt('unwrapAlias', 4, 30, { name: 'second' }),
    ],
    options: OPTIONS,
  },
];

const valid: readonly ValidCase[] = quietRows.map((row) => ({
  name: `${row} (valid)`,
  filename: 'src/airlocks/edge.ts',
  code: code(row),
  options: OPTIONS,
}));

runRuleCases(
  'no-unwrap-alias',
  noUnwrapAliasRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'], cwd: cwd() },
);
