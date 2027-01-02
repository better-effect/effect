import path from 'node:path';
import { argv } from 'node:process';
import { err, ok } from '@better-effect/core';
import {
  listFolder,
  makeFolder,
  readEntry,
  readText,
  readTitle,
  realPathOf,
  removeFile,
  statEntry,
  writeText,
} from './airlocks/doc-pages-io.ts';
import { readPackages, resolveMainEntry } from './package-exports.ts';
import { DOCS_FOLDER, EXAMPLES_HEADING, PAGE_SUFFIX, settle } from './doc-pages-model.ts';
import type { Moves, Page, PageProblem, PageSpec, Read } from './doc-pages-model.ts';
import {
  buildPages,
  examplesOf,
  generatedPartOf,
  isInsideFolder,
  isPlaceholderExamples,
  isSupportedPageName,
  namesOnPage,
  renderPage,
} from './doc-pages-render.ts';

export const USAGE = 'usage: doc-pages.ts [--check] --package <folder> [--package <folder>]...';
export const CHECK_OPTION = '--check';
export const PACKAGE_OPTION = '--package';
export const PACKAGES_FOLDER = 'packages';
const KERNEL_FOLDER = 'kernel';
export const OK_EXIT = 0;
export const PROBLEM_EXIT = 1;
export const USAGE_EXIT = 2;

export interface PageWrite {
  readonly file: string;
  readonly text: string;
}

export interface PackagePlan {
  readonly packageDir: string;
  readonly writes: readonly PageWrite[];
  readonly deletes: readonly string[];
  readonly problems: readonly PageProblem[];
}

interface Options {
  readonly check: boolean;
  readonly folders: readonly string[];
}

const failure = (message: string): PageProblem => ({ message, failing: true });
const notice = (message: string): PageProblem => ({ message, failing: false });

function refusal(folder: string, shown: string): Read<never> {
  return err([
    failure(
      `${folder}: ${shown} is not a plain file or folder inside ${PACKAGES_FOLDER}/${folder}/${DOCS_FOLDER}`,
    ),
  ]);
}

function realPackageOf(root: string, folder: string, dir: string): Read<string> {
  const realRoot = settle(realPathOf(folder, root));
  const real = settle(realPathOf(folder, dir));
  if (realRoot.kind !== 'ok') return realRoot;
  if (real.kind !== 'ok') return real;
  return real.value === path.join(realRoot.value, PACKAGES_FOLDER, folder)
    ? real
    : refusal(folder, `${PACKAGES_FOLDER}/${folder}`);
}

function hasDocsFolder(folder: string, realPackage: string, docs: string): Read<boolean> {
  const stat = settle(statEntry(folder, docs));
  if (stat.kind !== 'ok') return stat;
  if (stat.value === undefined) return ok(false);
  const shown = `${PACKAGES_FOLDER}/${folder}/${DOCS_FOLDER}`;
  if (stat.value.kind !== 'folder') return refusal(folder, shown);
  const real = settle(realPathOf(folder, docs));
  if (real.kind !== 'ok') return real;
  return real.value === path.join(realPackage, DOCS_FOLDER) ? ok(true) : refusal(folder, shown);
}

function plainPages(folder: string, docs: string): Read<readonly string[]> {
  const listed = settle(listFolder(folder, docs));
  if (listed.kind !== 'ok') return listed;
  const names = listed.value.filter((name) => name.endsWith(PAGE_SUFFIX));
  for (const name of names) {
    const stat = settle(statEntry(folder, path.join(docs, name)));
    if (stat.kind !== 'ok') return stat;
    if (stat.value?.kind !== 'file' || stat.value.links !== 1) {
      return refusal(folder, `${PACKAGES_FOLDER}/${folder}/${DOCS_FOLDER}/${name}`);
    }
  }
  return ok(names);
}

function textsOf(
  folder: string,
  docs: string,
  names: readonly string[],
): Read<ReadonlyMap<string, string>> {
  const texts = new Map<string, string>();
  for (const name of names) {
    const text = settle(readText(folder, path.join(docs, name)));
    if (text.kind !== 'ok') return text;
    texts.set(name, text.value);
  }
  return ok(texts);
}

function existingPages(
  root: string,
  folder: string,
  dir: string,
): Read<ReadonlyMap<string, string>> {
  const docs = path.join(dir, DOCS_FOLDER);
  const real = realPackageOf(root, folder, dir);
  if (real.kind !== 'ok') return real;
  const exists = hasDocsFolder(folder, real.value, docs);
  if (exists.kind !== 'ok') return exists;
  if (!exists.value) return ok(new Map());
  const names = plainPages(folder, docs);
  return names.kind === 'ok' ? textsOf(folder, docs, names.value) : names;
}

