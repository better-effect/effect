import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { checkNav, NAV_FILE } from '../docs-nav.ts';

const REPOSITORY = path.resolve(import.meta.dirname, '../../..');
const CONVERSION = path.join(REPOSITORY, 'docs', 'conversion');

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

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null;

interface PageLike {
  readonly slug: string;
}

const isPage = (value: unknown): value is PageLike =>
  isRecord(value) && typeof value['slug'] === 'string';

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

const nav = (): NavLike => {
  const parsed: unknown = JSON.parse(readFileSync(path.join(REPOSITORY, NAV_FILE), 'utf8'));
  expect(isNav(parsed), 'docs/site/nav.json parses to the nav tree').toBe(true);
  return isNav(parsed) ? parsed : { guide: { root: [], sections: [] }, site: [], v3: [], blog: [] };
};

describe('tools/docs-nav-current', () => {
  it('[NV-08] [regression] the bundles hold 110 guide pages, 53 site pages, 124 v3 pages and 256 blog rows', () => {
    expect(GUIDE_BUNDLES.map(fileComments).reduce((sum, n) => sum + n, 0)).toBe(110);
    expect(fileComments('P04-site-pages.md')).toBe(53);
    expect(fileComments('P05-docs-v3.md')).toBe(124);
    expect(blogRows()).toBe(256);
  });

  it('[NV-08] writeNav then checkNav leave a current nav.json with five root pages, 18 sections and the bundle counts', () => {
    expect(checkNav(REPOSITORY)).toEqual({ kind: 'ok', value: [] });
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
    }
  });

  it('[NV-11] the generated nav file is declared generated with its generator and its gate', () => {
    const answer = spawnSync(
      'git',
      ['check-attr', 'linguist-generated', 'generator', 'gate', '--', NAV_FILE],
      {
        cwd: REPOSITORY,
        encoding: 'utf8',
      },
    );
    expect(answer.stdout).toBe(
      [
        'docs/site/nav.json: linguist-generated: true',
        'docs/site/nav.json: generator: nx:docs-nav',
        'docs/site/nav.json: gate: spec:tools/scripts/test/docs-nav-current.spec.ts',
        '',
      ].join('\n'),
    );
  });
});
