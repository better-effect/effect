/** The comparison of the committed API map with the generated pages. */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

/** The command that brings the committed pages up to date. */
export const REGENERATE_COMMAND = 'pnpm nx run tools:api-map';
/** Only files with this ending are pages; the other files of the folder are not compared. */
export const PAGE_SUFFIX = '.md';

/** The names in the folder that count as pages, whatever their type. */
const committedPages = (dir: string): readonly string[] =>
  existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith(PAGE_SUFFIX)) : [];

function reasonOf(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  return 'code' in error && typeof error.code === 'string' ? error.code : error.message;
}

/** The bytes of a committed page: decoding them would hide a byte that is not valid UTF-8. */
function readPage(file: string, label: string): Buffer {
  try {
    return readFileSync(file);
  } catch (error) {
    throw new Error(`api-map: ${label} cannot be read: ${reasonOf(error)}`, { cause: error });
  }
}

/** One message for each page of `folder` that differs from the generated `pages`, by name. */
export function staleMessages(
  root: string,
  folder: string,
  pages: ReadonlyMap<string, string>,
): readonly string[] {
  const dir = path.join(root, folder);
  const committed = new Set(committedPages(dir));
  const names = [...new Set([...pages.keys(), ...committed])].sort();
  return names.flatMap((name) => {
    const label = `${folder}/${name}`;
    const expected = pages.get(name);
    if (expected === undefined) {
      return [`api-map: ${label} is not generated any more; delete it`];
    }
    if (!committed.has(name)) return [`api-map: ${label} is missing; run ${REGENERATE_COMMAND}`];
    if (readPage(path.join(dir, name), label).equals(Buffer.from(expected, 'utf8'))) return [];
    return [`api-map: ${label} is stale; run ${REGENERATE_COMMAND}`];
  });
}
