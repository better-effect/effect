import { join } from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { RuleTester as OxlintRuleTester } from 'oxlint/plugins-dev';
import { acceptsOptions } from '../support/options.ts';
import { lintWith } from '../support/parse.ts';
import {
  DEFAULT_PURE_MEMBERS,
  createSuggestExtractRule,
  suggestExtractRule,
} from '../../src/rules/suggest-extract.ts';

const lines = (...rows: string[]): string => rows.join('\n');

describe('suggest-extract across files', () => {
  it('[suggest-extract] cross-file, copies split over two files are counted together and reported in the later file', () => {
    const rule = createSuggestExtractRule();
    const first = lintWith(
      rule,
      lines(
        "import { timeout } from '@better-effect/core';",
        'declare const op1: never;',
        'export const first = timeout(op1, 9_200);',
        'export const second = timeout(op1, 9_200);',
      ),
      [],
      'src/a.ts',
    );
    expect(first.map((message) => message.messageId)).toStrictEqual([]);
    const second = lintWith(
      rule,
      lines(
        "import { timeout } from '@better-effect/core';",
        'declare const op2: never;',
        'export const third = timeout(op2, 9_200);',
      ),
      [],
      'src/b.ts',
    );
    expect(
      second.map((message) => [message.messageId, message.line, message.column]),
    ).toStrictEqual([['repeatedPolicy', 3, 22]]);
    expect(second[0]?.message).toBe(
      'The wrapper combination `timeout(·,9200)` appears 3 times. Fix: move it into a named policy in `policies.ts` and use that policy',
    );
  });
  it('[suggest-extract] a re-lint of the same file does not count its own earlier copies again', () => {
    const code = lines(
      "import { timeout } from '@better-effect/core';",
      'declare const op3: never;',
      'export const only = timeout(op3, 9_500);',
    );
    const rule = createSuggestExtractRule();
    expect(lintWith(rule, code, [], 'src/a.ts').map((message) => message.messageId)).toStrictEqual(
      [],
    );
    expect(lintWith(rule, code, [], 'src/a.ts').map((message) => message.messageId)).toStrictEqual(
      [],
    );
  });
});

const FIRST_FILE_COPIES = lines(
  "import { timeout } from '@better-effect/core';",
  'declare const left: never;',
  'export const one = timeout(left, 9_100);',
  'export const two = timeout(left, 9_100);',
);

const SECOND_FILE_COPY = lines(
  "import { timeout } from '@better-effect/core';",
  'declare const right: never;',
  'export const three = timeout(right, 9_100);',
);

describe('suggest-extract rule objects', () => {
  it('[MS-07][regression] one rule object counts copies across its files', () => {
    const rule = createSuggestExtractRule();
    lintWith(rule, FIRST_FILE_COPIES, [], 'src/left.ts');
    const second = lintWith(rule, SECOND_FILE_COPY, [], 'src/right.ts');
    expect(second.map((message) => message.messageId)).toStrictEqual(['repeatedPolicy']);
    expect(second[0]?.message).toBe(
      'The wrapper combination `timeout(·,9100)` appears 3 times. Fix: move it into a named policy in `policies.ts` and use that policy',
    );
  });

  it('[MS-07] two rule objects never share a count', () => {
    lintWith(createSuggestExtractRule(), FIRST_FILE_COPIES, [], 'src/left.ts');
    const second = lintWith(createSuggestExtractRule(), SECOND_FILE_COPY, [], 'src/right.ts');
    expect(second.map((message) => message.messageId)).toStrictEqual([]);
  });
});

