// The internal scan of the built files (step 7 of `better-effect check`): no top-level await, no `using`
// left in the output, one real side-effect file.
import { isAbsolute, posix, relative, sep } from 'node:path';
import ts from 'typescript';
import type { Fs } from './ports.ts';

export const NO_TOP_LEVEL_AWAIT_ID = 'be/no-top-level-await';
export const SIDE_EFFECTS_ID = 'be/side-effects';
export const NO_DIST_ID = 'be/no-dist';
/** Characters that make a sideEffects entry a pattern instead of one file. */
export const SIDE_EFFECTS_PATTERN_CHARS = '*?[]{}!';

const DIST_DIR = 'dist';
const MANIFEST_FILE = 'package.json';
const JAVASCRIPT_SUFFIXES: readonly string[] = ['.js', '.mjs'];
// The build is ESM only. Appended after the text, so no line moves, it makes the parser read a file
// without any import or export as a module too; otherwise `await (value)` there parses as a call.
const MODULE_MARKER = '\nexport {};';
const AWAIT_MESSAGE =
  'top-level await runs while the module is imported; move it into an async function';
const USING_MESSAGE =
  '`using` declaration left in the output; build for ES2022 so it becomes try/finally';
const SHAPE_MESSAGE =
  'sideEffects must be false or list exactly one file as a ./ path inside the package, without patterns';
/** `await using` is the `Using` bit and the `Const` bit together; each alone means something else. */
const AWAIT_USING_BITS: number = ts.NodeFlags.AwaitUsing;
const NOT_A_FILE: Readonly<Record<Exclude<EntryKind, 'file'>, string>> = {
  missing: 'but the package has no such file',
  directory: 'which is a folder, not a file',
  other: 'which is not a regular file',
};

export interface DistFinding {
  readonly id: string;
  readonly file: string;
  readonly line: number;
  readonly message: string;
}

/** What a path is: a regular file, a folder, something else (socket, device, FIFO), or nothing. */
export type EntryKind = 'file' | 'directory' | 'other' | 'missing';

/**
 * The file-system calls the scan needs. `entryKind` is the only inspection call: it follows symlinks, gives
 * `'missing'` only for a missing path, and rejects on any other failure. `realpath` resolves symlinks; it is
 * required here, unlike `Fs.realpath`, because the walk and the manifest check depend on it.
 */
export interface DistFs extends Pick<Fs, 'list' | 'readText'> {
  readonly realpath: (path: string) => Promise<string>;
  readonly entryKind: (path: string) => Promise<EntryKind>;
}

/** The nodes below `root`, and `root` itself, that match; `next` names the children the walk enters. */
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

/** The parts of a function, method or class member that run where it is defined, not when it is called. */
function definitionParts(node: ts.Node): readonly ts.Node[] {
  const decorators = ts.canHaveDecorators(node) ? (ts.getDecorators(node) ?? []) : [];
  const computed =
    ts.isClassElement(node) && node.name !== undefined && ts.isComputedPropertyName(node.name)
      ? [node.name]
      : [];
  return [...decorators, ...computed];
}

