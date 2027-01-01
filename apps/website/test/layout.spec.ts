import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from '@rstest/core';
import { buildSite, createSiteCopies } from './support/site-copy.ts';

const BUILD_TIMEOUT_MS = 120_000;
const APP_ROOT = path.resolve(import.meta.dirname, '..');
const ASSET_FOLDERS: readonly string[] = ['src', 'public'];
const ASSET_EXTENSIONS: readonly string[] = [
  '.astro',
  '.ts',
  '.css',
  '.json',
  '.md',
  '.mdx',
  '.svg',
];
const OUTSIDE_STYLE = /@font-face|@import url\(/;
const SITE_TITLE = 'better-effect';
const REPOSITORY_URL = 'https://github.com/better-effect/effect';
const FEED_URL = 'https://github.com/better-effect/effect/releases.atom';
const SEARCH_SCRIPT = 'pagefind/pagefind.js';
const TOP_BAR = 'top-bar';
const SIDE_NAV = 'side-nav';
const PAGE_BODY = 'page-body';
const ON_THIS_PAGE = 'on-this-page';
const LANDING = 'index.html';
const NOT_FOUND = '404.html';
const HEADINGS_PAGE = 'docs/fixture-headings/index.html';
const PLAIN_PAGE = 'docs/fixture-plain/index.html';
const DOCS_PAGES: Readonly<Record<string, string>> = {
  '/docs/fixture-plain/': PLAIN_PAGE,
  '/docs/': 'docs/index.html',
  '/docs/fixture-headings/': HEADINGS_PAGE,
  '/docs/rules/lint-rules/': 'docs/rules/lint-rules/index.html',
};
const EVERY_PAGE: readonly string[] = [LANDING, NOT_FOUND, ...Object.values(DOCS_PAGES)];
const CODE_SAMPLE = 'const answer = 42;';
const PLAIN_SENTENCE = 'This fixture page has one sentence and no heading.';
const HEADINGS_SOURCE = [
  '---',
  'title: Fixture with headings',
  '---',
  '',
  '### Early',
  '',
  '## Alpha',
  '',
  '### Alpha child',
  '',
  '## Beta',
  '',
  '```ts',
  CODE_SAMPLE,
  '```',
  '',
].join('\n');
const PLAIN_SOURCE = ['---', 'title: Fixture plain', '---', '', PLAIN_SENTENCE, ''].join('\n');
const NAVIGATION = [
  {
    id: 'second-by-name',
    title: 'Zebra section',
    pages: [
      { slug: 'docs/fixture-plain', title: 'Plain fixture' },
      { slug: 'docs', title: 'Introduction' },
    ],
  },
  {
    id: 'first-by-name',
    title: 'Apple section',
    pages: [
      { slug: 'docs/fixture-headings', title: 'Headings fixture' },
      { slug: 'docs/rules/lint-rules', title: 'Lint rules' },
    ],
  },
];
const REGION = /(<(header|nav|main)\b[^>]*\sdata-region="([^"]*)"[^>]*>)([\s\S]*?)<\/\2>/g;
const REGION_NAME = /\sdata-region="([^"]*)"/g;
const SITE_TITLE_LINK =
  /<a\b(?=[^>]*\sdata-role="site-title")(?=[^>]*\shref="\/")[^>]*>([\s\S]*?)<\/a>/;
const SEARCH_FORM = /<form\b(?=[^>]*\srole="search")[^>]*\sdata-search-script="([^"]*)"[^>]*>/;
const SECTION_OR_LINK = /<(h2|a)\b[^>]*>([\s\S]*?)<\/\1>/g;
const LINK = /<a\b[^>]*\shref="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g;
const CURRENT_LINK = /<a\b(?=[^>]*\saria-current="page")[^>]*\shref="([^"]*)"/g;
const HREF = /\shref="([^"]*)"/g;
const ID = /\sid="([^"]*)"/g;
const LIST_START = /<ul\b/g;
const LIST_END = /<\/ul>/g;
const BUTTON = /<button\b[^>]*>/g;
const CODE_WRAPPER = /<div\b[^>]*\sclass="expressive-code"/;
const COPY_BUTTON = /<button\b[^>]*\sdata-code="([^"]*)"/;
const TAG = /<[^>]*>/g;

