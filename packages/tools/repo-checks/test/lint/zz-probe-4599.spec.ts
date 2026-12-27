import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import type { ESLint } from 'eslint';
import { eslintCompatPlugin } from '@oxlint/plugins';
import tseslint from 'typescript-eslint';
import {
  createNoSharedCopy,
  sharedHelpersFrom,
} from '../../../../../tools/lint-local/no-shared-copy.ts';

const HOME = 'packages/sample/src/home.ts';
const ENTRY = { home: HOME, name: 'helper', importPath: '@sample/home', folders: ['packages/'] };
const FROM = [
  ['packages/sample/src/copy.ts', './home.ts'],
  ['packages/sample/test/copy.ts', '../src/home.ts'],
  ['packages/sample/test/copy.ts', '@sample/home'],
] as const;

function countOf(home: string, filename: string, code: string): number {
  const plugin = eslintCompatPlugin({
    meta: { name: 'local' },
    rules: { 'no-shared-copy': createNoSharedCopy(() => sharedHelpersFrom([ENTRY], () => home)) },
  }) as unknown as ESLint.Plugin;
  return new Linter({ configType: 'flat' }).verify(
    code,
    [
      {
        files: ['**/*.ts'],
        languageOptions: { parser: tseslint.parser },
        plugins: { local: plugin },
        rules: { 'local/no-shared-copy': 'error' },
      },
    ],
    { filename },
  ).length;
}

const sumOf = (name: string, last: string): string =>
  `(${name}: number) => ${name} + ${name} + ${name} + ${name} + ${name} + ${name} + ${last}`;

const helper = (last: string): string =>
  `export function helper(n: number) { return n + n + n + n + n + n + ${last}; }`;

describe('probe 4599', () => {
  it('a forwarded export gives no report, and the local export gives one', () => {
    for (const forwarded of [
      "export { fallback } from './other.ts';",
      "export { other as fallback } from './other.ts';",
      "export * from './other.ts';",
    ]) {
      const home = `const fallback = 7;\nexport { fallback as actual };\n${forwarded}\n${helper('fallback')}`;
      for (const [file, from] of FROM) {
        const counts = [
          ['fallback', 'fallback'],
          ['fallback as picked', 'picked'],
          ['actual as picked', 'picked'],
        ].map(([clause, used]) =>
          countOf(
            home,
            file,
            `import { ${clause} } from '${from}';\nconst copy = ${sumOf('n', String(used))};`,
          ),
        );
        expect(counts, `${forwarded} ${from}`).toStrictEqual([0, 0, 1]);
      }
    }
  });

  it('a named default function is found under default', () => {
    const home = `export default function fallback() { return 7; }\nexport { fallback as actual };\n${helper('fallback()')}`;
    for (const [file, from] of FROM) {
      for (const clause of ['picked', '{ default as picked }', '{ actual as picked }']) {
        const code = `import ${clause} from '${from}';\nconst copy = ${sumOf('n', 'picked()')};`;
        expect(countOf(home, file, code), `${clause} ${from}`).toBe(1);
      }
    }
  });

  it('the file behind a module alias keeps the identity of its export', () => {
    const home = `import { causeOf } from '../../kernel/src/result.ts';\n${helper('causeOf(n)')}`;
    const code = `export function causeOf(x: number) { return x; }\nconst copy = ${sumOf('n', 'causeOf(n)')};`;
    expect(countOf(home, 'packages/kernel/src/result.ts', code)).toBe(1);
  });
});
