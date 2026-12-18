import { err, ok } from '@better-effect/core';
import type { Err, Ok } from '@better-effect/core';
import { DocsNavError } from './docs-nav-error.ts';
import type { NavOrder, NavPage } from './docs-nav-model.ts';
import { parseJsonSync } from './airlocks/script-io.ts';
import { isRecord } from '@better-effect/kernel/guards';

export interface ParsedNav {
  readonly guide: readonly NavPage[];
  readonly site: readonly NavPage[];
  readonly v3: readonly NavPage[];
  readonly blog: readonly NavPage[];
}

export const GUIDE_BUNDLES: readonly string[] = Object.freeze([
  'P01-docs-v4.md',
  'P02-docs-v4.md',
  'P03-docs-v4.md',
]);
export const SITE_BUNDLE = 'P04-site-pages.md';
export const V3_BUNDLE = 'P05-docs-v3.md';
export const BLOG_BUNDLE = 'P06-blog.md';
export const BUNDLE_NAMES: readonly string[] = Object.freeze([
  ...GUIDE_BUNDLES,
  SITE_BUNDLE,
  V3_BUNDLE,
  BLOG_BUNDLE,
]);

const GUIDE_PREFIX = 'web/content/docs/v4/';
const SITE_PREFIX = 'web/';
const V3_PREFIX = 'web/content/docs/v3/';
const BLOG_SOURCE_PREFIX = 'content/blog/';
const BLOG_HEADER = '| Path | Disposition | Target | Reason |';
const FILE_COMMENT = /<!-- file: (.+?) -->/g;
const HEADING = /^# (.+?) → better-effect[ \t]*$/m;
const UPSTREAM = /^Upstream page: (.+?)[ \t]*$/m;
const DISPOSITION = /^Page disposition: (.+?)[ \t]*$/m;
const LAST_EXTENSION = /\.[^./]+$/;
const MARKDOWN_SUFFIX = '.md';

export type Outcome<A> = Ok<A> | Err<DocsNavError>;

type Parsed<A> = Outcome<A>;

const failure = (message: string): Err<DocsNavError> => err(new DocsNavError({ message }));

export function splitRow(line: string): readonly string[] {
  const inner = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return inner.split(/(?<!\\)\|/).map((cell) => cell.trim());
}

const withoutExtension = (text: string): string => text.replace(LAST_EXTENSION, '');

const slugOf = (source: string, prefix: string): string =>
  withoutExtension(source.slice(prefix.length, -MARKDOWN_SUFFIX.length));

const fieldOf = (block: string, pattern: RegExp): string | undefined => pattern.exec(block)?.[1];

function pageOfBlock(
  bundle: string,
  prefix: string,
  source: string,
  block: string,
): Parsed<NavPage> {
  const title = fieldOf(block, HEADING);
  const upstream = fieldOf(block, UPSTREAM);
  const disposition = fieldOf(block, DISPOSITION);
  if (!source.startsWith(prefix) || !source.endsWith(MARKDOWN_SUFFIX)) {
    return failure(`${bundle}: ${source} does not start with ${prefix} and end with .md`);
  }
  if (title === undefined || upstream === undefined || disposition === undefined) {
    return failure(`${bundle}: ${source} lacks its title, Upstream page or Page disposition line`);
  }
  return ok({
    slug: slugOf(source, prefix),
    title,
    source,
    upstream,
    disposition,
  });
}

function parseFileBlocks(bundle: string, prefix: string, text: string): Parsed<readonly NavPage[]> {
  const marks = [...text.matchAll(FILE_COMMENT)];
  const pages: NavPage[] = [];
  for (const [index, mark] of marks.entries()) {
    const start = mark.index + mark[0].length;
    const end = marks[index + 1]?.index ?? text.length;
    const page = pageOfBlock(bundle, prefix, mark[1] ?? '', text.slice(start, end));
    if (page.kind !== 'ok') return page;
    pages.push(page.value);
  }
  return ok(pages);
}

function blogPage(path: string, disposition: string): NavPage {
  const source = `${BLOG_SOURCE_PREFIX}${path}`;
  return {
    slug: withoutExtension(path),
    title: withoutExtension(path.slice(path.lastIndexOf('/') + 1)),
    source,
    upstream: source,
    disposition,
  };
}

