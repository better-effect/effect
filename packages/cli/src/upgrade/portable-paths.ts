import { op, panic, settle } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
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

export interface PortablePaths {
  readonly root: string;
  readonly text: (value: string) => string;
  readonly scrubJSON: (json: string) => string;
}

const posixOf = (path: string): string => path.split(sep).join('/');

const swapOf = (from: string, relativePath: string): Swap => ({
  from,
  bare: relativePath === '' ? '.' : relativePath,
  prefix: relativePath === '' ? '' : `${relativePath}/`,
});

export const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function chain(start: string): string[] {
  const found: string[] = [];
  for (let dir = start; dirname(dir) !== dir; dir = dirname(dir)) found.push(dir);
  return found;
}

const realOf = (path: string, ports: Ports): Op<string> =>
  op('realOf')(async (ctx): Promise<string> => {
    const real = await ctx.use(settle(op('realPathOf')(async () => ports.fs.realpath?.(path))));
    if (real.kind === 'aborted') return panic(real.reason);
    return real.kind === 'ok' ? (real.value ?? path) : path;
  });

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

type Spelling = 'plain' | 'json';

const PLAIN_LOOK_BEHIND = '(?<![\\w.-])';
const JSON_LOOK_BEHIND = '(?:(?<![\\w.-])|(?<=\\\\[nrt]))';
const PLAIN_SEPARATOR = '([\\\\/])?';
const JSON_SEPARATOR = '(/|\\\\\\\\)?';

const spell = (path: string, spelling: Spelling): string =>
  spelling === 'json' ? JSON.stringify(path).slice(1, -1) : path;

function filterOf(swaps: readonly Swap[], spelling: Spelling): (value: string) => string {
  if (swaps.length === 0) return (value) => value;
  const [lookBehind, separator] =
    spelling === 'json' ? [JSON_LOOK_BEHIND, JSON_SEPARATOR] : [PLAIN_LOOK_BEHIND, PLAIN_SEPARATOR];
  const alternatives = swaps.map((swap) => escapeRegExp(spell(swap.from, spelling))).join('|');
  const pattern = new RegExp(`${lookBehind}(${alternatives})(?![\\w-]|\\.\\w)${separator}`, 'g');
  const byPath = new Map(swaps.map((swap) => [spell(swap.from, spelling), swap]));
  return (value) =>
    value.replace(pattern, (match, from: string, separatorText: string | undefined) => {
      const swap = byPath.get(from);
      if (swap === undefined) return match;
      return separatorText === undefined ? swap.bare : swap.prefix;
    });
}

export const portablePathsOf = (
  cwd: string,
  ports: Ports,
  before?: BeforeRoots,
): Op<PortablePaths> =>
  op('portablePathsOf')(async (ctx): Promise<PortablePaths> => {
    const gitRoot = await gitRootOf(cwd, ports);
    const root = gitRoot === undefined ? '' : posixOf(relative(gitRoot, cwd));
    const swaps = swapsOf(
      cwd,
      await ctx.use(realOf(cwd, ports)),
      await ctx.use(realOf(tmpdir(), ports)),
      before,
    );
    return {
      root: root === '' ? '.' : root,
      text: filterOf(swaps, 'plain'),
      scrubJSON: filterOf(swaps, 'json'),
    };
  });
