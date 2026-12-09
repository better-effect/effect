import { join, posix } from 'node:path';
import { attempt } from './airlocks/attempt.ts';
import { readEntries } from './bench/bundle.ts';
import type { Ports } from './ports.ts';
import type { ImportStyle, ProjectInfo } from './types.ts';

export const SKIPPED_DIRECTORIES: ReadonlySet<string> = new Set([
  'node_modules',
  'dist',
  'build',
  'out',
  'coverage',
  'be-migration',
]);

const SOURCE_FILE = Object.freeze(/\.(?:ts|tsx|mts|cts)$/);
const LINT_FILE = Object.freeze(/\.(?:[cm]?[jt]s|[jt]sx)$/);
const DECLARATION_FILE = Object.freeze(/\.d\.(?:ts|mts|cts)$/);
const MARKDOWN_FILE = Object.freeze(/\.md$/);

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function readPackageJson(
  cwd: string,
  ports: Ports,
): Promise<Readonly<Record<string, unknown>>> {
  const parsed = await attempt(async (): Promise<unknown> =>
    JSON.parse(await ports.fs.readText(join(cwd, 'package.json'))),
  );
  return parsed.ok && isRecord(parsed.value) ? parsed.value : {};
}

export async function bundlerEntriesOf(cwd: string, ports: Ports): Promise<readonly string[]> {
  const entries = await attempt(async () => readEntries({ path: cwd, gitSha: '' }, ports));
  return entries.ok ? Object.values(entries.value) : [];
}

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

function isLintFile(name: string): boolean {
  return LINT_FILE.test(name) && !DECLARATION_FILE.test(name);
}

async function walk(
  dir: string,
  relative: string,
  ports: Ports,
  accepts: (name: string) => boolean,
  into: string[],
): Promise<void> {
  const listed = await attempt(async () => ports.fs.list(dir));
  if (!listed.ok) return;
  for (const name of [...listed.value].toSorted()) {
    if (name.startsWith('.') || SKIPPED_DIRECTORIES.has(name)) continue;
    const path = relative === '' ? name : posix.join(relative, name);
    if (accepts(name)) {
      into.push(path);
    } else if (!name.includes('.')) {
      await walk(join(dir, name), path, ports, accepts, into);
    }
  }
}

export async function listSourceFiles(cwd: string, ports: Ports): Promise<readonly string[]> {
  const found: string[] = [];
  await walk(cwd, '', ports, isSourceFile, found);
  return found;
}

export async function listLintableFiles(cwd: string, ports: Ports): Promise<readonly string[]> {
  const found: string[] = [];
  await walk(cwd, '', ports, isLintFile, found);
  return found;
}

export async function listMarkdownFiles(cwd: string, ports: Ports): Promise<readonly string[]> {
  const found: string[] = [];
  await walk(cwd, '', ports, (name) => MARKDOWN_FILE.test(name), found);
  return found;
}

async function readOrEmpty(ports: Ports, path: string): Promise<string> {
  const read = await attempt(async () => ports.fs.readText(path));
  return read.ok ? read.value : '';
}

function effectImports(): RegExp {
  return /(?:from|import)\s*\(?\s*['"]((?:effect|@effect\/[^'"/]+)(?:\/[^'"]*)?)['"]/g;
}

export async function effectStillImported(
  cwd: string,
  files: readonly string[],
  ports: Ports,
): Promise<readonly string[]> {
  const found = new Set<string>();
  for (const file of files) {
    const text = await readOrEmpty(ports, join(cwd, file));
    for (const match of text.matchAll(effectImports())) {
      const specifier = match[1];
      if (specifier === undefined) continue;
      const parts = specifier.split('/');
      found.add(specifier.startsWith('@') ? parts.slice(0, 2).join('/') : (parts[0] ?? specifier));
    }
  }
  return [...found].toSorted();
}

const EFFECT_USE = Object.freeze(
  /(?:from|import|require)\s*\(?\s*['"](?:effect|@effect\/[^'"/]+)(?:\/[^'"]*)?['"]/,
);

export async function filesImportingEffect(
  cwd: string,
  files: readonly string[],
  ports: Ports,
): Promise<readonly string[]> {
  const found: string[] = [];
  for (const file of files) {
    if (EFFECT_USE.test(await readOrEmpty(ports, join(cwd, file)))) found.push(file);
  }
  return found;
}