function parseBlog(text: string): Parsed<readonly NavPage[]> {
  const pages: NavPage[] = [];
  let inTable = false;
  for (const line of text.split('\n')) {
    if (line.trim() === BLOG_HEADER) {
      inTable = true;
    } else if (inTable && !line.startsWith('|')) {
      inTable = false;
    } else if (inTable && !line.startsWith('|--')) {
      const cells = splitRow(line);
      const path = (cells[0] ?? '').replace(/^`+/, '').replace(/`+$/, '').trim();
      if (path === '') {
        return failure(`${BLOG_BUNDLE}: row ${String(pages.length + 1)} has an empty Path cell`);
      }
      pages.push(blogPage(path, cells[1] ?? ''));
    }
  }
  return ok(pages);
}

export function findDuplicate(pages: readonly NavPage[]): string | undefined {
  const seen = new Map<string, string>();
  for (const page of pages) {
    const first = seen.get(page.slug);
    if (first !== undefined) {
      return `slug ${page.slug} is built from both ${first} and ${page.source}`;
    }
    seen.set(page.slug, page.source);
  }
  return undefined;
}

function unique(label: string, pages: Parsed<readonly NavPage[]>): Parsed<readonly NavPage[]> {
  if (pages.kind !== 'ok') return pages;
  const duplicate = findDuplicate(pages.value);
  return duplicate === undefined ? pages : failure(`${label}: ${duplicate}`);
}

function parseGuide(files: Readonly<Record<string, string>>): Parsed<readonly NavPage[]> {
  const pages: NavPage[] = [];
  for (const bundle of GUIDE_BUNDLES) {
    const parsed = parseFileBlocks(bundle, GUIDE_PREFIX, files[bundle] ?? '');
    if (parsed.kind !== 'ok') return parsed;
    pages.push(...parsed.value);
  }
  return unique('P01-P03', ok(pages));
}

export function parseBundles(files: Readonly<Record<string, string>>): Parsed<ParsedNav> {
  const guide = parseGuide(files);
  if (guide.kind !== 'ok') return guide;
  const site = unique(
    SITE_BUNDLE,
    parseFileBlocks(SITE_BUNDLE, SITE_PREFIX, files[SITE_BUNDLE] ?? ''),
  );
  if (site.kind !== 'ok') return site;
  const v3 = unique(V3_BUNDLE, parseFileBlocks(V3_BUNDLE, V3_PREFIX, files[V3_BUNDLE] ?? ''));
  if (v3.kind !== 'ok') return v3;
  const blog = unique(BLOG_BUNDLE, parseBlog(files[BLOG_BUNDLE] ?? ''));
  if (blog.kind !== 'ok') return blog;
  return ok({ guide: guide.value, site: site.value, v3: v3.value, blog: blog.value });
}

const isStrings = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every((entry) => typeof entry === 'string');

interface OrderSection {
  readonly id: string;
  readonly slugs: readonly string[];
}

const isOrderSection = (value: unknown): value is OrderSection =>
  isRecord(value) && typeof value['id'] === 'string' && isStrings(value['slugs']);

const isPin = (value: unknown): value is NavOrder['pin'] =>
  isRecord(value) &&
  typeof value['repository'] === 'string' &&
  typeof value['commit'] === 'string' &&
  typeof value['effect'] === 'string';

const isOrder = (value: unknown): value is NavOrder =>
  isRecord(value) &&
  isPin(value['pin']) &&
  isStrings(value['root']) &&
  Array.isArray(value['sections']) &&
  value['sections'].every(isOrderSection);

export function parseOrder(text: string): Parsed<NavOrder> {
  const parsed = parseJsonSync(text, 'nav-order.json');
  if (parsed.kind !== 'ok') return failure('nav-order.json is not valid JSON');
  return isOrder(parsed.value)
    ? ok(parsed.value)
    : failure('nav-order.json must hold pin, root and sections with id and slugs');
}

export function parseTitles(text: string): Parsed<Readonly<Record<string, string>>> {
  const parsed = parseJsonSync(text, 'nav-titles.json');
  if (parsed.kind !== 'ok') return failure('nav-titles.json is not valid JSON');
  const entries = isRecord(parsed.value) ? Object.entries(parsed.value) : [];
  const titles: Record<string, string> = {};
  for (const [slug, title] of entries) {
    if (typeof title !== 'string') return failure(`nav-titles.json: ${slug} is not a title string`);
    titles[slug] = title;
  }
  return isRecord(parsed.value)
    ? ok(titles)
    : failure('nav-titles.json must map a slug to a title string');
}
