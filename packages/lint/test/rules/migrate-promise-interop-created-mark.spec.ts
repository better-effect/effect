import { describe, expect, it } from '@rstest/core';
import { eslintCompatPlugin } from '@oxlint/plugins';
import { causeOf, settleSync } from '@better-effect/kernel';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { migratePromiseInteropRule } from '../../src/rules/migrate-promise-interop.ts';
import { eslintPluginOf, runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report } from '../support/cases.ts';

const RULE = 'migrate-promise-interop';
const MARK = 'be-created-x';
const HEADER = "import { Effect } from 'effect';\n";
const RETHROW = '(cause) => { throw cause; }';
const UNKNOWN = '(cause) => new UnknownFailure({ cause })';

const plugin = eslintPluginOf(
  eslintCompatPlugin({
    meta: { name: 'created-mark' },
    rules: { [RULE]: migratePromiseInteropRule },
  }),
);

interface Sample {
  readonly name: string;
  readonly code: string;
  readonly classify: string;
  readonly call: string;
  readonly messageID: string;
}

const SAMPLES: readonly Sample[] = [
  {
    name: 'Effect.promise',
    code: 'Effect.promise(() => get());',
    classify: RETHROW,
    call: '() => get()',
    messageID: 'autoAirlock',
  },
  {
    name: 'the object form of Effect.tryPromise',
    code: 'Effect.tryPromise({ try: () => get(), catch: toErr });',
    classify: 'toErr',
    call: '() => get()',
    messageID: 'autoAirlock',
  },
  {
    name: 'the function form of Effect.tryPromise',
    code: 'Effect.tryPromise(() => get());',
    classify: UNKNOWN,
    call: '() => get()',
    messageID: 'autoAirlock',
  },
  {
    name: 'Effect.try',
    code: 'Effect.try({ try: () => get(), catch: toErr });',
    classify: 'toErr',
    call: '() => get()',
    messageID: 'autoAirlock',
  },
  {
    name: 'Effect.callback',
    code: 'Effect.callback<number>((resume) => { resume(Effect.succeed(1)); });',
    classify: RETHROW,
    call: '() => new Promise<number>((resolve) => { resolve(1); })',
    messageID: 'autoCallback',
  },
];

const airlockText = (sample: Sample, mark: string): string =>
  `airlock({ classify: ${sample.classify}, retryOnError: false${mark} })(${sample.call});`;

function migrated(code: string, createdMark: string): string {
  const result = settleSync(() =>
    new Linter({ configType: 'flat' }).verifyAndFix(
      `${HEADER}${code}`,
      [
        {
          files: ['**/*.ts'],
          languageOptions: { parser: tseslint.parser },
          plugins: { be: plugin },
          rules: { [`be/${RULE}`]: ['error', { createdMark }] },
        },
      ],
      { filename: 'a.ts' },
    ),
  );
  return result.kind === 'ok' ? result.value.output : `refused: ${String(causeOf(result))}`;
}

const unmarked: InvalidCase[] = SAMPLES.map((sample) => ({
  name: `[ALF-38] [regression] ${sample.name} without the option writes no mark`,
  code: `${HEADER}${sample.code}`,
  errors: [report(sample.messageID)],
  output: [
    HEADER,
    sample.classify === UNKNOWN ? "import { UnknownFailure } from './airlocks/unknown.ts';\n" : '',
    airlockText(sample, ''),
  ].join(''),
}));

runRuleCases(
  RULE,
  migratePromiseInteropRule,
  { valid: [], invalid: unmarked },
  { hosts: ['eslint'] },
);

describe('the createdMark option of migrate-promise-interop', () => {
  it('[ALF-37] each airlock that the rule creates holds the mark after retryOnError', () => {
    for (const sample of SAMPLES) {
      expect(migrated(sample.code, MARK), sample.name).toContain(
        airlockText(sample, `, '${MARK}': true`),
      );
    }
  });

  it('[ALF-39] the schema takes a mark of lower case letters, digits and hyphens and refuses a quote or a space', () => {
    const code = 'Effect.promise(() => get());';
    expect(migrated(code, 'be-created-1')).toContain(`'be-created-1': true`);
    for (const mark of [`be'x`, 'be x', 'Be-X', '']) {
      expect(migrated(code, mark), mark).toMatch(/^refused: /);
    }
  });
});
