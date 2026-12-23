import path from 'node:path';
import { argv } from 'node:process';
import { err, ok } from '@better-effect/core';
import type { Err } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import { hasDirectoryEntry, readTextSync } from '@better-effect/tools-io/script-io';
import { writeTextSync } from './airlocks/docs-nav-io.ts';
import { DocsNavError } from './docs-nav-error.ts';
import type {
  NavFile,
  NavKind,
  NavOrder,
  NavPage,
  NavSection,
  SourcePage,
} from './docs-nav-model.ts';
import { BUNDLE_NAMES, parseBundles, parseOrder, parseTitles } from './docs-nav-parse.ts';
import type { Outcome, ParsedNav } from './docs-nav-parse.ts';

export const NAV_FILE = 'docs/site/nav.json';
export const NAV_FILES: Readonly<Record<NavKind, string>> = {
  guide: 'docs/site/nav/guide.json',
  site: 'docs/site/nav/site.json',
  v3: 'docs/site/nav/v3.json',
  blog: 'docs/site/nav/blog.json',
};
export const ORDER_FILE = 'docs/site/nav-order.json';
export const TITLES_FILE = 'docs/site/nav-titles.json';
export const BUNDLES_DIR = 'docs/conversion';
export const USAGE = 'node tools/scripts/docs-nav.ts [--write]';

const WRITE_FLAG = '--write';
const WRITE_COMMAND = `node tools/scripts/docs-nav.ts ${WRITE_FLAG}`;
const EXIT_CLEAN = 0;
const EXIT_FINDINGS = 1;
const EXIT_INPUT = 2;

type NavResult<A> = Outcome<A>;

interface Inputs {
  readonly parsed: ParsedNav;
  readonly order: NavOrder;
  readonly titles: Readonly<Record<string, string>>;
}

const failure = (message: string): Err<DocsNavError> => err(new DocsNavError({ message }));

function readInput(root: string, file: string): NavResult<string> {
  const text = readTextSync(path.join(root, file), file);
  if (text.kind === 'ok') return text;
  return failure(text.kind === 'failure' ? text.error.message : `${file} cannot be read`);
}

function readBundles(root: string): NavResult<Readonly<Record<string, string>>> {
  const there = hasDirectoryEntry(path.join(root, BUNDLES_DIR));
  if (there.kind === 'ok' && !there.value) return failure(`${BUNDLES_DIR} is missing`);
  const files: Record<string, string> = {};
  for (const name of BUNDLE_NAMES) {
    const text = readInput(root, `${BUNDLES_DIR}/${name}`);
    if (text.kind !== 'ok') return text;
    files[name] = text.value;
  }
  return ok(files);
}

function loadInputs(root: string): NavResult<Inputs> {
  const files = readBundles(root);
  if (files.kind !== 'ok') return files;
  const parsed = parseBundles(files.value);
  if (parsed.kind !== 'ok') return parsed;
  const orderText = readInput(root, ORDER_FILE);
  if (orderText.kind !== 'ok') return orderText;
  const order = parseOrder(orderText.value);
  if (order.kind !== 'ok') return order;
  const titlesText = readInput(root, TITLES_FILE);
  if (titlesText.kind !== 'ok') return titlesText;
  const titles = parseTitles(titlesText.value);
  if (titles.kind !== 'ok') return titles;
  return ok({ parsed: parsed.value, order: order.value, titles: titles.value });
}

const sectionTitle = (id: string): string =>
  id
    .split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');

const titled: (page: SourcePage, titles: Readonly<Record<string, string>>) => NavPage =
  notImplemented;

function orderProblem(guide: readonly NavPage[], order: NavOrder): string | undefined {
  const listed = [...order.root, ...order.sections.flatMap((section) => section.slugs)];
  const known = new Set(guide.map((page) => page.slug));
  const placed = new Set(listed);
  const missing = guide.find((page) => !placed.has(page.slug));
  if (missing !== undefined) return `${missing.slug} is missing from ${ORDER_FILE}`;
  const extra = listed.find((slug) => !known.has(slug));
  if (extra !== undefined) return `${ORDER_FILE} lists ${extra}, which no page of P01-P03 has`;
  const twice = listed.find((slug, index) => listed.indexOf(slug) !== index);
  return twice === undefined ? undefined : `${ORDER_FILE} lists ${twice} twice`;
}

function buildNav(inputs: Inputs): NavResult<NavFile> {
  const { parsed, order, titles } = inputs;
  const problem = orderProblem(parsed.guide, order);
  if (problem !== undefined) return failure(problem);
  const bySlug = new Map(parsed.guide.map((page) => [page.slug, titled(page, titles)]));
  const pagesOf = (slugs: readonly string[]): readonly NavPage[] =>
    slugs.flatMap((slug) => bySlug.get(slug) ?? []);
  const sections: readonly NavSection[] = order.sections.map((section) => ({
    id: section.id,
    title: sectionTitle(section.id),
    pages: pagesOf(section.slugs),
  }));
  const flat = (pages: readonly SourcePage[]): readonly NavPage[] =>
    pages.map((page) => titled(page, titles));
  return ok({
    guide: { root: pagesOf(order.root), sections },
    site: flat(parsed.site),
    v3: flat(parsed.v3),
    blog: flat(parsed.blog),
  });
}

function renderNav(root: string): NavResult<string> {
  const inputs = loadInputs(root);
  if (inputs.kind !== 'ok') return inputs;
  const nav = buildNav(inputs.value);
  return nav.kind === 'ok' ? ok(`${JSON.stringify(nav.value, null, 2)}\n`) : nav;
}

export function checkNav(root: string): NavResult<readonly string[]> {
  const expected = renderNav(root);
  if (expected.kind !== 'ok') return expected;
  const current = readTextSync(path.join(root, NAV_FILE), NAV_FILE);
  if (current.kind !== 'ok') return ok([`${NAV_FILE} is missing: run ${WRITE_COMMAND}`]);
  return ok(current.value === expected.value ? [] : [`${NAV_FILE} is stale: run ${WRITE_COMMAND}`]);
}

export function writeNav(root: string): NavResult<void> {
  const rendered = renderNav(root);
  if (rendered.kind !== 'ok') return rendered;
  const written = writeTextSync(path.join(root, NAV_FILE), rendered.value, NAV_FILE);
  if (written.kind === 'ok') return ok(undefined);
  return failure(written.kind === 'failure' ? written.error.message : `${NAV_FILE} not written`);
}

function reportFailure(answer: Err<DocsNavError>): number {
  console.error(answer.error.message);
  return EXIT_INPUT;
}

function runCheck(cwd: string): number {
  const found = checkNav(cwd);
  if (found.kind !== 'ok') return reportFailure(found);
  for (const finding of found.value) console.error(finding);
  return found.value.length === 0 ? EXIT_CLEAN : EXIT_FINDINGS;
}

export function main(args: readonly string[], cwd: string): number {
  const [flag, ...extra] = args;
  if (extra.length > 0 || (flag !== undefined && flag !== WRITE_FLAG)) {
    console.error(USAGE);
    return EXIT_INPUT;
  }
  if (flag === undefined) return runCheck(cwd);
  const written = writeNav(cwd);
  return written.kind === 'ok' ? EXIT_CLEAN : reportFailure(written);
}

if (argv[1] === import.meta.filename) {
  process.exitCode = main(argv.slice(2), process.cwd());
}
