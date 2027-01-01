import { isAbsolute, join, posix, relative, sep } from 'node:path';
import { causeOf, NamedError, op, panic, settle } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import ts, { createSourceFile } from 'typescript';
import type { Fs } from './ports.ts';
import { isArray, propertyOf } from '@better-effect/kernel/guards';

export const NO_TOP_LEVEL_AWAIT_ID = 'be/no-top-level-await';
export const SIDE_EFFECTS_ID = 'be/side-effects';
export const NO_DIST_ID = 'be/no-dist';
export const SIDE_EFFECTS_PATTERN_CHARS = '*?[]{}!';

const DIST_DIR = 'dist';
const MANIFEST_FILE = 'package.json';
const JAVASCRIPT_SUFFIXES: readonly string[] = Object.freeze(['.js', '.mjs']);
const MODULE_MARKER = '\nexport {};';
const AWAIT_MESSAGE =
  'top-level await runs while the module is imported; move it into an async function';
const USING_MESSAGE =
  '`using` declaration left in the output; build for ES2022 so it becomes try/finally';
const SHAPE_MESSAGE =
  'sideEffects must be false or list exactly one file as a ./ path inside the package, without patterns';
const AWAIT_USING_BITS: number = ts.NodeFlags.AwaitUsing;
const NOT_A_FILE: Readonly<Record<Exclude<EntryKind, 'file'>, string>> = Object.freeze({
  missing: 'but the package has no such file',
  directory: 'which is a folder, not a file',
  other: 'which is not a regular file',
});

class DistScanError extends NamedError('DistScanError')<{
  readonly message: string;
  readonly cause?: unknown;
}> {}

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

const orRefuse = <Value>(call: () => Promise<Value>, failure: string) =>
  op('orRefuse')(async (ctx): Promise<Value> => {
    const outcome = await ctx.use(settle(op('scanCall')(call)));
    if (outcome.kind === 'aborted') return panic(outcome.reason);
    if (outcome.kind === 'ok') return outcome.value;
    return panic(new DistScanError({ message: `dist scan: ${failure}`, cause: causeOf(outcome) }));
  });

interface Place {
  readonly path: string;
  readonly resolved: string;
  readonly shown: string;
}

function childOf(folder: Place, name: string): Place {
  return {
    path: join(folder.path, name),
    resolved: join(folder.resolved, name),
    shown: posix.join(folder.shown, name),
  };
}

const refuseLink = (place: Place, fs: DistFs) =>
  op('refuseLink')(async (ctx): Promise<void> => {
    const actual = await ctx.use(
      orRefuse(async () => await fs.realpath(place.path), `cannot inspect ${place.shown}`),
    );
    if (actual !== place.resolved) {
      panic(
        new DistScanError({
          message: `dist scan: ${place.shown} is a symbolic link; replace it with the real file or folder`,
        }),
      );
    }
  });

const scanFile = (file: Place, fs: DistFs) =>
  op('scanFile')(async (ctx): Promise<readonly DistFinding[]> => {
    await ctx.use(refuseLink(file, fs));
    const text = await ctx.use(
      orRefuse(async () => await fs.readText(file.path), `cannot read ${file.shown}`),
    );
    return scanBuiltText(file.shown, text);
  });

const walkFolder = (folder: Place, fs: DistFs) =>
  op('walkFolder')(async (ctx): Promise<readonly DistFinding[]> => {
    const names = await ctx.use(
      orRefuse(async () => await fs.list(folder.path), `cannot list ${folder.shown}`),
    );
    const findings: DistFinding[] = [];
    for (const name of names) {
      findings.push(...(await ctx.use(scanEntry(childOf(folder, name), fs))));
    }
    return findings;
  });

const scanEntry = (entry: Place, fs: DistFs) =>
  op('scanEntry')(async (ctx): Promise<readonly DistFinding[]> => {
    const kind = await ctx.use(
      orRefuse(async () => await fs.entryKind(entry.path), `cannot inspect ${entry.shown}`),
    );
    if (kind === 'missing') {
      return panic(
        new DistScanError({ message: `dist scan: ${entry.shown} disappeared during the scan` }),
      );
    }
    if (kind === 'directory') {
      await ctx.use(refuseLink(entry, fs));
      return ctx.use(walkFolder(entry, fs));
    }
    const isScript = JAVASCRIPT_SUFFIXES.some((suffix) => entry.shown.endsWith(suffix));
    return kind === 'file' && isScript ? ctx.use(scanFile(entry, fs)) : [];
  });

function isOutside(realPackage: string, realTarget: string): boolean {
  const inside = relative(realPackage, realTarget);
  return isAbsolute(inside) || inside.split(sep)[0] === '..';
}

const checkNamedFile = (packageDir: string, entry: string, fs: DistFs) =>
  op('checkNamedFile')(async (ctx): Promise<readonly DistFinding[]> => {
    const refused = (why: string): readonly DistFinding[] => [
      sideEffectsFinding(MANIFEST_FILE, `sideEffects lists ${entry}, ${why}`),
    ];
    const failure = `cannot inspect ${entry}`;
    const target = join(packageDir, entry);
    const kind = await ctx.use(orRefuse(async () => await fs.entryKind(target), failure));
    if (kind !== 'file') return refused(NOT_A_FILE[kind]);
    const realTarget = await ctx.use(orRefuse(async () => await fs.realpath(target), failure));
    const realPackage = await ctx.use(orRefuse(async () => await fs.realpath(packageDir), failure));
    return isOutside(realPackage, realTarget) ? refused('which resolves outside the package') : [];
  });

const checkManifestFile = (packageDir: string, fs: DistFs) =>
  op('checkManifestFile')(async (ctx): Promise<readonly DistFinding[]> => {
    const manifest = await ctx.use(
      orRefuse(async (): Promise<unknown> => {
        return JSON.parse(await fs.readText(join(packageDir, MANIFEST_FILE)));
      }, `cannot read ${MANIFEST_FILE}`),
    );
    const entry = namedFile(declaredSideEffects(manifest));
    return entry === undefined
      ? checkSideEffects(MANIFEST_FILE, manifest)
      : await ctx.use(checkNamedFile(packageDir, entry, fs));
  });

function noDist(message: string): DistFinding {
  return { id: NO_DIST_ID, file: DIST_DIR, line: 1, message };
}

export const scanDist = (packageDir: string, fs: DistFs): Op<readonly DistFinding[]> =>
  op('scanDist')(async (ctx): Promise<readonly DistFinding[]> => {
    const path = join(packageDir, DIST_DIR);
    const failure = `cannot inspect ${DIST_DIR}`;
    const kind = await ctx.use(orRefuse(async () => await fs.entryKind(path), failure));
    if (kind === 'missing') return [noDist('no dist folder; build the package first')];
    if (kind !== 'directory') return [noDist('dist is not a folder; build the package first')];
    const resolved = await ctx.use(orRefuse(async () => await fs.realpath(path), failure));
    const built = await ctx.use(walkFolder({ path, resolved, shown: DIST_DIR }, fs));
    return [...built, ...(await ctx.use(checkManifestFile(packageDir, fs)))];
  });
