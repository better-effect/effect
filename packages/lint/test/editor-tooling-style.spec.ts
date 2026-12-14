import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import { runRuleCases } from './harness.ts';
import type { InvalidCase, ValidCase } from './harness.ts';
import { reportAt, reportWithSuggestions } from './support/cases.ts';
import type { ExpectedReport } from './support/cases.ts';
import { configs } from '../src/presets.ts';
import { maxWrapperDepthRule } from '../src/rules/max-wrapper-depth.ts';
import { noNameClassMismatchRule } from '../src/rules/no-name-class-mismatch.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const NO_EMPTY_CATCH = ['error', { allowEmptyCatch: false }] as const;

describe('editor tooling: style group, catchToIgnore', () => {
  it('[ETS-01] [regression] catchToIgnore: the recommended preset switches no-empty on for catch', () => {
    expect(configs.recommended[0]?.rules['no-empty']).toStrictEqual(NO_EMPTY_CATCH);
  });

  it('[ETS-01] [regression] catchToIgnore: no-empty reports an empty catch block', () => {
    const linter = new Linter({ cwd: process.cwd() });
    const messages = linter.verify(
      lines('async function f(job) {', '  try { await job(); } catch {}', '}'),
      [{ files: ['**/*.js'], rules: { 'no-empty': ['error', { allowEmptyCatch: false }] } }],
    );
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      ruleId: 'no-empty',
      message: 'Empty block statement.',
      line: 2,
      column: 30,
    });
  });
});

const multipleCatchValid: ValidCase[] = [
  {
    name: '[ETS-02] [regression] multipleCatchTag, valid: two nested recover calls are accepted',
    code: lines(
      "import { recover } from '@better-effect/core';",
      'declare const job: () => Promise<number>;',
      'export const r = recover(recover(job, { A: () => 1 }), { B: () => 2 });',
    ),
  },
];

const threeNestedRecover: ExpectedReport = {
  ...reportAt('wrapperTooDeep', 3, 18, { depth: 3, max: 2 }),
  suggestions: [
    {
      messageId: 'extractInner',
      output: lines(
        "import { recover } from '@better-effect/core';",
        'declare const job: () => Promise<number>;',
        'const rInner = recover(job, { A: () => 1 });',
        'export const r = recover(recover(rInner, { B: () => 2 }), { C: () => 3 });',
      ),
    },
  ],
};

const multipleCatchInvalid: InvalidCase[] = [
  {
    name: '[ETS-02] [regression] multipleCatchTag, invalid: three nested recover calls are reported',
    code: lines(
      "import { recover } from '@better-effect/core';",
      'declare const job: () => Promise<number>;',
      'export const r = recover(recover(recover(job, { A: () => 1 }), { B: () => 2 }), { C: () => 3 });',
    ),
    errors: [threeNestedRecover],
  },
];

runRuleCases(
  'max-wrapper-depth',
  maxWrapperDepthRule,
  { valid: multipleCatchValid, invalid: multipleCatchInvalid },
  { hosts: ['eslint', 'oxlint'] },
);

const classValid: ValidCase[] = [
  {
    name: '[ETS-03] [regression] deterministicKeys, valid: the tag equals the class name',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
    ),
  },
];

const classInvalid: InvalidCase[] = [
  {
    name: '[ETS-03] [regression] deterministicKeys, invalid: a class whose name differs from its tag is reported',
    code: lines(
      "import { NamedError } from '@better-effect/core';",
      "class NotFound extends NamedError('Missing')<{ id: string }> {}",
    ),
    errors: [
      reportWithSuggestions('tagMismatch', [
        {
          messageId: 'renameTag',
          output: lines(
            "import { NamedError } from '@better-effect/core';",
            "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
          ),
        },
      ]),
    ],
  },
];

runRuleCases(
  'no-name-class-mismatch',
  noNameClassMismatchRule,
  { valid: classValid, invalid: classInvalid },
  { hosts: ['eslint', 'oxlint'] },
);
