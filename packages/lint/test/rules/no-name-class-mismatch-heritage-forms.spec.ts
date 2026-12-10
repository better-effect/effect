import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { reportWithSuggestions } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { noNameClassMismatchRule } from '../../src/rules/no-name-class-mismatch.ts';

const lines = (...rows: string[]): string => rows.join('\n');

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

const invalid: InvalidCase[] = [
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

runRuleCases(
  'no-name-class-mismatch',
  noNameClassMismatchRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
