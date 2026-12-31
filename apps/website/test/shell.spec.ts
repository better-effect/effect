import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from '@rstest/core';

const ROOT = path.resolve(import.meta.dirname, '..');
const TMP = path.join(ROOT, '.tmp');
const ASTRO = 'astro';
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
const PROJECT_ENTRIES: readonly string[] = [
  'astro.config.ts',
  'tsconfig.json',
  'src',
  'package.json',
];
const SIDEBAR_ENTRY = "{ slug: 'docs' }";
const MISSING_ENTRY = "{ slug: 'missing' }";
const SITE_HEADER = /<header\b[^>]*\bclass="header(?:\s[^"]*)?"[^>]*>([\s\S]*?)<\/header>/;
const SIDEBAR = /<nav\b[^>]*\bclass="sidebar(?:\s[^"]*)?"[^>]*>([\s\S]*?)<\/nav>/;
const HEADING = /<h1[^>]*>([^<]*)<\/h1>/;
const TAGLINE = /<div[^>]*\bclass="[^"]*\btagline\b[^"]*"[^>]*>([^<]*)<\/div>/;
const SITE_TITLE_LINK = /<a[^>]*\bclass="[^"]*\bsite-title\b[^"]*"[^>]*>([\s\S]*?)<\/a>/;
const CURRENT_DOCS_LINK =
  /<a\b[^>]*\bhref="\/docs\/"[^>]*\baria-current="page"[^>]*>([\s\S]*?)<\/a>/;
const TAG = /<[^>]*>/g;
const HREF = /\bhref="([^"]*)"/g;
const LINKS_OUTSIDE_THE_SHELL = [
  '<header class="header"></header>',
  '<nav class="sidebar print:hidden"></nav>',
  `<main><a href="${DOCS_PATH}" aria-current="page">Introduction</a></main>`,
  `<footer><a href="${EXPECTED_REPOSITORY_URL}"></a><a href="${EXPECTED_FEED_URL}"></a></footer>`,
].join('');

type Build = (config: {
  readonly root: string;
  readonly outDir: string;
  readonly logLevel: 'error';
}) => Promise<unknown>;

const created: string[] = [];
let builtDir = '';

function tempDir(): string {
  mkdirSync(TMP, { recursive: true });
  const directory = mkdtempSync(path.join(TMP, 'shell-'));
  created.push(directory);
  return directory;
}

function isRecord(value: unknown): value is object {
  return typeof value === 'object' && value !== null;
}

function isBuild(value: unknown): value is Build {
  return typeof value === 'function';
}

async function buildSite(root: string, outDir: string): Promise<void> {
  const astro: unknown = await import(ASTRO);
  const build: unknown = isRecord(astro) ? Reflect.get(astro, 'build') : undefined;
  if (!isBuild(build)) return Promise.reject(new Error('astro exports no build function'));
  await build({ root, outDir, logLevel: 'error' });
}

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
  const copy = tempDir();
  for (const name of PROJECT_ENTRIES) {
    cpSync(path.join(ROOT, name), path.join(copy, name), { recursive: true });
  }
  const built = path.join(copy, 'dist');
  await buildSite(copy, built);
  builtDir = built;
}, BUILD_TIMEOUT_MS);

afterAll(() => {
  for (const directory of created) rmSync(directory, { recursive: true, force: true });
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

  it('[SH-02] [regression] the header names the site as text and holds no image', () => {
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
      const copy = tempDir();
      for (const name of PROJECT_ENTRIES) {
        cpSync(path.join(ROOT, name), path.join(copy, name), { recursive: true });
      }
      const configFile = path.join(copy, 'astro.config.ts');
      const original = readFileSync(configFile, 'utf8');
      const changed = original.replace(SIDEBAR_ENTRY, MISSING_ENTRY);
      expect(changed).not.toBe(original);
      writeFileSync(configFile, changed);
      await expect(buildSite(copy, path.join(copy, 'dist'))).rejects.toThrow(/missing/);
    },
    BUILD_TIMEOUT_MS,
  );
});
