import { readFile, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import {
  ScriptTarget,
  createSourceFile,
  forEachChild,
  isBindingElement,
  isExportDeclaration,
  isFunctionDeclaration,
  isIdentifier,
  isMethodDeclaration,
  isMethodSignature,
  isNamedExports,
  isParameter,
  isPropertyAssignment,
  isPropertyDeclaration,
  isPropertySignature,
  isShorthandPropertyAssignment,
  isStringLiteral,
  isVariableDeclaration,
} from 'typescript';
import type {
  FunctionDeclaration,
  MethodDeclaration,
  MethodSignature,
  Node,
  PropertyAssignment,
  PropertyDeclaration,
  PropertyName,
  PropertySignature,
  SourceFile,
  BindingName,
} from 'typescript';

const SOURCE_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');

const UNIT_SUFFIX = /(?:Ms|_MS)$/u;

type NamedMember =
  | FunctionDeclaration
  | MethodDeclaration
  | MethodSignature
  | PropertyAssignment
  | PropertyDeclaration
  | PropertySignature;

async function sourceFiles(directory: string): Promise<readonly string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) return sourceFiles(path);
      return entry.name.endsWith('.ts') ? [path] : [];
    }),
  );
  return nested.flat();
}

async function parse(path: string): Promise<SourceFile> {
  return createSourceFile(path, await readFile(path, 'utf8'), ScriptTarget.Latest, true);
}

function exportedNames(file: SourceFile): readonly string[] {
  return file.statements.flatMap((statement) =>
    isExportDeclaration(statement) &&
    statement.exportClause !== undefined &&
    isNamedExports(statement.exportClause)
      ? statement.exportClause.elements.map((element) => element.name.text)
      : [],
  );
}

function bindingNames(name: BindingName): readonly string[] {
  if (isIdentifier(name)) return [name.text];
  return name.elements.flatMap((element) =>
    isBindingElement(element) ? bindingNames(element.name) : [],
  );
}

function isNamedMember(node: Node): node is NamedMember {
  return (
    isFunctionDeclaration(node) ||
    isMethodDeclaration(node) ||
    isMethodSignature(node) ||
    isPropertyAssignment(node) ||
    isPropertyDeclaration(node) ||
    isPropertySignature(node)
  );
}

function literalName(name: PropertyName | undefined): readonly string[] {
  return name !== undefined && (isIdentifier(name) || isStringLiteral(name)) ? [name.text] : [];
}

function ownNames(node: Node): readonly string[] {
  if (isVariableDeclaration(node) || isParameter(node) || isBindingElement(node)) {
    return bindingNames(node.name);
  }
  if (isShorthandPropertyAssignment(node)) return [node.name.text];
  return isNamedMember(node) ? literalName(node.name) : [];
}

function declaredNames(node: Node): readonly string[] {
  const nested: string[] = [];
  forEachChild(node, (child) => {
    nested.push(...declaredNames(child));
  });
  return [...ownNames(node), ...nested];
}

describe('the cli keeps no time port of its own', () => {
  it('[CP-1] [regression] the public entry exports no Clock and no nodeClock', async () => {
    const names = exportedNames(await parse(join(SOURCE_ROOT, 'index.ts')));

    expect(names).toContain('nodeExec');
    expect(names).not.toContain('Clock');
    expect(names).not.toContain('nodeClock');
  });

  it('[CP-2] [regression] no declared name under src ends in Ms or _MS', async () => {
    const paths = await sourceFiles(SOURCE_ROOT);
    const found: string[] = [];
    for (const path of paths) {
      const file = await parse(path);
      for (const name of declaredNames(file)) {
        if (UNIT_SUFFIX.test(name)) found.push(`${path.slice(SOURCE_ROOT.length + 1)}: ${name}`);
      }
    }

    expect(paths.length).toBeGreaterThan(50);
    expect(found).toStrictEqual([]);
  });
});
