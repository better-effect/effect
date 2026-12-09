import { homedir, tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { attempt } from '../airlocks/attempt.ts';
import type { Ports } from '../ports.ts';

interface Swap {
  readonly from: string;
  readonly bare: string;
  readonly prefix: string;
}

export interface BeforeRoots {
  readonly root: string;
  readonly path: string;
}

export interface Portable {
  readonly root: string;
  readonly text: (value: string) => string;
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

function chain(start: string): string[] {
  const found: string[] = [];
  for (let dir = start; dirname(dir) !== dir; dir = dirname(dir)) found.push(dir);
  return found;
}

async function realOf(path: string, ports: Ports): Promise<string> {
  const real = await attempt(async () => ports.fs.realpath?.(path));
  return real.ok ? (real.value ?? path) : path;
}

async function gitRootOf(cwd: string, ports: Ports): Promise<string | undefined> {
  for (const dir of chain(cwd)) {
    if (await ports.fs.exists(join(dir, '.git'))) return dir;
  }
  return undefined;
}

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
  return [...unique.values()].toSorted((a, b) => b.from.length - a.from.length);
}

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

function walkValue(value: unknown, text: (value: string) => string): unknown {
  if (typeof value === 'string') return text(value);
  if (Array.isArray(value)) return value.map((item): unknown => walkValue(item, text));
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]): [string, unknown] => [
      text(key),
      walkValue(item, text),
    ]),
  );
}

function walk<T>(value: T, text: (value: string) => string): T;
function walk(value: unknown, text: (value: string) => string): unknown {
  return walkValue(value, text);
}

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
    scrub: <T>(value: T): T => walk(value, text),
    scrubJson: (json: string): string => {
      throw notImplemented(json);
    },
  };
}
