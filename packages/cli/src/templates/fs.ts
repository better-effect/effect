import type { Template } from '../generate.ts';
import { importLines } from './imports.ts';

function moduleBody(): string {
  return String.raw`/** What every file-system failure carries: the call, its path, the code and the native error. */
export interface FsFailureFields {
  readonly method: string;
  readonly path: string;
  readonly code: string;
  readonly cause: unknown;
}

/** The entry does not exist (ENOENT). */
export class FsNotFound extends NamedError('FsNotFound')<FsFailureFields> {
  readonly transient = false;
}

/** The entry is already there (EEXIST). */
export class FsAlreadyExists extends NamedError('FsAlreadyExists')<FsFailureFields> {
  readonly transient = false;
}

/** The path is the wrong kind of entry (ENOTDIR, EISDIR). */
export class FsBadResource extends NamedError('FsBadResource')<FsFailureFields> {
  readonly transient = false;
}

/** The process may not do this (EACCES, EPERM). */
export class FsPermissionDenied extends NamedError('FsPermissionDenied')<FsFailureFields> {
  readonly transient = false;
}

/** Every other file-system code; read code. */
export class FsError extends NamedError('FsError')<FsFailureFields> {
  readonly transient = false;
}

/** The failures of a file-system call. */
export type FsFailure = FsNotFound | FsAlreadyExists | FsBadResource | FsPermissionDenied | FsError;

/** The input names something outside the root. */
export class PathOutsideRoot extends NamedError('PathOutsideRoot')<{
  readonly root: string;
  readonly input: string;
}> {
  readonly transient = false;
}

type Looked =
  | { readonly found: true; readonly real: string }
  | { readonly found: false; readonly thrown: unknown };

const ARGUMENT_OUT_OF_RANGE = 'ERR_OUT_OF_RANGE';
const GLOB_SYNTAX = Object.freeze(/[*?[{\\]|[+@!]\(/);

function codeOf(thrown: unknown): string | undefined {
  if (!(thrown instanceof Error) || !('code' in thrown)) return undefined;
  return typeof thrown.code === 'string' ? thrown.code : undefined;
}

/** The classifier for a node:fs call; a value that is not a file-system error stays a defect. */
export function toFsFailure(method: string, path: string): (thrown: unknown) => FsFailure {
  return (thrown) => {
    const code = codeOf(thrown);
    if (code === undefined || code === ARGUMENT_OUT_OF_RANGE) throw thrown;
    const fields: FsFailureFields = { method, path, code, cause: thrown };
    switch (code) {
      case 'ENOENT':
        return new FsNotFound(fields);
      case 'EEXIST':
        return new FsAlreadyExists(fields);
      case 'ENOTDIR':
      case 'EISDIR':
        return new FsBadResource(fields);
      case 'EACCES':
      case 'EPERM':
        return new FsPermissionDenied(fields);
      default:
        return new FsError(fields);
    }
  };
}

function fsCall(method: string, path: string): Airlock<FsFailure> {
  return airlock({
    classify: toFsFailure(method, path),
    retryOnError: false,
    times: network.times,
    policy: network.policy,
  });
}

/** Reads a UTF-8 text file. */
export function readText(path: string): Op<string, FsFailure> {
  return op<{ errors: FsFailure }>('fs.readText')(async ({ use }) =>
    use(fsCall('readFile', path)((signal) => readFile(path, { encoding: 'utf8', signal }))),
  );
}

function literalDirectory(base: string, pattern: string): string {
  const folders = pattern.split('/').slice(0, -1);
  const first = folders.findIndex((folder) => GLOB_SYNTAX.test(folder));
  const literal = folders.slice(0, first === -1 ? folders.length : first).join('/');
  return resolve(base, literal === '' && isAbsolute(pattern) ? sep : literal);
}

async function canList(directory: string): Promise<boolean> {
  try {
    const opened = await opendir(directory);
    await opened.close();
    return true;
  } catch (thrown) {
    const code = codeOf(thrown);
    if (code === 'ENOENT' || code === 'ENOTDIR') return false;
    throw thrown;
  }
}

async function matchesOf(
  base: string,
  pattern: string,
  signal: AbortSignal,
): Promise<readonly string[]> {
  const matches: string[] = [];
  for await (const match of glob(pattern, { cwd: base })) {
    signal.throwIfAborted();
    matches.push(isAbsolute(match) ? relative(base, match) : match);
  }
  return matches;
}

/** Lists the paths that match a glob pattern, relative to root. */
export function listByPattern(root: string, pattern: string): Op<readonly string[], FsFailure> {
  return op<{ errors: FsFailure }>('fs.listByPattern')(async ({ use }) => {
    const base = resolve(root);
    const directory = literalDirectory(base, pattern);
    const listable = await use(fsCall('opendir', directory)(() => canList(directory)));
    if (!listable) return [];
    return use(fsCall('glob', base)((signal) => matchesOf(base, pattern, signal)));
  });
}

async function lookUp(path: string): Promise<Looked> {
  try {
    return { found: true, real: await realpath(path) };
  } catch (thrown) {
    return { found: false, thrown };
  }
}

async function linkTarget(path: string): Promise<string | undefined> {
  try {
    return resolve(dirname(path), await readlink(path));
  } catch {
    return undefined;
  }
}

function withoutTrailingSeparator(path: string): string {
  const trails = path.length > 1 && (path.endsWith('/') || path.endsWith(sep));
  return trails ? withoutTrailingSeparator(path.slice(0, -1)) : path;
}

async function nearestReal(path: string, followed: ReadonlySet<string>): Promise<string> {
  const bare = withoutTrailingSeparator(path);
  const looked = await lookUp(bare);
  if (looked.found) return looked.real;
  const target = followed.has(bare) ? undefined : await linkTarget(bare);
  if (target !== undefined) return nearestReal(target, new Set([...followed, bare]));
  const parent = dirname(bare);
  return parent === bare ? bare : nearestReal(parent, followed);
}

function contains(base: string, real: string): boolean {
  const path = relative(base, real);
  return path !== '..' && !path.startsWith('..' + sep) && !isAbsolute(path);
}

/** The real path of input when it is inside root; links and .. are followed on disk. */
export function resolveWithin(
  root: string,
  input: string,
): Op<string, FsFailure | PathOutsideRoot> {
  return op<{ errors: FsFailure | PathOutsideRoot }>('fs.resolveWithin')(async ({ use, fail }) => {
    const base = await use(fsCall('realpath', root)(() => realpath(root)));
    const candidate = isAbsolute(input) ? input : base + sep + input;
    const looked = await use(fsCall('realpath', candidate)(() => lookUp(candidate)));
    const nearest = looked.found
      ? looked.real
      : await use(fsCall('realpath', candidate)(() => nearestReal(candidate, new Set())));
    if (!contains(base, nearest)) return fail(new PathOutsideRoot({ root, input }));
    return looked.found ? looked.real : fail(toFsFailure('realpath', candidate)(looked.thrown));
  });
}
`;
}

export const fsTemplate: Template = Object.freeze<Template>({
  path: 'airlocks/fs.ts',
  text: ({ importStyle, extension, policiesImport = '../src/policies' }) =>
    [
      ...importLines(importStyle, [
        { from: 'core', values: ['NamedError', 'airlock', 'op'], types: ['Airlock', 'Op'] },
      ]),
      `import { network } from '${policiesImport}${extension}';`,
      "import { glob, opendir, readFile, readlink, realpath } from 'node:fs/promises';",
      "import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';",
      '',
      moduleBody(),
    ].join('\n'),
});
