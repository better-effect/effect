import { homedir, tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import type { Ports } from '../ports.ts';

/** One absolute path and what stands for it in a written file. */
interface Swap {
  readonly from: string;
  /** For the path alone. */
  readonly bare: string;
  /** For the path followed by a separator (empty for the project itself, so `/abs/proj/src/a.ts` is `src/a.ts`). */
  readonly prefix: string;
}

/** The directory of the before worktree, as far as the written files must not name it. */
export interface BeforeRoots {
  readonly root: string;
  readonly path: string;
}

/** The project in the form its written files use. */
export interface Portable {
  /** The project root relative to the git root, `/`-separated; `.` at the git root or without a git root. */
  readonly root: string;
  /** Text with every absolute path of this machine made relative, so the same run reads the same everywhere. */
  readonly text: (value: string) => string;
  /** A copy of the data whose strings went through `text`; keys too. */
  readonly scrub: <T>(value: T) => T;
  /** JSON text with every absolute path of this machine made relative, keys and values alike. */
  readonly scrubJson: (json: string) => string;
}

const posixOf = (path: string): string => path.split(sep).join('/');

const swapOf = (from: string, relativePath: string): Swap => ({
  from,
  bare: relativePath === '' ? '.' : relativePath,
  prefix: relativePath === '' ? '' : `${relativePath}/`,
});

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The directory itself and every directory above it, nearest first, without the file system root. */
function chain(start: string): string[] {
  const found: string[] = [];
  for (let dir = start; dirname(dir) !== dir; dir = dirname(dir)) found.push(dir);
  return found;
}

async function realOf(path: string, ports: Ports): Promise<string> {
  try {
    return (await ports.fs.realpath?.(path)) ?? path;
  } catch {
    return path;
  }
}

/** The nearest directory from `cwd` upwards that holds a `.git` entry (a directory, or a file in a worktree). */
async function gitRootOf(cwd: string, ports: Ports): Promise<string | undefined> {
  for (const dir of chain(cwd)) {
    if (await ports.fs.exists(join(dir, '.git'))) return dir;
  }
  return undefined;
}

/** The project directory, its parents and the before worktree, each in the form the files use. */
function swapsOf(
  cwd: string,
  real: string,
  realTmp: string,
  before: BeforeRoots | undefined,
): Swap[] {
  const above = (start: string): Swap[] =>
    chain(start).map((dir) => swapOf(dir, posixOf(relative(start, dir))));
  const swaps = [
    ...(before === undefined
      ? []
      : [swapOf(before.path, '<before>'), swapOf(before.root, '<before>')]),
    ...above(cwd),
    ...(real === cwd ? [] : above(real)),
    ...[tmpdir(), realTmp].map((dir) => swapOf(dir, '<tmp>')),
    swapOf(homedir(), '~'),
  ];
  const unique = new Map<string, Swap>();
  for (const swap of swaps)
    if (swap.from.length > 1 && !unique.has(swap.from)) unique.set(swap.from, swap);
  return [...unique.values()].sort((a, b) => b.from.length - a.from.length);
}

/** One pass over the text: a path is matched whole (not as the start of a longer name) and replaced. */
function textOf(swaps: readonly Swap[]): (value: string) => string {
  if (swaps.length === 0) return (value) => value;
  const alternatives = swaps.map((swap) => escapeRegExp(swap.from)).join('|');
  const pattern = new RegExp(`(?<![\\w.-])(${alternatives})(?![\\w-]|\\.\\w)([\\\\/])?`, 'g');
  const byPath = new Map(swaps.map((swap) => [swap.from, swap]));
  return (value) =>
    value.replace(pattern, (match, from: string, separator: string | undefined) => {
      const swap = byPath.get(from);
      if (swap === undefined) return match;
      return separator === undefined ? swap.bare : swap.prefix;
    });
}

function walk(value: unknown, text: (value: string) => string): unknown {
  if (typeof value === 'string') return text(value);
  if (Array.isArray(value)) return value.map((item) => walk(item, text));
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [text(key), walk(item, text)]),
  );
}

/**
 * How the files of an upgrade name the project (T-1418): the root relative to the git root, and a text filter that
 * turns any absolute path of this machine (the project, its parents, the before worktree, the temp and home
 * directories) into a path relative to the project. The stages keep working with the absolute path.
 */
export async function portableOf(
  cwd: string,
  ports: Ports,
  before?: BeforeRoots,
): Promise<Portable> {
  const gitRoot = await gitRootOf(cwd, ports);
  const root = gitRoot === undefined ? '' : posixOf(relative(gitRoot, cwd));
  const text = textOf(
    swapsOf(cwd, await realOf(cwd, ports), await realOf(tmpdir(), ports), before),
  );
  return {
    root: root === '' ? '.' : root,
    text,
    scrub: <T>(value: T): T => walk(value, text) as T,
    scrubJson: (json: string): string => {
      throw notImplemented(json);
    },
  };
}
