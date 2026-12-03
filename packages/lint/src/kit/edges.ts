import { posix } from 'node:path';
import { projectRelativePath } from './generated.ts';

/** Directory names that mark an edge file. */
export const DEFAULT_EDGE_DIRS: readonly string[] = ['airlocks'];

/** Edge modules with a hard deadline (LB-11, Q-P3-17). */
export const DEFAULT_HARD_DEADLINE_EDGES: readonly string[] = [
  'airlocks/lambda',
  'airlocks/workers',
  'airlocks/main',
];

function segmentsOf(path: string): readonly string[] {
  return path.split('/').filter((segment) => segment !== '' && segment !== '.');
}

function hasSequence(segments: readonly string[], sequence: readonly string[]): boolean {
  if (sequence.length === 0 || sequence.length > segments.length) return false;
  for (let start = 0; start + sequence.length <= segments.length; start += 1) {
    if (sequence.every((segment, offset) => segments[start + offset] === segment)) return true;
  }
  return false;
}

function stripExtension(path: string): string {
  const slash = path.lastIndexOf('/');
  const dot = path.lastIndexOf('.');
  return dot > slash + 1 ? path.slice(0, dot) : path;
}

/** True when the project-relative path of `filename` contains the edge directory sequence. */
export function isEdgeFile(filename: string, cwd: string, dirs: readonly string[]): boolean {
  const directories = segmentsOf(projectRelativePath(filename, cwd)).slice(0, -1);
  return dirs.some((dir) => hasSequence(directories, segmentsOf(dir.replaceAll('\\', '/'))));
}

/** True when the project-relative path of `filename` is one of `modules`, ignoring the extension. */
export function matchesModule(filename: string, cwd: string, modules: readonly string[]): boolean {
  const path = segmentsOf(stripExtension(projectRelativePath(filename, cwd))).join('/');
  return modules.some(
    (module) => segmentsOf(stripExtension(module.replaceAll('\\', '/'))).join('/') === path,
  );
}

function isRelativeOrAlias(source: string): boolean {
  return /^(\.{1,2}(\/|$)|[@#~])/.test(source);
}

/** True for a relative or alias import specifier that contains an edge directory segment. */
export function isEdgeImport(source: string, dirs: readonly string[]): boolean {
  if (!isRelativeOrAlias(source)) return false;
  const segments = segmentsOf(source);
  return dirs.some((dir) => hasSequence(segments, segmentsOf(dir)));
}

/** A Windows drive letter with its colon, at the start of a path. */
const DRIVE = /^[a-z]:/i;

/** The start of a rooted path: a separator, with or without a drive before it. */
const ROOTED = /^(?:[A-Z]:)?\//;

const RELATIVE_SPECIFIER = /^\.{1,2}(?:\/|$)/;

/**
 * The path with `/` separators and `.`, `..` and doubled separators resolved. A drive letter is held aside,
 * so `..` cannot climb above it, and is written in upper case, so that its case does not matter.
 */
function resolvedPath(path: string): string {
  const slashed = path.replaceAll('\\', '/');
  const drive = DRIVE.exec(slashed)?.[0] ?? '';
  return `${drive.toUpperCase()}${posix.normalize(slashed.slice(drive.length))}`;
}

/**
 * The resolved path of `filename` counted from the project root `cwd`, or undefined when it lies outside that
 * root. A relative file name is already counted from the root.
 */
function pathBelowRoot(filename: string, cwd: string): string | undefined {
  const file = resolvedPath(filename);
  if (!ROOTED.test(file)) return file === '..' || file.startsWith('../') ? undefined : file;
  const root = resolvedPath(cwd);
  const prefix = root.endsWith('/') ? root : `${root}/`;
  return file.startsWith(prefix) ? file.slice(prefix.length) : undefined;
}

function startsWithPattern(segments: readonly string[], pattern: readonly string[]): boolean {
  if (pattern.length === 0 || pattern.length > segments.length) return false;
  return pattern.every((segment, index) => segment === '*' || segment === segments[index]);
}

/**
 * True when the file lies below the project root and below one of `dirs`, each a directory path counted from
 * that root in which `*` stands for one segment.
 */
export function isUnderRootDir(filename: string, cwd: string, dirs: readonly string[]): boolean {
  const path = pathBelowRoot(filename, cwd);
  if (path === undefined) return false;
  const directories = segmentsOf(path).slice(0, -1);
  return dirs.some((dir) => startsWithPattern(directories, segmentsOf(dir.replaceAll('\\', '/'))));
}

/**
 * True when the relative specifier, written in a file below the project root, ends up at one of the
 * `modules` of the project, ignoring the extension. A directory means its `index`.
 */
export function importsModule(
  filename: string,
  cwd: string,
  specifier: string,
  modules: readonly string[],
): boolean {
  if (pathBelowRoot(filename, cwd) === undefined || !RELATIVE_SPECIFIER.test(specifier)) {
    return false;
  }
  const file = resolvedPath(filename);
  const absolute = ROOTED.test(file) ? file : resolvedPath(`${resolvedPath(cwd)}/${file}`);
  const path = pathBelowRoot(resolvedPath(`${posix.dirname(absolute)}/${specifier}`), cwd);
  if (path === undefined) return false;
  return matchesModule(path, cwd, modules) || matchesModule(`${path}/index`, cwd, modules);
}
