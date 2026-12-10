import { join, posix } from 'node:path';
import {
  ScriptTarget,
  SyntaxKind,
  createSourceFile,
  forEachChild,
  isCallExpression,
  isExportDeclaration,
  isExternalModuleReference,
  isIdentifier,
  isImportDeclaration,
  isImportEqualsDeclaration,
  isStringLiteralLike,
} from 'typescript';
import type { Node } from 'typescript';
import { attempt } from './airlocks/attempt.ts';
import { manifestEntries, readEntries } from './bench/bundle.ts';
import type { Ports } from './ports.ts';
import type { ImportStyle, ProjectInfo } from './types.ts';
import { isRecord } from '@better-effect/kernel/guards';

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

export async function readPackageJson(
  cwd: string,
  ports: Ports,
): Promise<Readonly<Record<string, unknown>>> {
  const parsed = await attempt(async (): Promise<unknown> =>
    JSON.parse(await ports.fs.readText(join(cwd, 'package.json'))),
  );
  return parsed.kind === 'ok' && isRecord(parsed.value) ? parsed.value : {};
}

async function entryPaths(
  read: typeof readEntries,
  cwd: string,
  ports: Ports,
): Promise<readonly string[]> {
  const entries = await attempt(async () => read({ path: cwd, gitSha: '' }, ports));
  return entries.kind === 'ok' ? Object.values(entries.value) : [];
}

export async function bundlerEntriesOf(cwd: string, ports: Ports): Promise<readonly string[]> {
  return entryPaths(readEntries, cwd, ports);
}

export async function manifestBundlerEntriesOf(
  cwd: string,
  ports: Ports,
): Promise<readonly string[]> {
  return entryPaths(manifestEntries, cwd, ports);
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
  if (listed.kind !== 'ok') return;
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
  return read.kind === 'ok' ? read.value : '';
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

const EFFECT_SPECIFIER = Object.freeze(/^(?:effect(?:\/|$)|@effect\/[^/]+(?:\/|$))/u);

function isEffectSpecifier(specifier: string): boolean {
  return EFFECT_SPECIFIER.test(specifier);
}

function textOfModuleSpecifier(node: Node | undefined): string | undefined {
  return node !== undefined && isStringLiteralLike(node) ? node.text : undefined;
}

function moduleSpecifierOf(node: Node): string | undefined {
  if (isImportDeclaration(node) || isExportDeclaration(node)) {
    return textOfModuleSpecifier(node.moduleSpecifier);
  }
  if (isImportEqualsDeclaration(node)) {
    return isExternalModuleReference(node.moduleReference)
      ? textOfModuleSpecifier(node.moduleReference.expression)
      : undefined;
  }
  if (isCallExpression(node)) {
    const isDynamicImport = node.expression.kind === SyntaxKind.ImportKeyword;
    const isRequire = isIdentifier(node.expression) && node.expression.text === 'require';
    return isDynamicImport || isRequire ? textOfModuleSpecifier(node.arguments[0]) : undefined;
  }
  return undefined;
}

function hasEffectReference(text: string, fileName: string): boolean {
  const source = createSourceFile(fileName, text, ScriptTarget.Latest, true);
  let found = false;
  const visit = (node: Node): void => {
    const specifier = moduleSpecifierOf(node);
    if (specifier !== undefined && isEffectSpecifier(specifier)) {
      found = true;
      return;
    }
    forEachChild(node, visit);
  };
  visit(source);
  return found;
}

export async function filesImportingEffect(
  cwd: string,
  files: readonly string[],
  ports: Ports,
): Promise<readonly string[]> {
  const found: string[] = [];
  for (const file of files) {
    const text = await readOrEmpty(ports, join(cwd, file));
    if (text.includes('effect') && hasEffectReference(text, file)) found.push(file);
  }
  return found;
}
