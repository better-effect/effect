import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from '@rstest/core';
import plugin from '../../src/lint.plugin.ts';
import { migrateCliRule } from '../../src/rules/migrate-cli.ts';
import { rulesOf, runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';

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
  {
    name: '[migrate-cli][MC-12] [regression] a string that spells a command is not a command',
    code: lines(CLI_IMPORT, "const text = `Command.make('app')`;"),
    filename: FILENAME,
  },
  {
    name: '[migrate-cli][MC-12] [regression] a comment that spells a command is not a command',
    code: lines(CLI_IMPORT, "// Command.make('app')", 'export const value = 1;'),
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

const PAIR = lines(
  "import { Command, Flag } from 'effect/cli';",
  "const app = Command.make('app', { v: Flag.Int('v') }, () => {});",
);

const registered: Linter.Config[] = [
  {
    files: ['**/*.ts'],
    languageOptions: { parser: tseslint.parser },
    plugins: { be: { rules: rulesOf(plugin) } },
    rules: { 'be/migrate-cli': 'error', 'be/migrate-imports': 'error' },
  },
];

const placeOf = (
  message: Linter.LintMessage,
): {
  readonly ruleId: string | null;
  readonly messageId: string | undefined;
  readonly line: number;
  readonly column: number;
  readonly endLine: number | undefined;
  readonly endColumn: number | undefined;
} => ({
  ruleId: message.ruleId,
  messageId: message.messageId,
  line: message.line,
  column: message.column,
  endLine: message.endLine,
  endColumn: message.endColumn,
});

describe('migrate-cli beside migrate-imports', () => {
  it('[migrate-cli][MC-09][MCS-159] [regression] Flag.Int beside Command.make reports once on the tree and once on each identifier', () => {
    const linter = new Linter();
    const messages = linter.verify(PAIR, registered, FILENAME).map(placeOf);
    const ordered = messages.toSorted((left, right) => {
      if (left.line !== right.line) return left.line - right.line;
      if (left.column !== right.column) return left.column - right.column;
      return String(left.messageId).localeCompare(String(right.messageId));
    });

    expect(linter.verifyAndFix(PAIR, registered, FILENAME).output).toBe(PAIR);
    expect(ordered).toStrictEqual([
      {
        ruleId: 'be/migrate-imports',
        messageId: 'fallbackMember',
        line: 2,
        column: 13,
        endLine: 2,
        endColumn: 20,
      },
      {
        ruleId: 'be/migrate-cli',
        messageId: 'fallbackCliTree',
        line: 2,
        column: 38,
        endLine: 2,
        endColumn: 46,
      },
      {
        ruleId: 'be/migrate-imports',
        messageId: 'fallbackMember',
        line: 2,
        column: 38,
        endLine: 2,
        endColumn: 42,
      },
    ]);
  });
});
