import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { panic } from '@better-effect/kernel';
import { DOCS_FOLDER, DOCS_SITE_URL, PAGE_SUFFIX, PLACEHOLDER_NOTE } from './doc-pages-model.ts';
import type { DocPage } from './doc-pages-model.ts';
import {
  PageTitleError,
  examplesOf,
  isPlaceholderExamples,
  namesOnPage,
  pageUrlPath,
} from './doc-pages-render.ts';

const PACKAGES_FOLDER = 'packages';

interface PageText {
  readonly file: string;
  readonly folder: string;
  readonly text: string;
}

function pageTextsOf(root: string): readonly PageText[] {
  return globSync(`${PACKAGES_FOLDER}/*/${DOCS_FOLDER}/*${PAGE_SUFFIX}`, { cwd: root }).map(
    (file) => ({
      file,
      folder: path.basename(path.dirname(path.dirname(file))),
      text: readFileSync(path.join(root, file), 'utf8'),
    }),
  );
}

export function pagePathsOf(root: string): readonly string[] {
  const paths = pageTextsOf(root).flatMap(({ folder, text }) =>
    namesOnPage(text).map((name) => pageUrlPath(folder, name)),
  );
  return [...new Set(paths)].toSorted();
}

function docPageOf({ file, folder, text }: PageText): DocPage {
  const [title] = namesOnPage(text);
  const [firstLine = ''] = text.split('\n');
  if (title === undefined || firstLine.trimEnd() !== `# ${title}`) {
    return panic(
      new PageTitleError({
        message: `${file}: the page has no title line or no Examples heading. Restore the missing # <export> or ## Examples line and keep the samples. Run node tools/scripts/doc-pages.ts --package ${folder} and retry the llms command.`,
      }),
    );
  }
  return { folder, title, placeholder: isPlaceholderExamples(examplesOf(text) ?? '') };
}

function compareByPagePath(left: DocPage, right: DocPage): number {
  const leftPath = pageUrlPath(left.folder, left.title);
  const rightPath = pageUrlPath(right.folder, right.title);
  if (leftPath === rightPath) return 0;
  return leftPath < rightPath ? -1 : 1;
}

export function docPagesOf(root: string): readonly DocPage[] {
  return pageTextsOf(root)
    .map((page) => docPageOf(page))
    .toSorted(compareByPagePath);
}

function pageLine({ folder, title, placeholder }: DocPage): string {
  const link = `- [${folder} ${title}](${DOCS_SITE_URL}${pageUrlPath(folder, title)}${PAGE_SUFFIX})`;
  return placeholder ? `${link}: ${PLACEHOLDER_NOTE}` : link;
}

export function renderPageList(pages: readonly DocPage[]): string {
  return `## Doc pages\n\n${pages.map((page) => pageLine(page)).join('\n')}`;
}
