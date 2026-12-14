import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateCliRule } from '../../src/rules/migrate-cli.ts';

const FILENAME = 'src/sample.ts';
const CLI_IMPORT = "import { Argument, Command, Flag } from 'effect/cli';";

const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-cli][MC-12] a file with no effect/cli import is not touched',
    code: lines("const app = Command.make('app');", 'export const value = 1;'),
    filename: FILENAME,
  },
  {
    name: '[migrate-cli][MC-12] an effect/cli import with no command call is not touched',
    code: lines(CLI_IMPORT, 'export const value = 1;'),
    filename: FILENAME,
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-cli][MC-09] a command name built at run time is reported as a fallback',
    code: lines(CLI_IMPORT, 'const name = `app`;', 'const app = Command.make(name, {}, () => {});'),
    filename: FILENAME,
    errors: [report('fallbackCliTree', { use: 'Command.make' })],
    output: null,
  },
];

runRuleCases('migrate-cli', migrateCliRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });
