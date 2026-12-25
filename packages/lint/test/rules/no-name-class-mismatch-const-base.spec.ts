import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportWithSuggestions } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { noNameClassMismatchRule } from '../../src/rules/no-name-class-mismatch.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const IMPORT = "import { NamedError } from '@better-effect/core';";

const ANNOTATED_IMPORT =
  "import { NamedError, type NamedErrorConstructor } from '@better-effect/core';";

const CLASS = 'export class ParseError extends ParseBase<{ readonly a: string }> {}';

function renameTagAt(line: number, column: number, output: string): ExpectedReport {
  return {
    ...reportWithSuggestions('tagMismatch', [{ messageId: 'renameTag', output }]),
    line,
    column,
  };
}

function annotatedRename(name: string, before: string, after: string): InvalidCase {
  return {
    name,
    code: lines(ANNOTATED_IMPORT, before, CLASS),
    errors: [renameTagAt(3, 33, lines(ANNOTATED_IMPORT, after, CLASS))],
    output: null,
  };
}

// An empty suggestion list makes both testers assert that no rename is offered.
const NO_RENAME: ExpectedReport = {
  ...reportWithSuggestions('tagMismatch', []),
  line: 3,
  column: 33,
};

function noRename(name: string, base: string, ...after: string[]): InvalidCase {
  return {
    name,
    code: lines(ANNOTATED_IMPORT, base, CLASS, ...after),
    errors: [NO_RENAME],
    output: null,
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
  {
    name: '[no-name-class-mismatch] valid, [regression] an annotated const base with equal strings',
    code: lines(
      ANNOTATED_IMPORT,
      "const ParseBase: NamedErrorConstructor<'ParseError'> = NamedError('ParseError');",
      CLASS,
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
  annotatedRename(
    '[no-name-class-mismatch] a frozen const base with an annotation: the rename changes the call and the annotation',
    "const ParseBase: NamedErrorConstructor<'Wrong'> = Object.freeze(NamedError('Wrong'));",
    "const ParseBase: NamedErrorConstructor<'ParseError'> = Object.freeze(NamedError('ParseError'));",
  ),
  annotatedRename(
    '[no-name-class-mismatch] each renamed string keeps its own quotes',
    'const ParseBase: NamedErrorConstructor<"Wrong"> = NamedError(\'Wrong\');',
    'const ParseBase: NamedErrorConstructor<"ParseError"> = NamedError(\'ParseError\');',
  ),
  annotatedRename(
    '[no-name-class-mismatch] a wrapped annotation is renamed too',
    "const ParseBase: Readonly<NamedErrorConstructor<'Wrong'>> = NamedError('Wrong');",
    "const ParseBase: Readonly<NamedErrorConstructor<'ParseError'>> = NamedError('ParseError');",
  ),
  annotatedRename(
    '[no-name-class-mismatch] a template literal in the annotation is renamed and keeps its backticks',
    "const ParseBase: NamedErrorConstructor<`Wrong`> = NamedError('Wrong');",
    "const ParseBase: NamedErrorConstructor<`ParseError`> = NamedError('ParseError');",
  ),
  annotatedRename(
    '[no-name-class-mismatch] an equal string that is no type argument stays',
    "const ParseBase: new (fields: { readonly kind: 'Wrong' }) => NamedError<'Wrong'> = NamedError('Wrong');",
    "const ParseBase: new (fields: { readonly kind: 'Wrong' }) => NamedError<'ParseError'> = NamedError('ParseError');",
  ),
  annotatedRename(
    '[no-name-class-mismatch] [regression] an annotation without the string: the rename changes only the call',
    "const ParseBase: WrongBase = NamedError('Wrong');",
    "const ParseBase: WrongBase = NamedError('ParseError');",
  ),
  noRename(
    '[no-name-class-mismatch] an export const base is reported with no rename',
    "export const ParseBase = NamedError('Wrong');",
  ),
  noRename(
    '[no-name-class-mismatch] an annotated export const base is reported with no rename',
    "export const ParseBase: NamedErrorConstructor<'Wrong'> = NamedError('Wrong');",
  ),
  noRename(
    '[no-name-class-mismatch] [regression] a const base in an export list is reported with no rename',
    "const ParseBase = NamedError('Wrong');",
    'export { ParseBase };',
  ),
  noRename(
    '[no-name-class-mismatch] [regression] a const base that is the default export is reported with no rename',
    "const ParseBase = NamedError('Wrong');",
    'export default ParseBase;',
  ),
];

runRuleCases(
  'no-name-class-mismatch (const base)',
  noNameClassMismatchRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
