import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { REPOSITORY_ROOT } from '../src/index.ts';
import { docsProblem } from './support/package-docs.ts';
import type { PackageDocs } from './support/package-docs.ts';

const PAGE = 'packages/demo/docs/a.md';
const demo = (manifest: object, pages: readonly string[] = [PAGE]): PackageDocs => ({
  folder: 'packages/demo',
  manifest: JSON.stringify(manifest),
  pages,
});
const WITHOUT = demo({ files: ['dist', 'README.md'] });
const WITH = demo({ files: ['dist', 'docs'] });

function currentPackages(): readonly PackageDocs[] {
  return readdirSync(path.join(REPOSITORY_ROOT, 'packages'))
    .map((name) => `packages/${name}`)
    .filter((folder) => existsSync(path.join(REPOSITORY_ROOT, folder, 'package.json')))
    .map((folder) => {
      const docs = path.join(REPOSITORY_ROOT, folder, 'docs');
      return {
        folder,
        manifest: readFileSync(path.join(REPOSITORY_ROOT, folder, 'package.json'), 'utf8'),
        pages: existsSync(docs) ? readdirSync(docs) : [],
      };
    });
}

describe('the npm package of each package holds its doc pages', () => {
  it('[PKDO-01] a package with pages and a docs entry has no problem, in each form of the entry', () => {
    expect(docsProblem(WITH)).toBeUndefined();
    expect(docsProblem(demo({ files: ['./docs'] }))).toBeUndefined();
    expect(docsProblem(demo({ files: ['docs/**/*.md'] }))).toBeUndefined();
  });

  it('[PKDO-02] a package with pages and no docs entry is a problem that names the edit', () => {
    expect(docsProblem(WITHOUT)).toBe(
      'packages/demo/package.json: "files" has no "docs" entry, so the npm package has none of the pages in packages/demo/docs (DL-217). Add "docs" to "files"',
    );
    expect(docsProblem(demo({ files: ['docs-old'] }))).toBeDefined();
    expect(docsProblem(demo({ files: [] }))).toBeDefined();
  });

  it('[PKDO-03] a private package, a package with no pages and a manifest with no files list have no problem', () => {
    expect(docsProblem(demo({ private: true, files: ['dist'] }))).toBeUndefined();
    expect(docsProblem(demo({ files: ['dist'] }, []))).toBeUndefined();
    expect(docsProblem(demo({}))).toBeUndefined();
  });

  it('[PKDO-04] each published package of this repository ships its pages', () => {
    const packages = currentPackages();
    expect(packages.map(({ folder }) => folder)).toContain('packages/core');
    expect(packages.flatMap((entry) => docsProblem(entry) ?? [])).toStrictEqual([]);
  });
});
