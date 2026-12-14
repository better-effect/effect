import type { Op } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import ts, { createSourceFile } from 'typescript';

import type { Fs } from './ports.ts';
import { isArray, propertyOf } from '@better-effect/kernel/guards';

export const NO_TOP_LEVEL_AWAIT_ID = 'be/no-top-level-await';
export const SIDE_EFFECTS_ID = 'be/side-effects';
export const NO_DIST_ID = 'be/no-dist';
export const SIDE_EFFECTS_PATTERN_CHARS = '*?[]{}!';

const MODULE_MARKER = '\nexport {};';
const AWAIT_MESSAGE =
  'top-level await runs while the module is imported; move it into an async function';
const USING_MESSAGE =
  '`using` declaration left in the output; build for ES2022 so it becomes try/finally';
const SHAPE_MESSAGE =
  'sideEffects must be false or list exactly one file as a ./ path inside the package, without patterns';
const AWAIT_USING_BITS: number = ts.NodeFlags.AwaitUsing;

export interface DistFinding {
  readonly id: string;
  readonly file: string;
  readonly line: number;
  readonly message: string;
}

export type EntryKind = 'file' | 'directory' | 'other' | 'missing';

export interface DistFs extends Pick<Fs, 'list' | 'readText'> {
  readonly realpath: (path: string) => Promise<string>;
  readonly entryKind: (path: string) => Promise<EntryKind>;
}

function select(
  root: ts.Node,
  next: (node: ts.Node) => readonly ts.Node[],
  matches: (node: ts.Node) => boolean,
): readonly ts.Node[] {
  const below = next(root).flatMap((child) => select(child, next, matches));
  return matches(root) ? [root, ...below] : below;
}

function childrenOf(node: ts.Node): readonly ts.Node[] {
  const children: ts.Node[] = [];
  ts.forEachChild(node, (child) => {
    children.push(child);
  });
  return children;
}

function definitionParts(node: ts.Node): readonly ts.Node[] {
  const decorators = ts.canHaveDecorators(node) ? (ts.getDecorators(node) ?? []) : [];
  const computed =
    ts.isClassElement(node) && node.name !== undefined && ts.isComputedPropertyName(node.name)
      ? [node.name]
      : [];
  return [...decorators, ...computed];
}

function classParts(node: ts.ClassLikeDeclaration): readonly ts.Node[] {
  const bases = (node.heritageClauses ?? [])
    .filter((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword)
    .flatMap((clause) => clause.types.map((type) => type.expression));
  return [...definitionParts(node), ...bases, ...node.members.flatMap(definitionParts)];
}

function moduleLevelChildren(node: ts.Node): readonly ts.Node[] {
  if (ts.isFunctionLike(node)) return definitionParts(node);
  if (ts.isClassLike(node)) return classParts(node);
  return childrenOf(node);
}

function isAwait(node: ts.Node): boolean {
  if (ts.isForOfStatement(node)) return node.awaitModifier !== undefined;
  if (ts.isVariableDeclarationList(node)) {
    return (node.flags & AWAIT_USING_BITS) === AWAIT_USING_BITS;
  }
  return ts.isAwaitExpression(node);
}

function isUsing(node: ts.Node): boolean {
  return ts.isVariableDeclarationList(node) && (node.flags & ts.NodeFlags.Using) !== 0;
}

function parse(file: string, text: string): ts.SourceFile {
  const kind = file.endsWith('.ts') ? ts.ScriptKind.TS : ts.ScriptKind.JS;
  return createSourceFile(file, `${text}${MODULE_MARKER}`, ts.ScriptTarget.Latest, true, kind);
}

function findingAt(source: ts.SourceFile, node: ts.Node, message: string): DistFinding {
  const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
  return { id: NO_TOP_LEVEL_AWAIT_ID, file: source.fileName, line: line + 1, message };
}

export function scanBuiltText(file: string, text: string): readonly DistFinding[] {
  const source = parse(file, text);
  const awaits = select(source, moduleLevelChildren, isAwait);
  const reported = new Set(awaits);
  const usings = select(source, childrenOf, isUsing).filter((node) => !reported.has(node));
  return [
    ...awaits.map((node) => findingAt(source, node, AWAIT_MESSAGE)),
    ...usings.map((node) => findingAt(source, node, USING_MESSAGE)),
  ].toSorted((left, right) => left.line - right.line);
}

function sideEffectsFinding(file: string, message: string): DistFinding {
  return { id: SIDE_EFFECTS_ID, file, line: 1, message };
}

function isSideEffectsShape(candidate: unknown): candidate is false | readonly unknown[] {
  return candidate === false || isArray(candidate);
}

function declaredSideEffects(manifest: unknown): false | readonly unknown[] | undefined {
  return propertyOf(manifest, 'sideEffects', isSideEffectsShape);
}

function isPackageRelative(entry: string): boolean {
  if (!entry.startsWith('./') || entry.includes('\\')) return false;
  if (Array.from(SIDE_EFFECTS_PATTERN_CHARS).some((char) => entry.includes(char))) return false;
  return entry
    .slice(2)
    .split('/')
    .every((segment) => segment !== '' && segment !== '.' && segment !== '..');
}

function namedFile(declared: unknown): string | undefined {
  if (!Array.isArray(declared) || declared.length !== 1) return undefined;
  const entry: unknown = declared[0];
  return typeof entry === 'string' && isPackageRelative(entry) ? entry : undefined;
}

export function checkSideEffects(file: string, manifest: unknown): readonly DistFinding[] {
  const declared = declaredSideEffects(manifest);
  if (declared === false || namedFile(declared) !== undefined) return [];
  return [sideEffectsFinding(file, SHAPE_MESSAGE)];
}

export const scanDist: (packageDir: string, fs: DistFs) => Op<readonly DistFinding[]> =
  notImplemented;
