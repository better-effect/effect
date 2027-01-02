import { join, posix } from 'node:path';
import { causeOf, op, panic, settle } from '@better-effect/core';
import type { Op } from '@better-effect/core';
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
import { readEntries } from './bench/bundle.ts';
import { PROBE_SUFFIX } from './check/probe-suffix.ts';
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
const LINT_IGNORED_DIRECTORY = 'out-tsc';

export const readPackageJSON = (cwd: string, ports: Ports): Op<Readonly<Record<string, unknown>>> =>
  op('readPackageJSON')(async (ctx): Promise<Readonly<Record<string, unknown>>> => {
    const parsed = await ctx.use(
      settle(
        op('parseManifest')(async (): Promise<unknown> =>
          JSON.parse(await ports.fs.readText(join(cwd, 'package.json'))),
        ),
      ),
    );
    if (parsed.kind === 'aborted') return panic(parsed.reason);
    return parsed.kind === 'ok' && isRecord(parsed.value) ? parsed.value : {};
  });

export const bundlerEntriesOf = (cwd: string, ports: Ports): Op<readonly string[]> =>
  op('bundlerEntriesOf')(async (ctx): Promise<readonly string[]> => {
    const entries = await ctx.use(settle(readEntries({ path: cwd, gitSha: '' }, ports)));
    if (entries.kind === 'aborted') return panic(entries.reason);
    return entries.kind === 'ok' ? Object.values(entries.value) : [];
  });

export const loadProject = (
  cwd: string,
  importStyle: ImportStyle,
  ports: Ports,
  bundlerEntries: readonly string[] = [],
): Op<ProjectInfo> =>
  op('loadProject')(async (ctx): Promise<ProjectInfo> => {
    return {
      cwd,
      tsconfig: 'tsconfig.json',
      packageJSON: await ctx.use(readPackageJSON(cwd, ports)),
      bundlerEntries,
      importStyle,
      extension: '.ts',
    };
  });

function isSourceFile(name: string): boolean {
  return SOURCE_FILE.test(name) && !DECLARATION_FILE.test(name);
}

export function isLintFile(name: string): boolean {
  return LINT_FILE.test(name) && !DECLARATION_FILE.test(name) && !name.endsWith(PROBE_SUFFIX);
}

interface ChildEntry {
  readonly name: string;
  readonly path: string;
}

export function childEntriesOf(relative: string, names: readonly string[]): readonly ChildEntry[] {
  return [...names]
    .toSorted()
    .filter((name) => !name.startsWith('.') && !SKIPPED_DIRECTORIES.has(name))
    .map((name) => ({ name, path: relative === '' ? name : posix.join(relative, name) }));
}

const walk = (
  dir: string,
  relative: string,
  ports: Ports,
  accepts: (name: string) => boolean,
  into: string[],
) =>
  op('walk')(async (ctx): Promise<void> => {
    const listed = await ctx.use(settle(op('listFolder')(async () => ports.fs.list(dir))));
    if (listed.kind === 'aborted') return panic(listed.reason);
    if (listed.kind !== 'ok') return;
    for (const { name, path } of childEntriesOf(relative, listed.value)) {
      if (accepts(name)) {
        into.push(path);
      } else if (!name.includes('.')) {
        await ctx.use(walk(join(dir, name), path, ports, accepts, into));
      }
    }
  });

export const listSourceFiles = (cwd: string, ports: Ports): Op<readonly string[]> =>
  op('listSourceFiles')(async (ctx): Promise<readonly string[]> => {
    const found: string[] = [];
    await ctx.use(walk(cwd, '', ports, isSourceFile, found));
    return found;
  });

export const listLintableFiles = (cwd: string, ports: Ports): Op<readonly string[]> =>
  op('listLintableFiles')(async (ctx): Promise<readonly string[]> => {
    const found: string[] = [];
    await ctx.use(walk(cwd, '', ports, isLintFile, found));
    return found.filter((file) => !file.split('/').includes(LINT_IGNORED_DIRECTORY));
  });

export const listMarkdownFiles = (cwd: string, ports: Ports): Op<readonly string[]> =>
  op('listMarkdownFiles')(async (ctx): Promise<readonly string[]> => {
    const found: string[] = [];
    await ctx.use(walk(cwd, '', ports, (name) => name.endsWith('.md'), found));
    return found;
  });

interface TextRead {
  readonly text: string | undefined;
  readonly cause: unknown;
}

export const textReadOf = (ports: Ports, path: string): Op<TextRead> =>
  op('textReadOf')(async (ctx): Promise<TextRead> => {
    const read = await ctx.use(settle(op('readProjectText')(async () => ports.fs.readText(path))));
    if (read.kind === 'aborted') return panic(read.reason);
    return read.kind === 'ok'
      ? { text: read.value, cause: undefined }
      : { text: undefined, cause: causeOf(read) };
  });

export const readOrEmpty = (ports: Ports, path: string): Op<string> =>
  op('readOrEmpty')(async (ctx): Promise<string> => {
    const { text } = await ctx.use(textReadOf(ports, path));
    return text ?? '';
  });

function effectImports(): RegExp {
  return /(?:from|import)\s*\(?\s*['"]((?:effect|@effect\/[^'"/]+)(?:\/[^'"]*)?)['"]/g;
}

export const effectStillImported = (
  cwd: string,
  files: readonly string[],
  ports: Ports,
): Op<readonly string[]> =>
  op('effectStillImported')(async (ctx): Promise<readonly string[]> => {
    const found = new Set<string>();
    for (const file of files) {
      const text = await ctx.use(readOrEmpty(ports, join(cwd, file)));
      for (const match of text.matchAll(effectImports())) {
        const specifier = match[1];
        if (specifier === undefined) continue;
        const parts = specifier.split('/');
        found.add(
          specifier.startsWith('@') ? parts.slice(0, 2).join('/') : (parts[0] ?? specifier),
        );
      }
    }
    return [...found].toSorted();
  });

const EFFECT_SPECIFIER = Object.freeze(/^(?:effect(?:\/|$)|@effect\/[^/]+(?:\/|$))/u);
const REGISTRY_SPECIFIER = Object.freeze(/^(?:npm|jsr):((?:@[^/]+\/)?[^/@]+)(?:@[^/]*)?/u);

function isEffectSpecifier(specifier: string): boolean {
  return EFFECT_SPECIFIER.test(specifier.replace(REGISTRY_SPECIFIER, '$1'));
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

export const filesImportingEffect = (
  cwd: string,
  files: readonly string[],
  ports: Ports,
): Op<readonly string[]> =>
  op('filesImportingEffect')(async (ctx): Promise<readonly string[]> => {
    const found: string[] = [];
    for (const file of files) {
      const text = await ctx.use(readOrEmpty(ports, join(cwd, file)));
      if (text.includes('effect') && hasEffectReference(text, file)) found.push(file);
    }
    return found;
  });
