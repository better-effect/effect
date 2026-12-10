import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportWithSuggestions } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { noNameClassMismatchRule } from '../../src/rules/no-name-class-mismatch.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const IMPORT = "import { NamedError } from '@better-effect/core';";

function renameTagAt(line: number, column: number, output: string): ExpectedReport {
  return {
    ...reportWithSuggestions('tagMismatch', [{ messageId: 'renameTag', output }]),
    line,
    column,
  };
}

const valid: ValidCase[] = [
  {
    name: '[no-name-class-mismatch] valid, a const base whose name ends in Error and whose tag equals the class name',
    code: lines(
      IMPORT,
      "const BaseError = NamedError('ParseError');",
      'class ParseError extends BaseError<{ readonly a: string }> {}',
    ),
  },
  {
    name: '[no-name-class-mismatch] valid, [regression] a const base with an equal tag',
    code: lines(
      IMPORT,
      "const ParseBase = NamedError('ParseError');",
      'class ParseError extends ParseBase<{ readonly a: string }> {}',
    ),
  },
  {
    name: '[no-name-class-mismatch] valid, [regression] a frozen const base with an equal tag',
    code: lines(
      IMPORT,
      "const ParseBase = Object.freeze(NamedError('ParseError'));",
      'export class ParseError extends ParseBase<{ readonly a: string }> {}',
    ),
  },
  {
    name: '[no-name-class-mismatch] valid, [regression] a const base from a call that is not NamedError',
    code: lines(
      IMPORT,
      'declare const makeBase: (tag: string) => new () => object;',
      "const ParseBase = makeBase('Wrong');",
      'class ParseError extends ParseBase {}',
    ),
  },
  {
    name: '[no-name-class-mismatch] valid, [regression] a let base is not read',
    code: lines(
      IMPORT,
      "let ParseBase = NamedError('Wrong');",
      'class ParseError extends ParseBase {}',
    ),
  },
  {
    name: '[no-name-class-mismatch] valid, [regression] a parameter that shadows the const is not read',
    code: lines(
      IMPORT,
      "const ParseBase = NamedError('Wrong');",
      'export function make(ParseBase: new () => object) {',
      '  class ParseError extends ParseBase {}',
      '  return ParseError;',
      '}',
    ),
  },
  {
    name: '[no-name-class-mismatch] valid, [regression] a const base whose tag is a variable cannot be compared',
    code: lines(
      IMPORT,
      "const tag = 'Wrong';",
      'const ParseBase = NamedError(tag);',
      'class ParseError extends ParseBase {}',
    ),
  },
  {
    name: '[no-name-class-mismatch] valid, [regression] a NamedError from another library in a const base is not compared',
    code: lines(
      "import { NamedError } from 'some-other-lib';",
      "const ParseBase = NamedError('Wrong');",
      'class ParseError extends ParseBase {}',
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[no-name-class-mismatch] a const base with another tag is reported on the base name and the tag can be renamed',
    code: lines(
      IMPORT,
      "const ParseBase = NamedError('Wrong');",
      'class ParseError extends ParseBase<{ readonly a: string }> {}',
    ),
    errors: [
      renameTagAt(
        3,
        26,
        lines(
          IMPORT,
          "const ParseBase = NamedError('ParseError');",
          'class ParseError extends ParseBase<{ readonly a: string }> {}',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[no-name-class-mismatch] an exported class on a frozen const base with another tag is reported on the base name',
    code: lines(
      IMPORT,
      "const ParseBase = Object.freeze(NamedError('Wrong'));",
      'export class ParseError extends ParseBase<{ readonly a: string }> {}',
    ),
    errors: [
      renameTagAt(
        3,
        33,
        lines(
          IMPORT,
          "const ParseBase = Object.freeze(NamedError('ParseError'));",
          'export class ParseError extends ParseBase<{ readonly a: string }> {}',
        ),
      ),
    ],
    output: null,
  },
  {
    name: '[no-name-class-mismatch] a const base used by two classes reports both and offers no rename',
    code: lines(
      IMPORT,
      "const SharedBase = NamedError('Wrong');",
      'class First extends SharedBase {}',
      'class Second extends SharedBase {}',
    ),
    errors: [
      { messageId: 'tagMismatch', line: 3, column: 21 },
      { messageId: 'tagMismatch', line: 4, column: 22 },
    ],
    output: null,
  },
];

runRuleCases(
  'no-name-class-mismatch (const base)',
  noNameClassMismatchRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
