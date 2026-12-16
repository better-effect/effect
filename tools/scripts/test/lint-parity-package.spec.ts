import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { parseJson } from '@better-effect/tools-io/script-io';
import { valueOf } from '@better-effect/tools-test-support/api-map-results';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const PACKAGE = 'packages/tools/lint-parity';
const OLD_FILES: readonly string[] = [
  'tools/scripts/lint-parity.ts',
  'tools/scripts/lint-parity-allow.json',
];
const LINT_LISTS: readonly string[] = Object.freeze([
  'eslint.config.ts',
  '.oxlintrc.json',
  'tools/config/lint/scopes.ts',
]);
const IMPORT_SOURCE = /\bfrom\s+'([^']+)'/g;

function textOf(file: string): string {
  return readFileSync(path.join(ROOT, file), 'utf8');
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

function recordOf(value: unknown): Readonly<Record<string, unknown>> {
  return isRecord(value) ? value : {};
}

async function jsonOf(file: string): Promise<Readonly<Record<string, unknown>>> {
  return recordOf(valueOf(await parseJson(textOf(file), file)));
}

function keysOf(value: unknown): readonly string[] {
  return Object.keys(recordOf(value)).toSorted();
}

function sourceFilesOf(dir: string): readonly string[] {
  return readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const relative = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return sourceFilesOf(relative);
    return entry.name.endsWith('.ts') ? [relative] : [];
  });
}

function strayImports(file: string, text: string): readonly string[] {
  const folder = path.dirname(file);
  return [...text.matchAll(IMPORT_SOURCE)]
    .map((match) => match[1] ?? '')
    .filter((specifier) => {
      if (specifier.includes('tools/scripts')) return true;
      if (!specifier.startsWith('.')) return false;
      const target = path.join(folder, specifier);
      return path.relative(PACKAGE, target).startsWith('..');
    });
}

describe('lint-parity package', () => {
  it('[LPP-01] the manifest is private, needs only the kernel and exports one entry', async () => {
    const manifest = await jsonOf(`${PACKAGE}/package.json`);
    expect(manifest).toMatchObject({
      name: '@better-effect/tools-lint-parity',
      private: true,
    });
    expect(keysOf(manifest['dependencies'])).toStrictEqual(['@better-effect/kernel']);
    expect(keysOf(manifest['exports'])).toStrictEqual(['.', './package.json']);
  });

  it('[LPP-02] the Nx project is tagged for tooling and has a lint target', async () => {
    const project = await jsonOf(`${PACKAGE}/project.json`);
    expect(project).toMatchObject({ name: 'tools-lint-parity', tags: ['scope:tooling'] });
    expect(keysOf(project['targets'])).toContain('lint');
  });

  it('[LPP-03] [regression] no source file of the package imports outside it or from tools/scripts', () => {
    const stray = sourceFilesOf(`${PACKAGE}/src`).flatMap((file) =>
      strayImports(file, textOf(file)).map((specifier) => `${file}: ${specifier}`),
    );
    expect(stray).toStrictEqual([]);
  });

  it('[LPP-03] the import check flags a path outside the package and a path under tools/scripts (invalid)', () => {
    const file = `${PACKAGE}/src/hosts.ts`;
    expect(strayImports(file, "import { a } from '../../../scripts/a.ts';")).toStrictEqual([
      '../../../scripts/a.ts',
    ]);
    expect(strayImports(file, "import { b } from './x/tools/scripts/b.ts';")).toStrictEqual([
      './x/tools/scripts/b.ts',
    ]);
    expect(
      strayImports(file, "import { c } from './model.ts';\nimport { d } from 'node:path';"),
    ).toStrictEqual([]);
  });

  it('[LPP-04] the old files are gone and no lint list names the old script', () => {
    expect(OLD_FILES.filter((file) => existsSync(path.join(ROOT, file)))).toStrictEqual([]);
    expect(
      LINT_LISTS.filter((file) => textOf(file).includes('tools/scripts/lint-parity.ts')),
    ).toStrictEqual([]);
  });
});
