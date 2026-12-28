import { Linter } from 'eslint';
import { describe, expect, it } from '@rstest/core';
import tseslint from 'typescript-eslint';
import { eslintRuleOf } from '../harness.ts';
import { migrateSchemaRule } from '../../src/rules/migrate-schema.ts';

const rule = eslintRuleOf('migrate-schema', migrateSchemaRule);
const CLASS = `export class User extends Model.Class<User>('User')({ id: Schema.String }) {}`;
const HEAD = [
  `import { Schema } from 'effect';`,
  `import { Model } from 'effect/unstable/schema';`,
];
const LOAD = 'export const load = Schema.decodeUnknownEffect(User);';
const run = (prefix: string, rows: readonly string[], eol = '\n') => {
  const config = {
    files: ['**/*.ts'],
    languageOptions: { parser: tseslint.parser },
    plugins: { [prefix]: { rules: { 'migrate-schema': rule } } },
    rules: { [`${prefix}/migrate-schema`]: 'error' as const },
  };
  const code = [...HEAD, CLASS, ...rows, ''].join(eol);
  return new Linter().verifyAndFix(code, config, 'file.ts');
};
const unsafe = (id: string): readonly (readonly [string, readonly string[]])[] => [
  ['next line', [`// eslint-disable-next-line ${id}`, LOAD]],
  ['same line', [`${LOAD} // eslint-disable-line ${id}`]],
  ['region', [`/* eslint-disable ${id} */`, LOAD]],
  ['region with enable after', [`/* eslint-disable ${id} */`, LOAD, `/* eslint-enable ${id} */`]],
  ['rslint enable', [`/* eslint-disable ${id} */`, `/* rslint-enable ${id} */`, LOAD]],
  ['blanket next line', ['// eslint-disable-next-line', LOAD]],
  ['blanket region', ['/* eslint-disable */', LOAD]],
  ['reason only', ['// eslint-disable-next-line -- preserve', LOAD]],
  ['rule and reason', [`// eslint-disable-next-line ${id} -- preserve`, LOAD]],
  ['two rules', [`// eslint-disable-next-line no-console, ${id}`, LOAD]],
  ['multiline', ['/* eslint-disable-next-line', `  ${id} */`, LOAD]],
  ['mixed decoders', [LOAD, `// eslint-disable-next-line ${id}`, LOAD.replace('load', 'other')]],
];

describe('scratch: directives and the decode guard', () => {
  for (const prefix of ['@better-effect', 'be']) {
    for (const [name, rows] of unsafe(`${prefix}/migrate-schema`)) {
      for (const [eolName, eol] of [
        ['lf', '\n'],
        ['crlf', '\r\n'],
      ] as const) {
        it(`keeps the class: ${prefix} ${name} ${eolName}`, () => {
          const { output, messages } = run(prefix, rows, eol);
          expect(output).toContain('Schema.decodeUnknownEffect(User)');
          expect(output).toContain(CLASS);
          expect(messages.map(({ messageId }) => messageId)).toContain('fallbackModelClass');
        });
      }
    }
  }
  for (const rows of [
    [LOAD],
    ['// eslint-disable-next-line no-console', LOAD],
    ['// a comment', LOAD],
    [],
  ]) {
    it(`rewrites the class: ${JSON.stringify(rows)}`, () => {
      const { output } = run('@better-effect', rows);
      expect(output).toContain('export const User = z.object({ id: z.string() });');
      expect(output).not.toContain('Schema.decodeUnknownEffect');
    });
  }
});
