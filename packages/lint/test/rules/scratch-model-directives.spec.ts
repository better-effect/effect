import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { migrateSchemaRule } from '../../src/rules/migrate-schema.ts';
import { eslintRuleOf, runRuleCases } from '../harness.ts';
import { report } from '../support/cases.ts';

const ID = '@better-effect/migrate-schema';
const HEAD = [
  "import { Schema } from 'effect';",
  "import { Model } from 'effect/unstable/schema';",
  "export class User extends Model.Class<User>('User')({ id: Schema.String }) {}",
];
const LOAD = 'export const load = Schema.decodeUnknownEffect(User);';

const KEPT: readonly (readonly string[])[] = [
  [`// eslint-disable-next-line ${ID}`, LOAD],
  [`${LOAD} // eslint-disable-line ${ID}`],
  [`/* eslint-disable ${ID} */`, LOAD, `/* eslint-enable ${ID} */`],
  [`/* eslint-disable */`, LOAD],
  ['// eslint-disable-next-line -- preserve', LOAD],
  ['// eslint-disable-next-line', LOAD],
  ['/* eslint-disable-next-line', `  ${ID} */`, LOAD],
  ['/* eslint-disable-next-line', '*/', LOAD],
  [`// eslint-disable-next-line no-console, ${ID} -- why`, LOAD],
  [`// eslint-disable-next-line "${ID}"`, LOAD],
];
const MIGRATED: readonly (readonly string[])[] = [
  [LOAD],
  ['/* eslint-disable */', `/* eslint-enable ${ID} */`, LOAD],
  [`// oxlint-disable-next-line ${ID}`, LOAD],
  [`// eslint-disable ${ID}`, LOAD],
  ['// eslint-disable-next-line no-console', LOAD],
  ['// eslint-disable-next-line migrate-schema', LOAD],
];

function fixed(rows: readonly string[]): string {
  const plugin = {
    rules: { 'migrate-schema': eslintRuleOf('migrate-schema', migrateSchemaRule) },
  };
  return new Linter({ configType: 'flat' }).verifyAndFix(
    [...HEAD, ...rows].join('\n'),
    [
      {
        files: ['**/*.ts'],
        languageOptions: { parser: tseslint.parser },
        plugins: { '@better-effect': plugin },
        rules: { [ID]: 'error' },
      },
    ],
    'file.ts',
  ).output;
}

describe('scratch directives (eslint)', () => {
  it.each(KEPT.map((rows) => [rows.join(' | '), rows] as const))('keeps: %s', (_name, rows) => {
    expect(fixed(rows)).toContain('class User extends');
    expect(fixed(rows)).toContain('Schema.decodeUnknownEffect(User)');
  });
  it.each(MIGRATED.map((rows) => [rows.join(' | '), rows] as const))(
    'migrates: %s',
    (_name, rows) => {
      expect(fixed(rows)).toContain('const User = z.object');
      expect(fixed(rows)).not.toContain('Schema.decodeUnknownEffect');
    },
  );
});

runRuleCases(
  'migrate-schema',
  migrateSchemaRule,
  {
    valid: [],
    invalid: [
      {
        name: '[regression] scratch oxlint: a disabled decode keeps the class',
        code: [...HEAD, '// oxlint-disable-next-line migrate-schema', LOAD].join('\n'),
        errors: [report('fallbackModelClass')],
        output: null,
      },
    ],
  },
  { hosts: ['oxlint'] },
);
