import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import plugin from '../src/lint.plugin.ts';
import { rulesOf } from './harness.ts';

const fileOf = (imported: string, body: string): string =>
  [
    "import { Effect } from 'effect';",
    `import { ${imported} } from '@better-effect/core';`,
    body,
    '',
  ].join('\n');

function migrated(rule: string, code: string): { output: string; reported: boolean } {
  const { output, messages } = new Linter().verifyAndFix(
    code,
    [
      {
        files: ['**/*.ts'],
        languageOptions: { parser: tseslint.parser },
        plugins: { be: { rules: rulesOf(plugin) } },
        rules: { [`be/${rule}`]: 'error' },
      },
    ],
    'src/sample.ts',
  );
  return { output, reported: messages.length > 0 };
}

const WITHHELD: readonly (readonly [string, string, string])[] = [
  ['migrate-combinators', 'op as e', 'export const sample = Effect.orDie(/* (e) => */ program);'],
  [
    'migrate-combinators',
    'op as e',
    'export const sample = Effect.orDie(\n  // (e) =>\n  program,\n);',
  ],
  [
    'migrate-resources',
    'resource as finalizer',
    'export const sample = op()(async ({ use }) => {\n  await use(Effect.addFinalizer(/* using finalizer */ () => Effect.sync(() => audit())));\n  return await use(query());\n});',
  ],
];

describe('scratch', () => {
  for (const [rule, imported, body] of WITHHELD) {
    it(`withholds ${rule} ${body}`, () => {
      const code = fileOf(imported, body);
      expect(migrated(rule, code)).toStrictEqual({ output: code, reported: true });
    });
  }

  it('reads no binding from an array default', () => {
    const code = fileOf(
      'op, map',
      'export const sample = Effect.fn(function* ({ query, fn = [null, map, null] }) { return yield* query; });',
    );
    expect(migrated('migrate-gen', code).output).toContain(
      '({ query, fn = [null, map, null] }) => op',
    );
  });
});
