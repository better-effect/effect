import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { isRecord } from '@better-effect/kernel/guards';
import { describe, expect, it } from '@rstest/core';
import type { NavPaths } from '../src/docs-nav-model.ts';
import { checkNav, NAV_FILES, writeNav } from '../src/docs-nav.ts';

const REPOSITORY = path.resolve(import.meta.dirname, '../../../..');
const CONVERSION = path.join(REPOSITORY, 'docs', 'conversion');

const PATHS: NavPaths = { bundles: 'docs/conversion', site: 'docs/site' };

const siteFile = (name: string): string => `${PATHS.site}/${name}`;

const GUIDE_BUNDLES: readonly string[] = ['P01-docs-v4.md', 'P02-docs-v4.md', 'P03-docs-v4.md'];

const fileComments = (name: string): number =>
  (readFileSync(path.join(CONVERSION, name), 'utf8').match(/<!-- file: /g) ?? []).length;

const blogRows = (): number => {
  let count = 0;
  let inTable = false;
  for (const line of readFileSync(path.join(CONVERSION, 'P06-blog.md'), 'utf8').split('\n')) {
    if (line === '| Path | Disposition | Target | Reason |') {
      inTable = true;
      continue;
    }
    if (!inTable) continue;
    if (!line.startsWith('|')) {
      inTable = false;
      continue;
    }
    if (!line.startsWith('|--')) count += 1;
  }
  return count;
};

interface PageLike {
  readonly slug: string;
  readonly title: string;
}

const isPage = (value: unknown): value is PageLike =>
  isRecord(value) &&
  Object.keys(value).length === 2 &&
  typeof value['slug'] === 'string' &&
  typeof value['title'] === 'string';

const isPageList = (value: unknown): value is readonly PageLike[] =>
  Array.isArray(value) && value.every(isPage);

interface SectionLike {
  readonly id: string;
  readonly pages: readonly PageLike[];
}

const isSection = (value: unknown): value is SectionLike =>
  isRecord(value) && typeof value['id'] === 'string' && isPageList(value['pages']);

interface NavLike {
  readonly guide: {
    readonly root: readonly PageLike[];
    readonly sections: readonly SectionLike[];
  };
  readonly site: readonly PageLike[];
  readonly v3: readonly PageLike[];
  readonly blog: readonly PageLike[];
}

const isNav = (value: unknown): value is NavLike =>
  isRecord(value) &&
  isRecord(value['guide']) &&
  isPageList(value['guide']['root']) &&
  Array.isArray(value['guide']['sections']) &&
  value['guide']['sections'].every(isSection) &&
  isPageList(value['site']) &&
  isPageList(value['v3']) &&
  isPageList(value['blog']);

const readValue = (file: string): unknown => {
  const value: unknown = JSON.parse(readFileSync(path.join(REPOSITORY, file), 'utf8'));
  return value;
};

const nav = (): NavLike => {
  const parsed: unknown = {
    guide: readValue(siteFile(NAV_FILES.guide)),
    site: readValue(siteFile(NAV_FILES.site)),
    v3: readValue(siteFile(NAV_FILES.v3)),
    blog: readValue(siteFile(NAV_FILES.blog)),
  };
  expect(isNav(parsed), 'the four docs/site/nav files parse to the nav tree').toBe(true);
  return isNav(parsed) ? parsed : { guide: { root: [], sections: [] }, site: [], v3: [], blog: [] };
};

const lineCount = (file: string): number =>
  readFileSync(path.join(REPOSITORY, file), 'utf8').trimEnd().split('\n').length;

describe('tools/docs-nav-current', () => {
  it('[NV-08] writeNav then checkNav leave four current nav files with the bundle counts', () => {
    expect(GUIDE_BUNDLES.map(fileComments).reduce((sum, n) => sum + n, 0)).toBe(110);
    expect(fileComments('P04-site-pages.md')).toBe(53);
    expect(fileComments('P05-docs-v3.md')).toBe(124);
    expect(blogRows()).toBe(256);
    expect(checkNav(REPOSITORY, PATHS)).toEqual({ kind: 'ok', value: [] });
    expect(writeNav(REPOSITORY, PATHS)).toEqual({ kind: 'ok', value: undefined });
    expect(checkNav(REPOSITORY, PATHS)).toEqual({ kind: 'ok', value: [] });
    const tree = nav();
    expect(tree.guide.root.map((page) => page.slug)).toEqual([
      'batching',
      'configuration',
      'getting-started',
      'onboarding',
      'runtime',
    ]);
    expect(tree.guide.sections.map((section) => section.id)).toEqual([
      'getting-started',
      'error-management',
      'requirements-management',
      'resource-management',
      'observability',
      'scheduling',
      'state-management',
      'caching',
      'concurrency',
      'stream',
      'sink',
      'testing',
      'code-style',
      'data-types',
      'trait',
      'behaviour',
      'schema',
      'platform',
    ]);
    const guidePages =
      tree.guide.root.length +
      tree.guide.sections.map((section) => section.pages.length).reduce((sum, n) => sum + n, 0);
    expect(guidePages).toBe(110);
    expect(tree.site).toHaveLength(53);
    expect(tree.v3).toHaveLength(124);
    expect(tree.blog).toHaveLength(256);
    for (const pages of [
      tree.guide.root,
      ...tree.guide.sections.map((section) => section.pages),
      tree.site,
      tree.v3,
      tree.blog,
    ]) {
      expect(new Set(pages.map((page) => page.slug)).size).toBe(pages.length);
      for (const page of pages) expect(Object.keys(page)).toEqual(['slug', 'title']);
    }
    expect(
      [NAV_FILES.guide, NAV_FILES.site, NAV_FILES.v3, NAV_FILES.blog].map(siteFile).map(lineCount),
    ).toEqual([152, 55, 126, 258]);
  });

  it('[NV-11] the four generated nav files declare their generator and gate', () => {
    for (const file of Object.values(NAV_FILES).map(siteFile)) {
      const answer = spawnSync(
        'git',
        ['check-attr', 'linguist-generated', 'generator', 'gate', '--', file],
        { cwd: REPOSITORY, encoding: 'utf8' },
      );
      expect(answer.stdout).toBe(
        [
          `${file}: linguist-generated: true`,
          `${file}: generator: nx:docs-nav`,
          `${file}: gate: spec:packages/tools/docs-nav/test/docs-nav-current.spec.ts`,
          '',
        ].join('\n'),
      );
    }
    expect(existsSync(path.join(REPOSITORY, 'docs/site/nav.json'))).toBe(false);
  });
});
