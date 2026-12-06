import { join, posix } from 'node:path';
import { readEntries } from './bench/bundle.ts';
import type { Ports } from './ports.ts';
import type { ImportStyle, ProjectInfo } from './types.ts';

/** Directories the source scan never enters. */
export const SKIPPED_DIRECTORIES: ReadonlySet<string> = new Set([
  'node_modules',
  'dist',
  'build',
  'out',
  'coverage',
  'be-migration',
]);

const SOURCE_FILE = Object.freeze(/\.(?:ts|tsx|mts|cts)$/);
const DECLARATION_FILE = Object.freeze(/\.d\.(?:ts|mts|cts)$/);
const MARKDOWN_FILE = Object.freeze(/\.md$/);

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Reads `package.json` of `cwd`; a missing or unreadable file gives `{}`. */
export async function readPackageJson(
  cwd: string,
  ports: Ports,
): Promise<Readonly<Record<string, unknown>>> {
  try {
    const parsed: unknown = JSON.parse(await ports.fs.readText(join(cwd, 'package.json')));
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/** Bundler entries of the project (`rslib` config or `package.json` main), empty when they cannot be read. */
export async function bundlerEntriesOf(cwd: string, ports: Ports): Promise<readonly string[]> {
  try {
    return Object.values(await readEntries({ path: cwd, gitSha: '' }, ports));
  } catch {
    return [];
  }
}

/** What the stages need to know about the project in `cwd`. */
export async function loadProject(
  cwd: string,
  importStyle: ImportStyle,
  ports: Ports,
  bundlerEntries: readonly string[] = [],
): Promise<ProjectInfo> {
  return {
    cwd,
    tsconfig: 'tsconfig.json',
    packageJson: await readPackageJson(cwd, ports),
    bundlerEntries,
    importStyle,
    extension: '.ts',
  };
}

function isSourceFile(name: string): boolean {
  return SOURCE_FILE.test(name) && !DECLARATION_FILE.test(name);
}

async function walk(
  dir: string,
  relative: string,
  ports: Ports,
  accepts: (name: string) => boolean,
  into: string[],
): Promise<void> {
  let names: readonly string[];
  try {
    names = await ports.fs.list(dir);
  } catch {
    return;
  }
  for (const name of [...names].sort()) {
    if (name.startsWith('.') || SKIPPED_DIRECTORIES.has(name)) continue;
    const path = relative === '' ? name : posix.join(relative, name);
    if (accepts(name)) {
      into.push(path);
    } else if (!name.includes('.')) {
      await walk(join(dir, name), path, ports, accepts, into);
    }
  }
}

/** TypeScript source files of the project (relative, `/` separators, sorted by directory walk). */
export async function listSourceFiles(cwd: string, ports: Ports): Promise<readonly string[]> {
  const found: string[] = [];
  await walk(cwd, '', ports, isSourceFile, found);
  return found;
}

/** Markdown files of the project (relative, `/` separators, sorted by directory walk). */
export async function listMarkdownFiles(cwd: string, ports: Ports): Promise<readonly string[]> {
  const found: string[] = [];
  await walk(cwd, '', ports, (name) => MARKDOWN_FILE.test(name), found);
  return found;
}

async function readOrEmpty(ports: Ports, path: string): Promise<string> {
  try {
    return await ports.fs.readText(path);
  } catch {
    return '';
  }
}

/** Effect packages (`effect`, `@effect/x`) that any of the files still imports, subpaths folded into their package. */
export async function effectStillImported(
  cwd: string,
  files: readonly string[],
  ports: Ports,
): Promise<readonly string[]> {
  const effectImport =
    /(?:from|import)\s*\(?\s*['"]((?:effect|@effect\/[^'"/]+)(?:\/[^'"]*)?)['"]/g;
  const found = new Set<string>();
  for (const file of files) {
    const text = await readOrEmpty(ports, join(cwd, file));
    for (const match of text.matchAll(effectImport)) {
      const specifier = match[1];
      if (specifier === undefined) continue;
      const parts = specifier.split('/');
      found.add(specifier.startsWith('@') ? parts.slice(0, 2).join('/') : (parts[0] ?? specifier));
    }
  }
  return [...found].sort();
}