describe('suggest-extract options', () => {
  it('[suggest-extract] accepts no option and both properties', () => {
    expect(acceptsOptions('suggest-extract', createSuggestExtractRule(), [])).toBe(true);
    expect(
      acceptsOptions('suggest-extract', createSuggestExtractRule(), [
        { minRepeats: 4, policyFiles: ['policies', 'presets'], pureMembers: ['forEachChild'] },
      ]),
    ).toBe(true);
  });
  it('[suggest-extract] rejects an empty pureMembers entry and a non-array pureMembers', () => {
    expect(
      acceptsOptions('suggest-extract', createSuggestExtractRule(), [{ pureMembers: [''] }]),
    ).toBe(false);
    expect(
      acceptsOptions('suggest-extract', createSuggestExtractRule(), [
        { pureMembers: 'forEachChild' },
      ]),
    ).toBe(false);
  });
  it('[suggest-extract] the default pureMembers list is exactly forEachChild, getNameOfDeclaration and getCombinedModifierFlags', () => {
    expect(DEFAULT_PURE_MEMBERS).toStrictEqual([
      'forEachChild',
      'getNameOfDeclaration',
      'getCombinedModifierFlags',
    ]);
  });
  it('[suggest-extract] rejects one repeat, a fraction, an empty entry and an unknown property', () => {
    expect(acceptsOptions('suggest-extract', createSuggestExtractRule(), [{ minRepeats: 1 }])).toBe(
      false,
    );
    expect(
      acceptsOptions('suggest-extract', createSuggestExtractRule(), [{ minRepeats: 2.5 }]),
    ).toBe(false);
    expect(
      acceptsOptions('suggest-extract', createSuggestExtractRule(), [{ policyFiles: [''] }]),
    ).toBe(false);
    expect(acceptsOptions('suggest-extract', createSuggestExtractRule(), [{ other: true }])).toBe(
      false,
    );
  });
});

const THREE_COPIES = lines(
  "import { timeout } from '@better-effect/core';",
  'declare const target: never;',
  'export const one = timeout(target, 9_000);',
  'export const two = timeout(target, 9_000);',
  'export const three = timeout(target, 9_000);',
);

const FACTORY_FILE = join(import.meta.dirname, 'suggest-extract-cases', 'factory.ts');
const THIRD_COPY_LINE = 5;
const THIRD_COPY_COLUMN = 22;
const COMBINATION = 'timeout(·,9000)';
const COPY_COUNT = 3;

describe('suggest-extract rule factory', () => {
  it('[suggest-extract] the factory returns a new rule object on every call, with the meta of the shared rule', () => {
    const first = createSuggestExtractRule();
    const second = createSuggestExtractRule();

    expect(first).not.toBe(second);
    expect(first).not.toBe(suggestExtractRule);
    expect(second).not.toBe(suggestExtractRule);
    expect(first.meta).toStrictEqual(suggestExtractRule.meta);
    expect(second.meta).toStrictEqual(suggestExtractRule.meta);
  });

  it('[suggest-extract] a rule from the factory reports the third copy under ESLint', () => {
    const messages = lintWith(createSuggestExtractRule(), THREE_COPIES, [], FACTORY_FILE);

    expect(messages.map(({ messageId, line, column }) => [messageId, line, column])).toStrictEqual([
      ['repeatedPolicy', THIRD_COPY_LINE, THIRD_COPY_COLUMN],
    ]);
    expect(messages[0]?.message).toContain(COMBINATION);
    expect(messages[0]?.message).toContain(`${String(COPY_COUNT)} times`);
  });

  it('[suggest-extract] a rule from the factory reports the third copy under oxlint', () => {
    OxlintRuleTester.describe = (_title, run) => {
      run();
    };
    OxlintRuleTester.it = (_title, run) => {
      run();
    };
    const tester = new OxlintRuleTester({
      eslintCompat: true,
      languageOptions: { parserOptions: { lang: 'ts' } },
    });
    expect(() => {
      tester.run('suggest-extract factory', createSuggestExtractRule(), {
        valid: [],
        invalid: [
          {
            code: THREE_COPIES,
            filename: FACTORY_FILE,
            output: null,
            errors: [
              {
                messageId: 'repeatedPolicy',
                line: THIRD_COPY_LINE,
                column: THIRD_COPY_COLUMN,
                data: { combination: COMBINATION, count: COPY_COUNT },
              },
            ],
          },
        ],
      });
    }).not.toThrow();
  });

  it('[suggest-extract] a rule from the factory accepts the defaults and rejects one repeat', () => {
    expect(acceptsOptions('suggest-extract', createSuggestExtractRule(), [])).toBe(true);
    expect(acceptsOptions('suggest-extract', createSuggestExtractRule(), [{ minRepeats: 1 }])).toBe(
      false,
    );
  });
});
