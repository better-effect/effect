import { describe } from '@rstest/core';
import { runRuleCases } from './harness.ts';
import { reportWithSuggestions } from './support/cases.ts';
import { noNameClassMismatchRule } from '../src/rules/no-name-class-mismatch.ts';

const CORE_IMPORT = "import { NamedError } from '@better-effect/core';";
const CLASS_LINE = 2;
const TAG_COLUMN = 34;

const renamed = (tag: string): string =>
  [CORE_IMPORT, `class Renamed extends NamedError('${tag}')<{ id: string }> {}`].join('\n');

describe('[editor-tooling] refactors that a lint rule covers', () => {
  runRuleCases(
    'no-name-class-mismatch',
    noNameClassMismatchRule,
    {
      valid: [
        {
          name: '[ETR-02] [regression] misc: renaming a class renames its identifier (LS): no report when the class and the string are renamed together',
          code: renamed('Renamed'),
        },
      ],
      invalid: [
        {
          name: '[ETR-01] [regression] misc: renaming a class renames its identifier (LS): no-name-class-mismatch reports a NamedError string that differs from the renamed class',
          code: renamed('NotFound'),
          errors: [
            {
              ...reportWithSuggestions('tagMismatch', [
                { messageId: 'renameTag', output: renamed('Renamed') },
              ]),
              line: CLASS_LINE,
              column: TAG_COLUMN,
            },
          ],
          output: null,
        },
      ],
    },
    { hosts: ['eslint', 'oxlint'] },
  );
});
