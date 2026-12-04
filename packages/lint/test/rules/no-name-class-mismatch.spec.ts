import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportWithSuggestions } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { noNameClassMismatchRule } from '../../src/rules/no-name-class-mismatch.ts';

// `tagMismatch` is an editor suggestion only (decision #63 / PT-14, kept after T-1125): renaming the `name` can break `recover(op, { OldName })` elsewhere, so no case carries an autofix `output`.
// Every case has `output: null`; suggestion outputs are checked per report. Reports without a suggestion omit the `suggestions` key (the tester then requires that
// none is offered). The rule is syntax-only: the typed table only proves that type information changes nothing.
const lines = (...rows: string[]): string => rows.join('\n');

/** Expected report at a 1-based position with at most one suggestion. */
function at(
  messageId: string,
  line: number,
  column: number,
  suggestion?: { readonly id: string; readonly output: string },
): ExpectedReport {
  return suggestion === undefined
    ? { messageId, line, column }
    : {
        ...reportWithSuggestions(messageId, [
          { messageId: suggestion.id, output: suggestion.output },
        ]),
        line,
        column,
      };
}

const valid: ValidCase[] = [
  {
    name: '[no-name-class-mismatch] valid, the tag equals the class name',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
    ),
  },
  {
    name: '[no-name-class-mismatch] valid, an allowed base is exempt by default',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      'declare class TimeoutLimitError {}',
      'class Slow extends TimeoutLimitError {}',
    ),
  },
  {
    name: '[no-name-class-mismatch] valid, an unrelated domain base class is not judged',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      'declare class BaseRepo {}',
      'class Repo extends BaseRepo {}',
    ),
  },
  {
    name: '[no-name-class-mismatch] valid, a non-literal tag cannot be compared',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "const tag = 'Other' as const;",
      'class X extends NamedError(tag) {}',
    ),
  },
  {
    name: '[no-name-class-mismatch] valid, a NamedError call from another library is not compared',
    code: lines(
      "import { NamedError } from 'some-other-lib';",
      "class Foo extends NamedError('Bar') {}",
    ),
  },
  {
    name: '[no-name-class-mismatch] valid, the output of the renameTag suggestion is accepted (idempotent)',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
    ),
  },
  {
    name: '[no-name-class-mismatch] valid, the output of extendTagged is accepted (idempotent)',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class Boom extends NamedError('Boom')<{}> {}",
    ),
  },
  {
    name: '[no-name-class-mismatch] valid, the output of extendTagged on a class expression is accepted (idempotent)',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "const C = class Named extends NamedError('Named')<{}> {};",
    ),
  },
  {
    name: '[no-name-class-mismatch] valid, an H7 failure class whose name is read with e.name',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      "const isNotFound = (e: Error): boolean => e.name === 'NotFound';",
    ),
  },
  {
    name: '[no-name-class-mismatch] exceptional, a spread argument cannot be compared',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "const args = ['Missing'] as const;",
      'class NotFound extends NamedError(...args) {}',
    ),
  },
  {
    name: '[no-name-class-mismatch] exceptional, a template literal with a substitution cannot be compared',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "const base = 'Not';",
      'class NotFound extends NamedError(`${base}Found`) {}',
    ),
  },
  {
    name: '[no-name-class-mismatch] exceptional, NamedError called without an argument is not judged',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      'class NotFound extends NamedError() {}',
    ),
  },
  {
    name: '[no-name-class-mismatch] exceptional, a computed name key in the class body is not judged',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{}> {",
      "  ['name'] = 'Other';",
      '}',
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[no-name-class-mismatch] the tag differs from the class name, report and suggestion',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('Missing')<{ id: string }> {}",
    ),
    errors: [
      at('tagMismatch', 2, 35, {
        id: 'renameTag',
        output: lines(
          "import { NamedError } from '@better-effect/core';",
          "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
        ),
      }),
    ],
    output: null,
  },
  {
    name: '[no-name-class-mismatch] a double-quoted tag keeps its quote style in the suggestion',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      'class NotFound extends NamedError("Missing") {}',
    ),
    errors: [
      at('tagMismatch', 2, 35, {
        id: 'renameTag',
        output: lines(
          "import { NamedError } from '@better-effect/core';",
          'class NotFound extends NamedError("NotFound") {}',
        ),
      }),
    ],
    output: null,
  },
  {
    name: '[no-name-class-mismatch] a class that extends Error directly gets the suggestion NamedError',
    code: lines("import { NamedError } from '@better-effect/core';", 'class Boom extends Error {}'),
    errors: [
      at('extendsError', 2, 20, {
        id: 'extendTagged',
        output: lines(
          "import { NamedError } from '@better-effect/core';",
          "class Boom extends NamedError('Boom')<{}> {}",
        ),
      }),
    ],
    output: null,
  },
  {
    name: '[no-name-class-mismatch] a class with a body that extends Error keeps its members in the suggestion',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      'class Boom extends Error {',
      '  code = 7;',
      '}',
    ),
    errors: [
      at('extendsError', 2, 20, {
        id: 'extendTagged',
        output: lines(
          "import { NamedError } from '@better-effect/core';",
          "class Boom extends NamedError('Boom')<{}> {",
          '  code = 7;',
          '}',
        ),
      }),
    ],
    output: null,
  },
  {
    name: '[no-name-class-mismatch] other native error bases are judged the same way',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      'class BadInput extends TypeError {}',
      'class Wrapped extends AppError {}',
      'declare class AppError {}',
    ),
    errors: [
      at('extendsError', 2, 24, {
        id: 'extendTagged',
        output: lines(
          "import { NamedError } from '@better-effect/core';",
          "class BadInput extends NamedError('BadInput')<{}> {}",
          'class Wrapped extends AppError {}',
          'declare class AppError {}',
        ),
      }),
      at('extendsError', 3, 23, {
        id: 'extendTagged',
        output: lines(
          "import { NamedError } from '@better-effect/core';",
          'class BadInput extends TypeError {}',
          "class Wrapped extends NamedError('Wrapped')<{}> {}",
          'declare class AppError {}',
        ),
      }),
    ],
    output: null,
  },
  {
    name: '[no-name-class-mismatch] the option allowedBases replaces the default list',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      'declare class AppError {}',
      'class A extends AppError {}',
      'class B extends Timeout2Error {}',
      'declare class Timeout2Error {}',
    ),
    options: [{ allowedBases: ['AppError'] }],
    errors: [
      at('extendsError', 4, 17, {
        id: 'extendTagged',
        output: lines(
          "import { NamedError } from '@better-effect/core';",
          'declare class AppError {}',
          'class A extends AppError {}',
          "class B extends NamedError('B')<{}> {}",
          'declare class Timeout2Error {}',
        ),
      }),
    ],
    output: null,
  },
  {
    name: '[no-name-class-mismatch] a leftover Effect tagged base is reported as incomplete migration, without suggestion',
    code: lines(
      "import { Data } from 'effect';",
      "class X extends Data.TaggedError('X')<{ a: number }> {}",
    ),
    errors: [at('notTagged', 2, 17)],
    output: null,
  },
  {
    name: '[no-name-class-mismatch] a leftover Schema.TaggedError base is reported the same way',
    code: lines(
      "import { Schema } from 'effect';",
      "class Y extends Schema.TaggedError<Y>()('Y', {}) {}",
    ),
    errors: [at('notTagged', 2, 17)],
    output: null,
  },
  {
    name: '[no-name-class-mismatch] an anonymous class expression extending Error is reported without suggestion',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      'const C = class extends Error {};',
    ),
    errors: [at('extendsError', 2, 25)],
    output: null,
  },
  {
    name: '[no-name-class-mismatch] a named class expression uses its own name as the tag',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      'const C = class Named extends Error {};',
    ),
    errors: [
      at('extendsError', 2, 31, {
        id: 'extendTagged',
        output: lines(
          "import { NamedError } from '@better-effect/core';",
          "const C = class Named extends NamedError('Named')<{}> {};",
        ),
      }),
    ],
    output: null,
  },
  {
    name: '[no-name-class-mismatch] a legacy fixture that still declares _tag is still reported',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('Missing')<{ id: string }> {",
      "  readonly _tag = 'Missing';",
      '}',
    ),
    errors: [
      at('tagMismatch', 2, 35, {
        id: 'renameTag',
        output: lines(
          "import { NamedError } from '@better-effect/core';",
          "class NotFound extends NamedError('NotFound')<{ id: string }> {",
          "  readonly _tag = 'Missing';",
          '}',
        ),
      }),
    ],
    output: null,
  },
  {
    name: '[no-name-class-mismatch] a renamed import of NamedError is compared too',
    code: lines(
      "import { NamedError as T } from '@better-effect/core';",
      "class NotFound extends T('Missing') {}",
    ),
    errors: [
      at('tagMismatch', 2, 26, {
        id: 'renameTag',
        output: lines(
          "import { NamedError as T } from '@better-effect/core';",
          "class NotFound extends T('NotFound') {}",
        ),
      }),
    ],
    output: null,
  },
  {
    name: '[no-name-class-mismatch] a namespace import of core is compared too',
    code: lines(
      "import * as core from '@better-effect/core';",
      "class NotFound extends core.NamedError('Missing')<{}> {}",
    ),
    errors: [
      at('tagMismatch', 2, 40, {
        id: 'renameTag',
        output: lines(
          "import * as core from '@better-effect/core';",
          "class NotFound extends core.NamedError('NotFound')<{}> {}",
        ),
      }),
    ],
    output: null,
  },
  {
    name: '[no-name-class-mismatch] NamedError imported from the kit entry of core is compared too',
    code: lines(
      "import { NamedError } from '@better-effect/kit/core';",
      "class NotFound extends NamedError('Missing') {}",
    ),
    errors: [
      at('tagMismatch', 2, 35, {
        id: 'renameTag',
        output: lines(
          "import { NamedError } from '@better-effect/kit/core';",
          "class NotFound extends NamedError('NotFound') {}",
        ),
      }),
    ],
    output: null,
  },
  {
    name: "[no-name-class-mismatch] the called heritage form NamedError('T')<F>() is compared too",
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('Missing')<{ id: string }>() {}",
    ),
    errors: [
      at('tagMismatch', 2, 35, {
        id: 'renameTag',
        output: lines(
          "import { NamedError } from '@better-effect/core';",
          "class NotFound extends NamedError('NotFound')<{ id: string }>() {}",
        ),
      }),
    ],
    output: null,
  },
  {
    name: '[no-name-class-mismatch] a template literal without substitutions is compared and keeps its backticks in the suggestion',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      'class NotFound extends NamedError(`Missing`) {}',
    ),
    errors: [
      at('tagMismatch', 2, 35, {
        id: 'renameTag',
        output: lines(
          "import { NamedError } from '@better-effect/core';",
          'class NotFound extends NamedError(`NotFound`) {}',
        ),
      }),
    ],
    output: null,
  },
];

const typedInvalid: InvalidCase[] = [
  {
    name: '[no-name-class-mismatch] same output with type information',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('Missing')<{ id: string }> {}",
    ),
    errors: [
      at('tagMismatch', 2, 35, {
        id: 'renameTag',
        output: lines(
          "import { NamedError } from '@better-effect/core';",
          "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
        ),
      }),
    ],
    output: null,
  },
];

runRuleCases(
  'no-name-class-mismatch',
  noNameClassMismatchRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
runRuleCases(
  'no-name-class-mismatch (typed)',
  noNameClassMismatchRule,
  { valid: [], invalid: typedInvalid },
  { hosts: ['eslint'], typed: true },
);
