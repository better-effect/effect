import { isRecord } from '@better-effect/kernel/guards';

export interface PackageDocs {
  readonly folder: string;
  readonly manifest: string;
  readonly pages: readonly string[];
}

const DOCS_ENTRY = /^(?:\.\/)?docs(?:\/.*)?$/u;

function publishedFiles(manifest: string): readonly unknown[] | undefined {
  const parsed: unknown = JSON.parse(manifest);
  if (!isRecord(parsed) || parsed['private'] === true) return undefined;
  const files = parsed['files'];
  return Array.isArray(files) ? files : undefined;
}

export function docsProblem({ folder, manifest, pages }: PackageDocs): string | undefined {
  const files = publishedFiles(manifest);
  if (files === undefined || pages.length === 0) return undefined;
  const ships = files.some((entry) => typeof entry === 'string' && DOCS_ENTRY.test(entry));
  return ships
    ? undefined
    : `${folder}/package.json: "files" has no "docs" entry, so the npm package has none of the pages in ${folder}/docs (DL-217). Add "docs" to "files"`;
}

export function newDocsProblems(
  now: readonly PackageDocs[],
  before: (folder: string) => PackageDocs | undefined,
): readonly string[] {
  return now.flatMap((entry) => {
    const old = before(entry.folder);
    const problem = docsProblem(entry);
    const known = old !== undefined && docsProblem(old) !== undefined;
    return problem === undefined || known ? [] : [problem];
  });
}
