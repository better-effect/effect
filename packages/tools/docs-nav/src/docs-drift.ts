import path from 'node:path';
import { err, ok } from '@better-effect/core';
import type { Err, Result } from '@better-effect/core';
import { isRecord, outcomeMessage } from '@better-effect/kernel/guards';
import { takeOption } from '@better-effect/tools-io/options';
import { readTextSync } from '@better-effect/tools-io/script-io';
import type { ScriptIoError } from '@better-effect/tools-io/script-io-error';
import { DocsNavError } from './docs-nav-error.ts';
import type { NavOrder } from './docs-nav-model.ts';
import { parseOrder } from './docs-nav-parse.ts';
import type { Outcome } from './docs-nav-parse.ts';
import { ORDER_FILE } from './docs-nav.ts';

export interface MovedPage {
  readonly from: string;
  readonly to: string;
}

export interface DocsDrift {
  readonly added: readonly string[];
  readonly removed: readonly string[];
  readonly moved: readonly MovedPage[];
}

export type ReadGithub = (
  origin: string,
  path: string,
  token: string,
) => Promise<Result<unknown, ScriptIoError>>;

export const DRIFT_USAGE = 'docs-drift --site <folder> --pages <folder in the docs repository>';
export const TOKEN_MESSAGE =
  'GITHUB_TOKEN is not set: run GITHUB_TOKEN="$(gh auth token)" pnpm nx run tools-docs-nav:drift';
export const EXIT_REPORT = 0;

const SITE_OPTION = '--site';
const PAGES_OPTION = '--pages';
const GITHUB_ORIGIN = 'https://api.github.com';
const CURRENT_BRANCH = 'main';
const PAGE_EXTENSION: Readonly<RegExp> = Object.freeze(/\.mdx?$/);
const EXIT_INPUT = 2;

interface TreeEntry {
  readonly path: string;
  readonly type: string;
}

interface Tree {
  readonly tree: readonly TreeEntry[];
  readonly truncated: boolean;
}

interface Options {
  readonly site: string;
  readonly pages: string;
}

const failure = (message: string): Err<DocsNavError> => err(new DocsNavError({ message }));

const lastSegment = (slug: string): string => slug.slice(slug.lastIndexOf('/') + 1);

function movedPage(
  from: string,
  gone: readonly string[],
  fresh: readonly string[],
): MovedPage | undefined {
  const name = lastSegment(from);
  const [to, ...others] = fresh.filter((slug) => lastSegment(slug) === name);
  const sources = gone.filter((slug) => lastSegment(slug) === name);
  return to === undefined || others.length > 0 || sources.length > 1 ? undefined : { from, to };
}

export function driftOf(pinned: readonly string[], current: readonly string[]): DocsDrift {
  const before = new Set(pinned);
  const now = new Set(current);
  const gone = pinned.filter((slug) => !now.has(slug));
  const fresh = current.filter((slug) => !before.has(slug));
  const moved = gone.flatMap((slug) => movedPage(slug, gone, fresh) ?? []);
  const sources = new Set(moved.map((page) => page.from));
  const targets = new Set(moved.map((page) => page.to));
  return {
    added: fresh.filter((slug) => !targets.has(slug)).toSorted(),
    removed: gone.filter((slug) => !sources.has(slug)).toSorted(),
    moved,
  };
}

const isTreeEntry = (value: unknown): value is TreeEntry =>
  isRecord(value) && typeof value['path'] === 'string' && typeof value['type'] === 'string';

const isTree = (value: unknown): value is Tree =>
  isRecord(value) &&
  typeof value['truncated'] === 'boolean' &&
  Array.isArray(value['tree']) &&
  value['tree'].every(isTreeEntry);

function pagesOf(answer: unknown, folder: string): Outcome<readonly string[]> {
  if (!isTree(answer)) return failure('the tree answer of GitHub holds no list of files');
  if (answer.truncated) return failure('the tree answer of GitHub is truncated');
  const prefix = `${folder}/`;
  const pages = answer.tree
    .filter((entry) => entry.type === 'blob' && entry.path.startsWith(prefix))
    .filter((entry) => PAGE_EXTENSION.test(entry.path))
    .map((entry) => entry.path.slice(prefix.length).replace(PAGE_EXTENSION, ''));
  return pages.length === 0
    ? failure(`the docs repository has no page under ${folder}`)
    : ok(pages);
}

function readOrder(cwd: string, site: string): Outcome<NavOrder> {
  const file = `${site}/${ORDER_FILE}`;
  const text = readTextSync(path.join(cwd, file), file);
  return text.kind === 'ok' ? parseOrder(text.value) : failure(outcomeMessage(text));
}

function section(title: string, entries: readonly string[]): readonly string[] {
  return [`${title}: ${String(entries.length)}`, ...entries.map((entry) => `  ${entry}`)];
}

function render(pin: NavOrder['pin'], commit: string, drift: DocsDrift): string {
  const moved = drift.moved.map((page) => `${page.from} -> ${page.to}`);
  return [
    `docs drift: ${pin.repository} ${pin.commit} (Effect ${pin.effect}) -> ${commit}`,
    ...section('added', drift.added),
    ...section('removed', drift.removed),
    ...section('moved', moved),
  ].join('\n');
}

async function readDrift(
  order: NavOrder,
  pages: string,
  read: (path: string) => Promise<Outcome<unknown>>,
): Promise<Outcome<string>> {
  const repository = `/repos/${order.pin.repository}`;
  const head = await read(`${repository}/commits/${CURRENT_BRANCH}`);
  if (head.kind !== 'ok') return head;
  const commit = isRecord(head.value) ? head.value['sha'] : undefined;
  if (typeof commit !== 'string') return failure('the commit answer of GitHub holds no sha');
  const tree = await read(`${repository}/git/trees/${commit}?recursive=1`);
  if (tree.kind !== 'ok') return tree;
  const current = pagesOf(tree.value, pages);
  if (current.kind !== 'ok') return current;
  const pinned = [...order.root, ...order.sections.flatMap((entry) => entry.slugs)];
  return ok(render(order.pin, commit, driftOf(pinned, current.value)));
}

function parseOptions(args: readonly string[]): Options | undefined {
  const site = takeOption(args, SITE_OPTION);
  const pages = takeOption(site.rest, PAGES_OPTION);
  if (pages.rest.length > 0) return undefined;
  if (site.value === undefined || pages.value === undefined) return undefined;
  return { site: site.value, pages: pages.value };
}

function stop(message: string): number {
  console.error(message);
  return EXIT_INPUT;
}

export async function main(
  args: readonly string[],
  cwd: string,
  token: string | undefined,
  readGithub: ReadGithub,
): Promise<number> {
  const options = parseOptions(args);
  if (options === undefined) return stop(DRIFT_USAGE);
  if (token === undefined || token === '') return stop(TOKEN_MESSAGE);
  const order = readOrder(cwd, options.site);
  if (order.kind !== 'ok') return stop(order.error.message);
  const report = await readDrift(order.value, options.pages, async (file) => {
    const answer = await readGithub(GITHUB_ORIGIN, file, token);
    return answer.kind === 'ok' ? answer : failure(outcomeMessage(answer));
  });
  if (report.kind !== 'ok') return stop(report.error.message);
  console.log(report.value);
  return EXIT_REPORT;
}
