import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { eslintCompatPlugin } from '@oxlint/plugins';
import { Linter } from 'eslint';
import type { Rule } from 'eslint';
import tseslint from 'typescript-eslint';
import { resetRegistries } from '../../src/kit/program-registry.ts';
import { noDuplicateErrorNameRule } from '../../src/rules/no-duplicate-error-name.ts';

const lines = (...rows: string[]): string => rows.join('\n');

interface Pass {
  readonly file: string;
  readonly code: string;
}

function lintPasses(
  passes: readonly Pass[],
  options: readonly unknown[],
  cwd?: string,
): string[][] {
  const plugin = eslintCompatPlugin({
    meta: { name: 'better-effect-lint-harness' },
    rules: { 'no-duplicate-error-name': noDuplicateErrorNameRule },
  });
  const eslintRule = plugin.rules['no-duplicate-error-name'] as unknown as Rule.RuleModule;
  const linter = new Linter({ cwd: cwd ?? process.cwd() });
  const config: Linter.Config[] = [
    {
      files: ['**/*.ts'],
      languageOptions: { parser: tseslint.parser },
      plugins: { h: { rules: { 'no-duplicate-error-name': eslintRule } } },
      rules: { 'h/no-duplicate-error-name': ['error', ...options] },
    },
  ];
  return passes.map((pass) =>
    linter
      .verify(pass.code, config, { filename: pass.file })
      .map((message) =>
        [
          message.messageId ?? message.message,
          '@',
          String(message.line),
          ':',
          String(message.column),
        ].join(''),
      ),
  );
}

const sharedA = lines(
  "import { NamedError } from '@better-effect/core';",
  "export class Shared extends NamedError('Shared')<{}> {}",
);
const sharedB = lines(
  "import { NamedError } from '@better-effect/core';",
  "export class Clash extends NamedError('Shared')<{ why: string }> {}",
);
const retry = lines(
  "import { NamedError } from '@better-effect/core';",
  "export class Retry extends NamedError('Retry')<{}> {}",
);
const oldName = lines(
  "import { NamedError } from '@better-effect/core';",
  "export class Name extends NamedError('Old')<{}> {}",
);
const newName = lines(
  "import { NamedError } from '@better-effect/core';",
  "export class Name extends NamedError('Name')<{}> {}",
);
const oldOther = lines(
  "import { NamedError } from '@better-effect/core';",
  "export class Other extends NamedError('Old')<{}> {}",
);
const pkgA = lines(
  "import { NamedError } from '@better-effect/core';",
  "export class Shared extends NamedError('Shared')<{}> {}",
);
const pkgB = lines(
  "import { NamedError } from '@better-effect/core';",
  "export class Clash extends NamedError('Shared')<{}> {}",
);

describe('no-duplicate-error-name cross-file (eslint)', () => {
  const roots: string[] = [];
  beforeEach(() => {
    resetRegistries();
  });
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });
  const workspace = (): string => {
    const root = mkdtempSync(join(tmpdir(), 'no-duplicate-error-name-'));
    roots.push(root);
    for (const folder of ['pkg-a', 'pkg-b']) {
      mkdirSync(join(root, folder, 'src'), { recursive: true });
      writeFileSync(join(root, folder, 'package.json'), '{}');
    }
    return root;
  };

  it('[no-duplicate-error-name] cross-file, the same tag in `src/a.ts` and then `src/b.ts` is reported in the second file (ESLint 10 only)', () => {
    const results = lintPasses(
      [
        { file: 'src/a.ts', code: sharedA },
        { file: 'src/b.ts', code: sharedB },
      ],
      [],
    );
    expect(results).toStrictEqual([[], ['duplicateTag@2:39']]);
  });

  it('[no-duplicate-error-name] valid, linting the same file again does not collide with its own earlier entry (ESLint 10 only)', () => {
    const results = lintPasses(
      [
        { file: 'src/a.ts', code: retry },
        { file: 'src/a.ts', code: retry },
      ],
      [],
    );
    expect(results).toStrictEqual([[], []]);
  });

  it('[no-duplicate-error-name] exceptional, a tag renamed in an earlier file frees the old tag (ESLint 10 only)', () => {
    const results = lintPasses(
      [
        { file: 'src/a.ts', code: oldName },
        { file: 'src/a.ts', code: newName },
        { file: 'src/b.ts', code: oldOther },
      ],
      [],
    );
    expect(results).toStrictEqual([[], [], []]);
  });

  it('[no-duplicate-error-name] scope `package`, the same tag in two different packages is not reported (ESLint 10 only)', () => {
    const root = workspace();
    const results = lintPasses(
      [
        { file: join(root, 'pkg-a', 'src', 'a.ts'), code: pkgA },
        { file: join(root, 'pkg-b', 'src', 'b.ts'), code: pkgB },
      ],
      [],
      root,
    );
    expect(results).toStrictEqual([[], []]);
  });

  it('[no-duplicate-error-name] scope `workspace`, the same two files collide (ESLint 10 only)', () => {
    const root = workspace();
    const results = lintPasses(
      [
        { file: join(root, 'pkg-a', 'src', 'a.ts'), code: pkgA },
        { file: join(root, 'pkg-b', 'src', 'b.ts'), code: pkgB },
      ],
      [{ scope: 'workspace' }],
      root,
    );
    expect(results).toStrictEqual([[], ['duplicateTag@2:39']]);
  });
});