interface Region {
  readonly opening: string;
  readonly content: string;
}

const copies = createSiteCopies('layout-');
let siteFolder = '';

const pageOf = (name: string): string => readFileSync(path.join(siteFolder, name), 'utf8');

const textOf = (html: string): string => html.replaceAll(TAG, '').trim();

const capturesOf = (pattern: RegExp, html: string): readonly string[] =>
  [...html.matchAll(pattern)].map(([, capture]) => capture ?? '');

function regionOf(html: string, wanted: string): Region {
  const found = [...html.matchAll(REGION)].find(([, , , name]) => name === wanted);
  return { opening: found?.[1] ?? '', content: found?.[4] ?? '' };
}

const depthAt = (html: string, position: number): number => {
  const before = html.slice(0, position);
  return [...before.matchAll(LIST_START)].length - [...before.matchAll(LIST_END)].length;
};

const navButtonsOf = (html: string): readonly string[] =>
  [...regionOf(html, TOP_BAR).content.matchAll(BUTTON)]
    .map(([button]) => button)
    .filter((button) => button.includes(' aria-controls="'));

const assetsOf = (folder: string): readonly string[] =>
  existsSync(folder)
    ? readdirSync(folder, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => path.join(entry.parentPath, entry.name))
    : [];

beforeAll(async () => {
  const { root } = copies.copy();
  const pages = path.join(root, 'src/content/docs/docs');
  const data = path.join(root, 'src/data');
  mkdirSync(data, { recursive: true });
  writeFileSync(path.join(pages, 'fixture-headings.md'), HEADINGS_SOURCE);
  writeFileSync(path.join(pages, 'fixture-plain.md'), PLAIN_SOURCE);
  writeFileSync(path.join(data, 'navigation.json'), JSON.stringify(NAVIGATION));
  siteFolder = path.join(root, 'dist');
  await buildSite(root, siteFolder);
}, BUILD_TIMEOUT_MS);

afterAll(() => {
  copies.removeAll();
});