/** The parts of a class that run where it is defined: decorators, the base class and member names. */
function classParts(node: ts.ClassLikeDeclaration): readonly ts.Node[] {
  const bases = (node.heritageClauses ?? [])
    .filter((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword)
    .flatMap((clause) => clause.types.map((type) => type.expression));
  return [...definitionParts(node), ...bases, ...node.members.flatMap(definitionParts)];
}

/** The children of a node that run while the module is imported. */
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

/** `using` and `await using`: both carry the `Using` bit, `const` and `let` do not. */
function isUsing(node: ts.Node): boolean {
  return ts.isVariableDeclarationList(node) && (node.flags & ts.NodeFlags.Using) !== 0;
}

function parse(file: string, text: string): ts.SourceFile {
  const kind = file.endsWith('.ts') ? ts.ScriptKind.TS : ts.ScriptKind.JS;
  return ts.createSourceFile(file, `${text}${MODULE_MARKER}`, ts.ScriptTarget.Latest, true, kind);
}

function findingAt(source: ts.SourceFile, node: ts.Node, message: string): DistFinding {
  const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
  return { id: NO_TOP_LEVEL_AWAIT_ID, file: source.fileName, line: line + 1, message };
}

/** The top-level awaits and the `using` declarations left in one built file, sorted by line. */
export const scanBuiltText: (file: string, text: string) => readonly DistFinding[] = (
  file,
  text,
) => {
  const source = parse(file, text);
  const awaits = select(source, moduleLevelChildren, isAwait);
  const reported = new Set(awaits);
  const usings = select(source, childrenOf, isUsing).filter((node) => !reported.has(node));
  return [
    ...awaits.map((node) => findingAt(source, node, AWAIT_MESSAGE)),
    ...usings.map((node) => findingAt(source, node, USING_MESSAGE)),
  ].sort((left, right) => left.line - right.line);
};

function sideEffectsFinding(file: string, message: string): DistFinding {
  return { id: SIDE_EFFECTS_ID, file, line: 1, message };
}

function declaredSideEffects(manifest: unknown): unknown {
  return typeof manifest === 'object' && manifest !== null && 'sideEffects' in manifest
    ? manifest.sideEffects
    : undefined;
}

/** A `./` path whose text alone cannot leave the package or match more than one file. */
function isPackageRelative(entry: string): boolean {
  if (!entry.startsWith('./') || entry.includes('\\')) return false;
  if (Array.from(SIDE_EFFECTS_PATTERN_CHARS).some((char) => entry.includes(char))) return false;
  return entry
    .slice(2)
    .split('/')
    .every((segment) => segment !== '' && segment !== '.' && segment !== '..');
}

/** The one file a manifest names as having side effects, when it names exactly one in the allowed shape. */
function namedFile(declared: unknown): string | undefined {
  if (!Array.isArray(declared) || declared.length !== 1) return undefined;
  const entry: unknown = declared[0];
  return typeof entry === 'string' && isPackageRelative(entry) ? entry : undefined;
}

/** The shape of a manifest's `sideEffects`: `false`, or one explicit file. Reads no file. */
export const checkSideEffects: (file: string, manifest: unknown) => readonly DistFinding[] = (
  file,
  manifest,
) => {
  const declared = declaredSideEffects(manifest);
  if (declared === false || namedFile(declared) !== undefined) return [];
  return [sideEffectsFinding(file, SHAPE_MESSAGE)];
};

/** Runs one file-system call; a failure names what could not be done and keeps its cause. */
async function attempt<Value>(call: () => Promise<Value>, failure: string): Promise<Value> {
  try {
    return await call();
  } catch (cause) {
    throw new Error(`dist scan: ${failure}`, { cause });
  }
}

/** One place in the build tree. */
interface Place {
  /** The path the file system is asked about. */
  readonly path: string;
  /** Where the path must resolve to when no link leads to it. */
  readonly resolved: string;
  /** The path relative to the package, as findings and errors name it. */
  readonly shown: string;
}

function childOf(folder: Place, name: string): Place {
  return {
    path: posix.join(folder.path, name),
    resolved: posix.join(folder.resolved, name),
    shown: posix.join(folder.shown, name),
  };
}

async function refuseLink(place: Place, fs: DistFs): Promise<void> {
  const actual = await attempt(() => fs.realpath(place.path), `cannot inspect ${place.shown}`);
  if (actual !== place.resolved) {
    throw new Error(
      `dist scan: ${place.shown} is a symbolic link; replace it with the real file or folder`,
    );
  }
}

async function scanFile(file: Place, fs: DistFs): Promise<readonly DistFinding[]> {
  await refuseLink(file, fs);
  const text = await attempt(() => fs.readText(file.path), `cannot read ${file.shown}`);
  return scanBuiltText(file.shown, text);
}

async function walkFolder(folder: Place, fs: DistFs): Promise<readonly DistFinding[]> {
  const names = await attempt(() => fs.list(folder.path), `cannot list ${folder.shown}`);
  const findings: DistFinding[] = [];
  for (const name of names) {
    findings.push(...(await scanEntry(childOf(folder, name), fs)));
  }
  return findings;
}

/** Classifies an entry before its suffix is looked at, so a folder named `x.js` is walked. */
async function scanEntry(entry: Place, fs: DistFs): Promise<readonly DistFinding[]> {
  const kind = await attempt(() => fs.entryKind(entry.path), `cannot inspect ${entry.shown}`);
  if (kind === 'missing') {
    throw new Error(`dist scan: ${entry.shown} disappeared during the scan`);
  }
  if (kind === 'directory') {
    await refuseLink(entry, fs);
    return walkFolder(entry, fs);
  }
  const isScript = JAVASCRIPT_SUFFIXES.some((suffix) => entry.shown.endsWith(suffix));
  return kind === 'file' && isScript ? scanFile(entry, fs) : [];
}

/** A parent segment, not a leading pair of dots: `..setup.js` is a file name inside the package. */
function isOutside(realPackage: string, realTarget: string): boolean {
  const inside = relative(realPackage, realTarget);
  return isAbsolute(inside) || inside.split(sep)[0] === '..';
}

/** The named side-effect file must be one regular file that belongs to the package. */
async function checkNamedFile(
  packageDir: string,
  entry: string,
  fs: DistFs,
): Promise<readonly DistFinding[]> {
  const refused = (why: string): readonly DistFinding[] => [
    sideEffectsFinding(MANIFEST_FILE, `sideEffects lists ${entry}, ${why}`),
  ];
  const failure = `cannot inspect ${entry}`;
  const target = posix.join(packageDir, entry);
  const kind = await attempt(() => fs.entryKind(target), failure);
  if (kind !== 'file') return refused(NOT_A_FILE[kind]);
  const realTarget = await attempt(() => fs.realpath(target), failure);
  const realPackage = await attempt(() => fs.realpath(packageDir), failure);
  return isOutside(realPackage, realTarget) ? refused('which resolves outside the package') : [];
}

async function checkManifestFile(packageDir: string, fs: DistFs): Promise<readonly DistFinding[]> {
  const manifest = await attempt(async (): Promise<unknown> => {
    return JSON.parse(await fs.readText(posix.join(packageDir, MANIFEST_FILE)));
  }, `cannot read ${MANIFEST_FILE}`);
  const entry = namedFile(declaredSideEffects(manifest));
  return entry === undefined
    ? checkSideEffects(MANIFEST_FILE, manifest)
    : checkNamedFile(packageDir, entry, fs);
}

function noDist(message: string): DistFinding {
  return { id: NO_DIST_ID, file: DIST_DIR, line: 1, message };
}

/**
 * Scans every built JavaScript file of a package and checks its manifest. Anything that cannot be listed,
 * inspected or read rejects the scan, and so does a symbolic link inside `dist`.
 */
export const scanDist: (packageDir: string, fs: DistFs) => Promise<readonly DistFinding[]> = async (
  packageDir,
  fs,
) => {
  const path = posix.join(packageDir, DIST_DIR);
  const failure = `cannot inspect ${DIST_DIR}`;
  const kind = await attempt(() => fs.entryKind(path), failure);
  if (kind === 'missing') return [noDist('no dist folder; build the package first')];
  if (kind !== 'directory') return [noDist('dist is not a folder; build the package first')];
  // `dist` itself may be a link: resolved once, it is the build tree.
  const resolved = await attempt(() => fs.realpath(path), failure);
  const built = await walkFolder({ path, resolved, shown: DIST_DIR }, fs);
  return [...built, ...(await checkManifestFile(packageDir, fs))];
};
