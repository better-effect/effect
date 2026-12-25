import { join, posix } from 'node:path';
import { op } from '@better-effect/core';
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
import { attempt } from './airlocks/attempt.ts';
import { readEntries } from './bench/bundle.ts';
import type { Ports } from './ports.ts';
import type { ImportStyle, ProjectInfo } from './types.ts';
import { isRecord } from '@better-effect/kernel/guards';
import { ROOT_AIRLOCKS, readAirlockPlacement } from './init/placement.ts';
import { SKIPPED_DIRECTORIES } from './skipped-directories.ts';

const SOURCE_FILE = Object.freeze(/\.(?:ts|tsx|mts|cts)$/);
const LINT_FILE = Object.freeze(/\.(?:[cm]?[jt]s|[jt]sx)$/);
const DECLARATION_FILE = Object.freeze(/\.d\.(?:ts|mts|cts)$/);

export const readManifest = (cwd: string, ports: Ports): Op<Readonly<Record<string, unknown>>> =>
  op('readManifest')(async (): Promise<Readonly<Record<string, unknown>>> => {
    const parsed = await attempt(async (): Promise<unknown> =>
      JSON.parse(await ports.fs.readText(join(cwd, 'package.json'))),
    );
    return parsed.kind === 'ok' && isRecord(parsed.value) ? parsed.value : {};
  });

export const bundlerEntriesOf = (cwd: string, ports: Ports): Op<readonly string[]> =>
  op('bundlerEntriesOf')(async (ctx): Promise<readonly string[]> => {
    const entries = await attempt(async () =>
      ctx.use(readEntries({ path: cwd, gitSha: '' }, ports)),
    );
    return entries.kind === 'ok' ? Object.values(entries.value) : [];
  });

export const loadProject = (
  cwd: string,
  importStyle: ImportStyle,
  ports: Ports,
  bundlerEntries: readonly string[] = [],
): Op<ProjectInfo> =>
  op('loadProject')(async (ctx): Promise<ProjectInfo> => {
    const packageJson = await ctx.use(readManifest(cwd, ports));
    const placement = await attempt(async () =>
      ctx.use(readAirlockPlacement(cwd, packageJson, ports)),
    );
    return {
      cwd,
      tsconfig: 'tsconfig.json',
      packageJson,
      bundlerEntries,
      importStyle,
      extension: '.ts',
      airlocks: placement.kind === 'ok' ? placement.value : ROOT_AIRLOCKS,
    };
  });

function isSourceFile(name: string): boolean {
  return SOURCE_FILE.test(name) && !DECLARATION_FILE.test(name);
}

function isLintFile(name: string): boolean {
  return LINT_FILE.test(name) && !DECLARATION_FILE.test(name);
}

const walk = (
  dir: string,
  relative: string,
  ports: Ports,
  accepts: (name: string) => boolean,
  into: string[],
) =>
  op('walk')(async (ctx): Promise<void> => {
    const listed = await attempt(async () => ports.fs.list(dir));
    if (listed.kind !== 'ok') return;
    for (const name of [...listed.value].toSorted()) {
      if (name.startsWith('.') || SKIPPED_DIRECTORIES.has(name)) continue;
      const path = relative === '' ? name : posix.join(relative, name);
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
    return found;
  });

export const listMarkdownFiles = (cwd: string, ports: Ports): Op<readonly string[]> =>
  op('listMarkdownFiles')(async (ctx): Promise<readonly string[]> => {
    const found: string[] = [];
    await ctx.use(walk(cwd, '', ports, (name) => name.endsWith('.md'), found));
    return found;
  });

const readOrEmpty = (ports: Ports, path: string) =>
  op('readOrEmpty')(async (): Promise<string> => {
    const read = await attempt(async () => ports.fs.readText(path));
    return read.kind === 'ok' ? read.value : '';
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
