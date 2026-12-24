import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { DOCS_FOLDER, PAGE_SUFFIX } from './doc-pages-model.ts';
import { namesOnPage, pageUrlPath } from './doc-pages-render.ts';

const PACKAGES_FOLDER = 'packages';

export function pagePathsOf(root: string): readonly string[] {
  const paths = globSync(`${PACKAGES_FOLDER}/*/${DOCS_FOLDER}/*${PAGE_SUFFIX}`, { cwd: root })
    .flatMap((file) => {
      const packageName = path.basename(path.dirname(path.dirname(file)));
      const text = readFileSync(path.join(root, file), 'utf8');
      return namesOnPage(text).map((name) => pageUrlPath(packageName, name));
    });
  return [...new Set(paths)].toSorted();
}