function namesElsewhere(root: string, folder: string): Read<ReadonlySet<string>> {
  const names = new Set<string>();
  for (const other of folderNames(root).filter((name) => name !== folder)) {
    const texts = existingPages(root, other, path.join(root, PACKAGES_FOLDER, other));
    if (texts.kind !== 'ok') return texts;
    for (const [file, text] of texts.value) {
      const found = namesOnPage(text).filter((name) => isSupportedPageName(name));
      if (found.length === 0) {
        return err([
          failure(
            `${other}: ${DOCS_FOLDER}/${file} names no export; restore its title line and its ${EXAMPLES_HEADING} heading`,
          ),
        ]);
      }
      for (const name of found) names.add(name);
    }
  }
  return ok(names);
}

function specsToDocument(
  folder: string,
  dir: string,
  specs: readonly PageSpec[],
): Read<readonly PageSpec[]> {
  if (folder !== KERNEL_FOLDER) return ok(specs);
  const covered = namesElsewhere(path.dirname(path.dirname(dir)), folder);
  if (covered.kind !== 'ok') return covered;
  return ok(specs.filter((spec) => !covered.value.has(spec.name)));
}

export function pagesOfEntry(folder: string, dir: string): Read<readonly Page[]> {
  const entry = resolveMainEntry(dir, '.');
  if (entry.file === undefined) return err([failure(`${folder}: ${entry.absent ?? ''}`)]);
  const read = settle(readEntry(dir, entry.file));
  if (read.kind !== 'ok') return read;
  const specs = specsToDocument(folder, dir, read.value.specs);
  if (specs.kind !== 'ok') return specs;
  const set = buildPages(specs.value);
  const problems = [...read.value.problems, ...set.problems].map((message) =>
    failure(`${folder}: ${message}`),
  );
  return problems.length > 0 ? err(problems) : ok(set.pages);
}

function titleProblem(folder: string, page: Page, text: string): readonly PageProblem[] {
  const found = settle(readTitle(folder, page.fileName, text));
  if (found.kind !== 'ok') return found.error;
  return found.value.toLowerCase() === page.title.toLowerCase()
    ? []
    : [
        failure(
          `${folder}: ${DOCS_FOLDER}/${page.fileName} is titled ${found.value}, not ${page.title}; rename one of the pages`,
        ),
      ];
}

function placementProblems(
  folder: string,
  docs: string,
  pages: readonly Page[],
  texts: ReadonlyMap<string, string>,
): readonly PageProblem[] {
  return pages.flatMap((page) => {
    if (!isInsideFolder(docs, path.join(docs, page.fileName))) {
      return [failure(`${folder}: ${page.fileName} is not a file directly inside ${DOCS_FOLDER}`)];
    }
    const text = texts.get(page.fileName);
    return text === undefined ? [] : titleProblem(folder, page, text);
  });
}

function hasSamples(text: string | undefined): boolean {
  const examples = text === undefined ? undefined : examplesOf(text);
  return examples === undefined || !isPlaceholderExamples(examples);
}

function namesPage(text: string | undefined, page: Page): boolean {
  const names = text === undefined ? [] : namesOnPage(text);
  return names.some((name) => page.specs.some((spec) => spec.name === name));
}

function movesOf(
  folder: string,
  pages: readonly Page[],
  texts: ReadonlyMap<string, string>,
  orphans: readonly string[],
): Moves {
  const carried = new Map<string, string>();
  const taken = new Set<string>();
  const problems: PageProblem[] = [];
  for (const page of pages.filter((candidate) => !texts.has(candidate.fileName))) {
    const former = orphans.filter(
      (file) => !taken.has(file) && hasSamples(texts.get(file)) && namesPage(texts.get(file), page),
    );
    const [only] = former;
    if (former.length > 1) {
      const files = former.map((file) => `${DOCS_FOLDER}/${file}`).join(' and ');
      problems.push(failure(`${folder}: ${files} both hold samples for ${page.title}; keep one`));
    } else if (only !== undefined) {
      carried.set(page.fileName, examplesOf(texts.get(only) ?? '') ?? '');
      taken.add(only);
    }
  }
  return { carried, taken, problems };
}

function writesOf(
  folder: string,
  docs: string,
  pages: readonly Page[],
  texts: ReadonlyMap<string, string>,
  carried: ReadonlyMap<string, string>,
): { readonly writes: readonly PageWrite[]; readonly problems: readonly PageProblem[] } {
  const writes: PageWrite[] = [];
  const problems: PageProblem[] = [];
  for (const page of pages) {
    const rendered = renderPage(page);
    const current = texts.get(page.fileName);
    const examples =
      current === undefined
        ? (carried.get(page.fileName) ?? examplesOf(rendered))
        : examplesOf(current);
    const head = generatedPartOf(rendered);
    const text = head === undefined || examples === undefined ? undefined : head + examples;
    if (text === undefined) {
      problems.push(
        failure(`${folder}: ${DOCS_FOLDER}/${page.fileName} has no ${EXAMPLES_HEADING} heading`),
      );
    } else if (text !== current) {
      writes.push({ file: path.join(docs, page.fileName), text });
    }
  }
  return { writes, problems };
}

function stopped(folder: string, problems: readonly PageProblem[]): PackagePlan {
  return { packageDir: folder, writes: [], deletes: [], problems };
}

