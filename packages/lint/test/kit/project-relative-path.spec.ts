import { eslintCompatPlugin } from '@oxlint/plugins';
import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { projectRelativePath, sourceRelativePath } from '../../src/kit/generated.ts';
import { migrateImportsRule } from '../../src/rules/migrate-imports.ts';
import { eslintPluginOf } from '../harness.ts';

type PathRow = readonly [file: string, root: string, expected: string];

const WINDOWS_BELOW_ROOT: readonly PathRow[] = [
  ['C:\\repo\\a\\b.ts', 'C:\\repo', 'a/b.ts'],
  ['C:/repo/a/b.ts', 'C:\\repo', 'a/b.ts'],
  ['C:\\repo\\a\\b.ts', 'C:\\repo\\', 'a/b.ts'],
  ['C:\\repo\\a.ts', 'C:\\repo\\\\', 'a.ts'],
  ['C:\\repo\\.\\a\\\\b.ts', 'C:\\repo', 'a/b.ts'],
  ['C:\\elsewhere\\..\\repo\\src\\b.ts', 'C:\\repo', 'src/b.ts'],
  ['C:\\a.ts', 'C:\\', 'a.ts'],
];

const WINDOWS_OUTSIDE_ROOT: readonly PathRow[] = [
  ['C:\\other\\b.ts', 'C:\\repo', 'C:/other/b.ts'],
  ['D:\\repo\\b.ts', 'C:\\repo', 'D:/repo/b.ts'],
  ['C:\\repo2\\b.ts', 'C:\\repo', 'C:/repo2/b.ts'],
  ['C:\\repo\\..\\other\\b.ts', 'C:\\repo', 'C:/repo/../other/b.ts'],
];

const WINDOWS_SOURCE_FILES: readonly PathRow[] = [
  ['C:\\repo\\a.ts', 'C:\\repo', 'src/a.ts'],
  ['C:\\repo\\src\\a\\b.ts', 'C:\\repo', 'src/a/b.ts'],
];

const UNCHANGED_FORMS: readonly PathRow[] = [
  ['/repo/src/a.ts', '/repo', 'src/a.ts'],
  ['/other/a.ts', '/repo', '/other/a.ts'],
  ['src/a.ts', '/repo', 'src/a.ts'],
  ['/repo/src/a.ts', '', '/repo/src/a.ts'],
  ['\\\\server\\share\\repo\\a.ts', '\\\\server\\share\\repo', 'a.ts'],
  ['/repo/src/a.ts', '/repo/', 'src/a.ts'],
];

const PROJECTS: readonly (readonly [cwd: string, filename: string])[] = [
  ['/repo', '/repo/src/a/b.ts'],
  ['C:\\repo', 'C:\\repo\\src\\a\\b.ts'],
];

const SOURCE = 'export const r = flip(write);\n';

const FIXED = `import { flip } from '../migrated/flip.ts';\n${SOURCE}`;

function fixImports(cwd: string, filename: string): { output: string; left: readonly string[] } {
  const plugin = eslintPluginOf(
    eslintCompatPlugin({
      meta: { name: 'project-relative-path' },
      rules: { 'migrate-imports': migrateImportsRule },
    }),
  );
  const result = new Linter({ cwd }).verifyAndFix(
    SOURCE,
    [
      {
        files: ['**/*.ts'],
        languageOptions: { parser: tseslint.parser },
        plugins: { h: plugin },
        rules: { 'h/migrate-imports': 'error' },
      },
    ],
    { filename },
  );
  return { output: result.output, left: result.messages.map((message) => message.message) };
}

function read(
  rows: readonly PathRow[],
  relativise: (file: string, root: string) => string,
): readonly PathRow[] {
  return rows.map(([file, root]) => [file, root, relativise(file, root)]);
}

describe('projectRelativePath', () => {
  it('[PR-01] a Windows file below the root is relative', () => {
    expect(read(WINDOWS_BELOW_ROOT, projectRelativePath)).toStrictEqual(WINDOWS_BELOW_ROOT);
  });

  it('[PR-02] [regression] a Windows file outside the root stays absolute', () => {
    expect(read(WINDOWS_OUTSIDE_ROOT, projectRelativePath)).toStrictEqual(WINDOWS_OUTSIDE_ROOT);
  });

  it('[PR-03] a Windows file gets its source path', () => {
    expect(read(WINDOWS_SOURCE_FILES, sourceRelativePath)).toStrictEqual(WINDOWS_SOURCE_FILES);
  });

  it('[PR-04] migrate-imports writes the same helper specifier for a Windows file as for a POSIX file', () => {
    const results = PROJECTS.map(([cwd, filename]) => fixImports(cwd, filename));

    expect(results).toStrictEqual(PROJECTS.map(() => ({ output: FIXED, left: [] })));
  });

  it('[PR-05] [regression] the other path forms read as before', () => {
    expect(read(UNCHANGED_FORMS, projectRelativePath)).toStrictEqual(UNCHANGED_FORMS);
  });
});
