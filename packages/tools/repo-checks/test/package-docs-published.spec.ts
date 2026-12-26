import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { REPOSITORY_ROOT } from '../src/index.ts';
import { filesAtBase, textAtBase } from './support/branch-base.ts';
import { docsProblem, newDocsProblems } from './support/package-docs.ts';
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

  it('[PKDO-04] an old gap does not fail, and a new package, a first page or a lost entry does', () => {
    expect(newDocsProblems([WITHOUT], () => WITHOUT)).toStrictEqual([]);
    expect(newDocsProblems([WITHOUT], () => undefined)).toHaveLength(1);
    expect(newDocsProblems([WITHOUT], () => ({ ...WITHOUT, pages: [] }))).toHaveLength(1);
    expect(newDocsProblems([WITHOUT], () => WITH)).toHaveLength(1);
    expect(newDocsProblems([WITH], () => WITHOUT)).toStrictEqual([]);
  });

  it('[PKDO-05] this branch adds no published package whose pages stay out of npm', () => {
    const packages = currentPackages();
    expect(packages.map(({ folder }) => folder)).toContain('packages/core');
    expect(textAtBase('packages/core/package.json').kind).toBe('text');
    const problems = newDocsProblems(packages, (folder) => {
      const manifest = textAtBase(`${folder}/package.json`);
      return manifest.kind === 'text'
        ? { folder, manifest: manifest.text, pages: filesAtBase(`${folder}/docs`) }
        : undefined;
    });
    expect(problems).toStrictEqual([]);
  });
});
