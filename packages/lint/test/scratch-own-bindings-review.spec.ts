import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import plugin from '../src/lint.plugin.ts';
import { rulesOf } from './harness.ts';

interface Scratch {
  readonly rule: string;
  readonly imported: string;
  readonly body: string;
}

const COLLISIONS: readonly Scratch[] = [
  { rule: 'migrate-combinators', imported: 'op as e', body: 'Effect.orDie(/* (e) => */ program)' },
  { rule: 'migrate-combinators', imported: 'op as e', body: 'Effect.orDie(\n// (e) =>\nprogram)' },
  {
    rule: 'migrate-combinators',
    imported: 'op as e',
    body: 'Effect.orDie(/* (e) => (e) => */ program)',
  },
  { rule: 'migrate-combinators', imported: 'op as e', body: 'Effect.orDie(/* const e */ program)' },
  { rule: 'migrate-combinators', imported: 'op as e', body: 'Effect.orDie(/* using e */ program)' },
  {
    rule: 'migrate-combinators',
    imported: 'op as e',
    body: 'Effect.orDie(/* ({ use: e }) => */ program)',
  },
];

const KEPT: readonly Scratch[] = [
  {
    rule: 'migrate-combinators',
    imported: 'op as supply',
    body: 'Effect.orDie(/* (e) => */ program)',
  },
  {
    rule: 'migrate-gen',
    imported: 'op, map',
    body: 'Effect.fn(function* ({ query, fn = [null, map, null] }) { return yield* query; })',
  },
  {
    rule: 'migrate-gen',
    imported: 'op, map',
    body: 'Effect.fn(function* ({ query, fn = [map] }) { return yield* query; })',
  },
  {
    rule: 'migrate-gen',
    imported: 'op, map',
    body: 'Effect.fn(function* (query, fn = [null, map, null]) { return yield* query; })',
  },
];

const fileOf = ({ imported, body }: Scratch): string =>
  [
    "import { Effect } from 'effect';",
    `import { ${imported} } from '@better-effect/core';`,
    `export const sample = ${body};`,
    '',
  ].join('\n');

function outputOf({ rule }: Scratch, code: string): string {
  const config: Linter.Config[] = [
    {
      files: ['**/*.ts'],
      languageOptions: { parser: tseslint.parser },
      plugins: { be: { rules: rulesOf(plugin) } },
      rules: { [`be/${rule}`]: 'error' },
    },
  ];
  return new Linter().verifyAndFix(code, config, 'src/sample.ts').output;
}

describe('scratch review cases', () => {
  for (const scratch of COLLISIONS) {
    it(`withholds ${scratch.body}`, () => {
      const code = fileOf(scratch);

      expect(outputOf(scratch, code)).toBe(code);
    });
  }

  for (const scratch of KEPT) {
    it(`writes ${scratch.body}`, () => {
      const code = fileOf(scratch);

      expect(outputOf(scratch, code)).not.toBe(code);
    });
  }
});