describe('website layout', () => {
  it('[LY-01] a docs page holds the top bar, side nav, page body and on-this-page regions in order', () => {
    const html = pageOf(HEADINGS_PAGE);
    const expected = [TOP_BAR, SIDE_NAV, PAGE_BODY, ON_THIS_PAGE];
    expect(capturesOf(REGION_NAME, html)).toEqual(expected);
    expect([...html.matchAll(REGION)].map(([, , tag]) => tag)).toEqual([
      'header',
      'nav',
      'main',
      'nav',
    ]);
  });

  it('[LY-02] the top bar of every page names the site as text, links the repository and the feed, and has a search control', () => {
    for (const name of EVERY_PAGE) {
      const topBar = regionOf(pageOf(name), TOP_BAR).content;
      const siteTitle = SITE_TITLE_LINK.exec(topBar)?.[1] ?? '';
      expect(textOf(siteTitle), name).toBe(SITE_TITLE);
      expect(siteTitle, name).not.toMatch(/<img|<svg/);
      expect(capturesOf(HREF, topBar), name).toEqual(
        expect.arrayContaining([REPOSITORY_URL, FEED_URL]),
      );
      expect(SEARCH_FORM.exec(topBar)?.[1], name).toBe(`/${SEARCH_SCRIPT}`);
    }
  });

  it('[LY-03] the side nav lists sections and pages in file order and marks only the current page', () => {
    const labels = NAVIGATION.flatMap(({ title, pages }) => [
      title,
      ...pages.map((entry) => entry.title),
    ]);
    const links = NAVIGATION.flatMap(({ pages }) => pages.map(({ slug }) => `/${slug}/`));
    for (const [url, name] of Object.entries(DOCS_PAGES)) {
      const sideNav = regionOf(pageOf(name), SIDE_NAV).content;
      const entries = [...sideNav.matchAll(SECTION_OR_LINK)];
      const shown = entries.map(([, , label]) => textOf(label ?? ''));
      expect(shown, name).toEqual(labels);
      expect(capturesOf(HREF, sideNav), name).toEqual(links);
      expect(capturesOf(CURRENT_LINK, sideNav), name).toEqual([url]);
    }
  });

  it('[LY-04] the on-this-page list links each heading and nests h3 under h2', () => {
    const html = pageOf(HEADINGS_PAGE);
    const list = regionOf(html, ON_THIS_PAGE).content;
    const entries = [...list.matchAll(LINK)].map((link) => ({
      href: link[1],
      text: textOf(link[2] ?? ''),
      depth: depthAt(list, link.index),
    }));
    expect(entries).toEqual([
      { href: '#early', text: 'Early', depth: 1 },
      { href: '#alpha', text: 'Alpha', depth: 1 },
      { href: '#alpha-child', text: 'Alpha child', depth: 2 },
      { href: '#beta', text: 'Beta', depth: 1 },
    ]);
    expect(capturesOf(ID, regionOf(html, PAGE_BODY).content)).toEqual(
      expect.arrayContaining(['early', 'alpha', 'alpha-child', 'beta']),
    );
  });

  it('[LY-05] [regression] a ts block is rendered by expressive code with a copy button', () => {
    const html = pageOf(HEADINGS_PAGE);
    expect(html).toMatch(CODE_WRAPPER);
    expect(COPY_BUTTON.exec(html)?.[1]).toBe(CODE_SAMPLE);
  });

  it('[LY-06] a page with no h2 or h3 has no on-this-page region (exceptional)', () => {
    const html = pageOf(PLAIN_PAGE);
    expect(capturesOf(REGION_NAME, html)).toEqual([TOP_BAR, SIDE_NAV, PAGE_BODY]);
    expect(textOf(regionOf(html, PAGE_BODY).content)).toContain(PLAIN_SENTENCE);
  });

  it('[LY-08] [regression] the site ships only its own text assets and no font or outside stylesheet', () => {
    const files = ASSET_FOLDERS.flatMap((folder) => assetsOf(path.join(APP_ROOT, folder)));
    expect(files.length).toBeGreaterThan(0);
    expect(files.filter((file) => !ASSET_EXTENSIONS.includes(path.extname(file)))).toEqual([]);
    const styles = files.filter((file) => path.extname(file) === '.css');
    expect(styles.filter((file) => OUTSIDE_STYLE.test(readFileSync(file, 'utf8')))).toEqual([]);
  });

  it('[LY-09] [regression] the build writes the search script', () => {
    expect(existsSync(path.join(siteFolder, SEARCH_SCRIPT))).toBe(true);
  });

  it('[LY-10] the top bar button of a docs page controls the side nav', () => {
    for (const name of Object.values(DOCS_PAGES)) {
      const html = pageOf(name);
      const buttons = navButtonsOf(html);
      expect(buttons, name).toHaveLength(1);
      expect(buttons[0], name).toContain(` aria-controls="${SIDE_NAV}"`);
      expect(buttons[0], name).toContain(' aria-expanded="false"');
      expect(capturesOf(ID, regionOf(html, SIDE_NAV).opening), name).toEqual([SIDE_NAV]);
    }
    for (const name of [LANDING, NOT_FOUND]) {
      const html = pageOf(name);
      expect(capturesOf(REGION_NAME, html), name).not.toContain(SIDE_NAV);
      expect(navButtonsOf(html), name).toEqual([]);
    }
  });
});
