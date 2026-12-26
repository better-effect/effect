import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from '@rstest/core';
import { buildSite, createSiteCopies } from './support/site-copy.ts';

const BUILD_TIMEOUT_MS = 120_000;
const EXPECTED_TITLE = 'better-effect';
const EXPECTED_TAGLINE =
  'Typed errors, typed dependencies, structured concurrency and cancellation on native async/await.';
const EXPECTED_REPOSITORY_URL = 'https://github.com/better-effect/effect';
const EXPECTED_FEED_URL = 'https://github.com/better-effect/effect/releases.atom';
const DOCS_PATH = '/docs/';
const LANDING = 'index.html';
const INTRODUCTION = 'docs/index.html';
const NOT_FOUND = '404.html';
const EVERY_PAGE: readonly string[] = [LANDING, INTRODUCTION, NOT_FOUND];
const MISSING_SLUG_NAVIGATION = [
  {
    id: 'start-here',
    title: 'Start here',
    pages: [{ slug: 'no-such-page', title: 'No such page' }],
  },
];
const SITE_HEADER = /<header\b[^>]*\bdata-region="top-bar"[^>]*>([\s\S]*?)<\/header>/;
const SIDEBAR = /<nav\b[^>]*\bdata-region="side-nav"[^>]*>([\s\S]*?)<\/nav>/;
const HEADING = /<h1[^>]*>([^<]*)<\/h1>/;
const TAGLINE = /<p\b[^>]*\bdata-role="tagline"[^>]*>([^<]*)<\/p>/;
const SITE_TITLE_LINK = /<a\b[^>]*\bdata-role="site-title"[^>]*>([\s\S]*?)<\/a>/;
const CURRENT_DOCS_LINK =
  /<a\b(?=[^>]*\bhref="\/docs\/")(?=[^>]*\baria-current="page")[^>]*>([\s\S]*?)<\/a>/;
const TAG = /<[^>]*>/g;
const HREF = /\bhref="([^"]*)"/g;
const LINKS_OUTSIDE_THE_SHELL = [
  '<header data-region="top-bar"></header>',
  '<nav id="side-nav" data-region="side-nav"></nav>',
  `<main><a href="${DOCS_PATH}" aria-current="page">Introduction</a></main>`,
  `<footer><a href="${EXPECTED_REPOSITORY_URL}"></a><a href="${EXPECTED_FEED_URL}"></a></footer>`,
].join('');

const copies = createSiteCopies('shell-');
let builtDir = '';

function page(name: string): string {
  const file = path.join(builtDir, name);
  return existsSync(file) ? readFileSync(file, 'utf8') : '';
}

const textOf = (html: string): string => html.replaceAll(TAG, '').trim();

const hrefsOf = (html: string): readonly string[] =>
  [...html.matchAll(HREF)].map(([, href]) => href ?? '');

const captured = (pattern: RegExp, html: string): string => pattern.exec(html)?.[1] ?? '';

const headerOf = (html: string): string => captured(SITE_HEADER, html);

const sidebarOf = (html: string): string => captured(SIDEBAR, html);

const currentDocsTextOf = (html: string): string =>
  textOf(captured(CURRENT_DOCS_LINK, sidebarOf(html)));

beforeAll(async () => {
  const { root } = copies.copy();
  const built = path.join(root, 'dist');
  await buildSite(root, built);
  builtDir = built;
}, BUILD_TIMEOUT_MS);

afterAll(() => {
  copies.removeAll();
});

describe('website shell', () => {
  it('[SH-01] the landing page and the introduction page carry the product wording and the docs link', () => {
    expect(EVERY_PAGE.filter((name) => page(name) === '')).toEqual([]);
    const landing = page(LANDING);
    expect(captured(HEADING, landing)).toBe(EXPECTED_TITLE);
    expect(captured(TAGLINE, landing)).toBe(EXPECTED_TAGLINE);
    expect(hrefsOf(landing)).toContain(DOCS_PATH);
    expect(captured(HEADING, page(INTRODUCTION))).toBe('Introduction');
  });

  it('[SH-02] the header names the site as text and holds no image', () => {
    const rendered = EVERY_PAGE.filter((built) => page(built) !== '');
    expect(rendered).toEqual(expect.arrayContaining([LANDING, NOT_FOUND]));
    for (const name of rendered) {
      const link = captured(SITE_TITLE_LINK, headerOf(page(name)));
      expect(textOf(link)).toBe(EXPECTED_TITLE);
      expect(link).not.toMatch(/<img|<svg/);
    }
  });

  it('[SH-03] the header of every page links the repository and its releases feed', () => {
    const outside = hrefsOf(headerOf(LINKS_OUTSIDE_THE_SHELL));
    expect(outside).not.toContain(EXPECTED_REPOSITORY_URL);
    expect(outside).not.toContain(EXPECTED_FEED_URL);
    for (const name of EVERY_PAGE) {
      const header = headerOf(page(name));
      expect(header).not.toBe('');
      const hrefs = hrefsOf(header);
      expect(hrefs).toContain(EXPECTED_REPOSITORY_URL);
      expect(hrefs).toContain(EXPECTED_FEED_URL);
    }
  });

  it('[SH-04] the sidebar marks the introduction page as the current page', () => {
    expect(currentDocsTextOf(LINKS_OUTSIDE_THE_SHELL)).toBe('');
    expect(sidebarOf(page(INTRODUCTION))).not.toBe('');
    expect(currentDocsTextOf(page(INTRODUCTION))).toBe('Introduction');
  });

  it(
    '[SH-05] a sidebar entry without a page fails the build and names the missing slug',
    async () => {
      const { root } = copies.copy();
      const dataFolder = path.join(root, 'src/data');
      mkdirSync(dataFolder, { recursive: true });
      writeFileSync(
        path.join(dataFolder, 'navigation.json'),
        JSON.stringify(MISSING_SLUG_NAVIGATION),
      );
      await expect(buildSite(root, path.join(root, 'dist'))).rejects.toThrow(/no-such-page/);
    },
    BUILD_TIMEOUT_MS,
  );
});