function planFrom(
  folder: string,
  docs: string,
  pages: readonly Page[],
  texts: ReadonlyMap<string, string>,
): PackagePlan {
  const destinations = new Set(pages.map((page) => page.fileName));
  const orphans = [...texts.keys()].filter((name) => !destinations.has(name)).toSorted();
  const moves = movesOf(folder, pages, texts, orphans);
  const written = writesOf(folder, docs, pages, texts, moves.carried);
  const kept = orphans.filter((file) => !moves.taken.has(file) && hasSamples(texts.get(file)));
  const problems = [
    ...placementProblems(folder, docs, pages, texts),
    ...moves.problems,
    ...written.problems,
    ...kept.map((file) =>
      notice(
        `${folder}: ${DOCS_FOLDER}/${file} is orphaned and holds samples; move them to a page, then delete the file`,
      ),
    ),
  ];
  if (problems.some((problem) => problem.failing)) return stopped(folder, problems);
  const deletes = orphans.filter((file) => !kept.includes(file));
  return {
    packageDir: folder,
    writes: written.writes,
    deletes: deletes.map((file) => path.join(docs, file)),
    problems,
  };
}

function planPackage(root: string, folder: string): PackagePlan {
  const dir = path.join(root, PACKAGES_FOLDER, folder);
  const texts = existingPages(root, folder, dir);
  if (texts.kind !== 'ok') return stopped(folder, texts.error);
  const pages = pagesOfEntry(folder, dir);
  if (pages.kind !== 'ok') return stopped(folder, pages.error);
  return planFrom(folder, path.join(dir, DOCS_FOLDER), pages.value, texts.value);
}

export function planPages(root: string, packageDirs: readonly string[]): readonly PackagePlan[] {
  return packageDirs.map((folder) => planPackage(root, folder));
}

function applyPlans(plans: readonly PackagePlan[]): readonly PageProblem[] {
  const applied = [
    ...plans
      .flatMap((plan) => plan.writes)
      .flatMap((write) => [
        makeFolder(path.dirname(write.file)),
        writeText(write.file, write.text),
      ]),
    ...plans.flatMap((plan) => plan.deletes).map((file) => removeFile(file)),
  ];
  return applied.flatMap((result) => (result.kind === 'failure' ? [result.error] : []));
}

export function generatePages(
  root: string,
  packageDirs: readonly string[],
): readonly PageProblem[] {
  const plans = planPages(root, packageDirs);
  const problems = plans.flatMap((plan) => plan.problems);
  if (problems.some((problem) => problem.failing)) return problems;
  return [...problems, ...applyPlans(plans)];
}

function folderNames(root: string): readonly string[] {
  return [...readPackages(root).values()].map((dir) => path.basename(dir)).toSorted();
}

function documentedFolders(root: string): readonly string[] {
  return folderNames(root).filter((folder) => {
    const stat = settle(statEntry(folder, path.join(root, PACKAGES_FOLDER, folder, DOCS_FOLDER)));
    return stat.kind !== 'ok' || stat.value !== undefined;
  });
}

function checkLines(plan: PackagePlan): readonly PageProblem[] {
  const hint = `run pnpm nx run tools:doc-pages -- --package ${plan.packageDir}`;
  const line = (file: string, state: string): PageProblem =>
    notice(`${plan.packageDir}: ${DOCS_FOLDER}/${path.basename(file)} is ${state}; ${hint}`);
  const written = plan.writes.map((write) => {
    const stat = settle(statEntry(plan.packageDir, write.file));
    return line(write.file, stat.kind === 'ok' && stat.value !== undefined ? 'stale' : 'missing');
  });
  return [...plan.problems, ...written, ...plan.deletes.map((file) => line(file, 'orphaned'))];
}

export function checkPages(root: string, packageDirs: readonly string[]): readonly PageProblem[] {
  const folders = packageDirs.length === 0 ? documentedFolders(root) : packageDirs;
  return planPages(root, folders).flatMap((plan) => checkLines(plan));
}

function parseArguments(args: readonly string[]): Options | undefined {
  const folders: string[] = [];
  let check = false;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    const value = args[index + 1];
    if (arg === CHECK_OPTION) check = true;
    else if (arg === PACKAGE_OPTION && value !== undefined && !value.startsWith('--')) {
      folders.push(value);
      index += 1;
    } else return undefined;
  }
  return check || folders.length > 0 ? { check, folders } : undefined;
}

export function main(args: readonly string[], cwd: string): number {
  const options = parseArguments(args);
  const listed = folderNames(cwd);
  if (options === undefined || options.folders.some((folder) => !listed.includes(folder))) {
    console.error(USAGE);
    return USAGE_EXIT;
  }
  const problems = options.check
    ? checkPages(cwd, options.folders)
    : generatePages(cwd, options.folders);
  for (const problem of problems) console.error(problem.message);
  console.log(`doc-pages: ${String(problems.length)} problems`);
  return problems.length === 0 ? OK_EXIT : PROBLEM_EXIT;
}

if (argv[1] === import.meta.filename) {
  process.exitCode = main(argv.slice(2), process.cwd());
}
