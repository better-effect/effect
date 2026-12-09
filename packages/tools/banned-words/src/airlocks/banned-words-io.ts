import { airlockSync, unwrap } from '@better-effect/kernel';
import type { Result, SyncResult } from '@better-effect/kernel';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import ts from 'typescript';
import { AllowListError } from '../errors.ts';

export interface DirectoryEntry {
  readonly name: string;
  readonly folder: boolean;
}

export type PathKind = 'missing' | 'file' | 'folder';

function keepAsDefect(): undefined {
  return undefined;
}

function kindOf(target: string): PathKind {
  if (!existsSync(target)) {
    return 'missing';
  }
  return statSync(target).isDirectory() ? 'folder' : 'file';
}

export function pathKind(target: string): SyncResult<PathKind, never> {
  return airlockSync<PathKind, never>(() => kindOf(target), keepAsDefect);
}

export function listEntries(directory: string): SyncResult<readonly DirectoryEntry[], never> {
  return airlockSync<readonly DirectoryEntry[], never>(
    () =>
      readdirSync(directory, { withFileTypes: true }).map((entry) => ({
        name: entry.name,
        folder: entry.isDirectory(),
      })),
    keepAsDefect,
  );
}

export function readText(file: string): SyncResult<string, never> {
  return airlockSync<string, never>(() => readFileSync(file, 'utf8'), keepAsDefect);
}

export function parseJson(text: string, message: string): SyncResult<unknown, AllowListError> {
  return airlockSync(
    (): unknown => JSON.parse(text),
    () => new AllowListError({ message }),
  );
}

export function valueOrThrow<A, E>(result: Result<A, E>): A {
  return unwrap(result);
}

export function parseSource(file: string, text: string): ts.SourceFile {
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
}

export function identifierText(node: ts.Node): string | undefined {
  return ts.isIdentifier(node) ? node.text : undefined;
}

export function visitChildren(node: ts.Node, visit: (child: ts.Node) => void): void {
  ts.forEachChild(node, visit);
}

export function isInterface(node: ts.Node): node is ts.InterfaceDeclaration {
  return ts.isInterfaceDeclaration(node);
}

export function isTypeAlias(node: ts.Node): node is ts.TypeAliasDeclaration {
  return ts.isTypeAliasDeclaration(node);
}

export function isExportDeclaration(node: ts.Node): node is ts.ExportDeclaration {
  return ts.isExportDeclaration(node);
}

export function isStringLiteral(node: ts.Node): node is ts.StringLiteral {
  return ts.isStringLiteral(node);
}

export function isPropertyAssignment(node: ts.Node): node is ts.PropertyAssignment {
  return ts.isPropertyAssignment(node);
}

export function isShorthandPropertyAssignment(
  node: ts.Node,
): node is ts.ShorthandPropertyAssignment {
  return ts.isShorthandPropertyAssignment(node);
}
