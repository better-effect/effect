import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { NamedError } from '@better-effect/core';

export const GIT_OUTPUT_LIMIT: number = 256 * 1024 * 1024;

const PACKAGES = 'packages/';
const MANIFEST = '/package.json';
const SOURCE: RegExp = /(?:\.d)?\.tsx?$/u;
const LINE_END: RegExp = /\n$/u;
const VENDOR = 'node_modules';
const PRIVATE = 'internal';
const CONDITIONS = ['types', 'import', 'default'] as const;

export class TreeError extends NamedError('TreeError')<{
  readonly message: string;
  readonly checkout: boolean;
}> {}

export interface ModuleFile {
  readonly path: string;
  readonly id: string;
}

export interface PinnedTree {
  readonly modules: readonly ModuleFile[];
  readonly textOf: (file: string) => string;
  readonly resolveSpecifier: (from: string, specifier: string) => string | undefined;
}

interface Entry {
  readonly path: string;
  readonly object: string;
}

interface Package {
  readonly folder: string;
  readonly name: string;
  readonly exports: unknown;
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function childEnvironment(): NodeJS.ProcessEnv {
  const bound = execFileSync('git', ['rev-parse', '--local-env-vars'], {
    encoding: 'utf8',
    stdio: 'pipe',
  }).split('\n');
  const inherited = Object.entries(process.env).filter(([name]) => !bound.includes(name));
  return { ...Object.fromEntries(inherited), GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1' };
}

function git(dir: string, args: readonly string[], input = ''): Buffer {
  return execFileSync('git', ['-C', dir, ...args], {
    input,
    maxBuffer: GIT_OUTPUT_LIMIT,
    stdio: 'pipe',
    env: childEnvironment(),
  });
}

function revision(dir: string, what: string): string {
  try {
    return git(dir, ['rev-parse', what]).toString('utf8').replace(LINE_END, '');
  } catch {
    throw new TreeError({ message: `${dir} is not a Git checkout`, checkout: true });
  }
}

function checkCheckout(dir: string, pin: string): void {
  const top = revision(dir, '--show-toplevel');
  if (realpathSync(top) !== realpathSync(dir)) {
    throw new TreeError({
      message: `${dir} is not the top folder of its checkout ${top}`,
      checkout: true,
    });
  }
  const head = revision(dir, 'HEAD');
  if (head !== pin) {
    throw new TreeError({
      message: `${dir} is at ${head}, not at the pin ${pin}`,
      checkout: true,
    });
  }
}

function listed(dir: string, pin: string): readonly Entry[] {
  const out = git(dir, ['ls-tree', '-r', '-z', '--full-tree', pin, '--', 'packages']);
  return out
    .toString('utf8')
    .split('\0')
    .flatMap((record) => {
      const tab = record.indexOf('\t');
      const [, type, object] = record.slice(0, tab).split(' ');
      return type === 'blob' && object !== undefined
        ? [{ path: record.slice(tab + 1), object }]
        : [];
    });
}

function blobs(dir: string, entries: readonly Entry[]): ReadonlyMap<string, string> {
  const input = entries.map((entry) => `${entry.object}\n`).join('');
  const out = git(dir, ['cat-file', '--batch'], input);
  const texts = new Map<string, string>();
  let at = 0;
  for (const entry of entries) {
    const end = out.indexOf('\n', at);
    const [, type, size] = out.toString('utf8', at, end).split(' ');
    if (type !== 'blob') {
      throw new TreeError({
        message: `the object of ${entry.path} is missing from ${dir}`,
        checkout: true,
      });
    }
    const start = end + 1;
    texts.set(entry.path, out.toString('utf8', start, start + Number(size)));
    at = start + Number(size) + 1;
  }
  return texts;
}

const isVendored = (file: string): boolean => file.split('/').includes(VENDOR);

const isPrivate = (file: string): boolean => path.posix.dirname(file).split('/').includes(PRIVATE);

function holderOf(file: string, folders: ReadonlySet<string>): string | undefined {
  let folder = path.posix.dirname(file);
  while (folder !== '.' && !folders.has(folder)) folder = path.posix.dirname(folder);
  return folder === '.' ? undefined : folder;
}

function underSource(file: string, folders: ReadonlySet<string>): string | undefined {
  if (!SOURCE.test(file) || isVendored(file)) return undefined;
  const folder = holderOf(file, folders);
  const prefix = `${folder ?? ''}/src/`;
  return folder !== undefined && file.startsWith(prefix) ? file.slice(prefix.length) : undefined;
}

function idOf(file: string, folders: ReadonlySet<string>): string {
  const folder = holderOf(file, folders) ?? '';
  const inside = underSource(file, folders) ?? '';
  return `${folder.slice(PACKAGES.length)}/${inside.replace(SOURCE, '')}`;
}

function packageOf(file: string, text: string): Package {
  const manifest: unknown = JSON.parse(text);
  const fields = isRecord(manifest) ? manifest : {};
  const name = fields['name'];
  return {
    folder: path.posix.dirname(file),
    name: typeof name === 'string' ? name : '',
    exports: fields['exports'],
  };
}

function subpaths(exports: unknown): Readonly<Record<string, unknown>> {
  if (typeof exports === 'string') return { '.': exports };
  if (!isRecord(exports)) return {};
  return Object.keys(exports).some((key) => key.startsWith('.')) ? exports : { '.': exports };
}

function matched(key: string, subpath: string): string | undefined {
  const [head, tail, more] = key.split('*');
  if (head === undefined || tail === undefined || more !== undefined) return undefined;
  const fits = subpath.length >= key.length && subpath.startsWith(head) && subpath.endsWith(tail);
  return fits ? subpath.slice(head.length, subpath.length - tail.length) : undefined;
}

const byPrecedence = (a: string, b: string): number =>
  b.indexOf('*') - a.indexOf('*') || b.length - a.length;

function targetString(target: unknown): string | undefined {
  if (typeof target === 'string') return target;
  if (!isRecord(target)) return undefined;
  return CONDITIONS.map((condition) => target[condition]).find(
    (value) => typeof value === 'string',
  );
}

function exported(exports: unknown, subpath: string): string | undefined {
  const map = subpaths(exports);
  if (Object.hasOwn(map, subpath) && !subpath.includes('*')) return targetString(map[subpath]);
  const key = Object.keys(map)
    .filter((candidate) => matched(candidate, subpath) !== undefined)
    .sort(byPrecedence)[0];
  if (key === undefined) return undefined;
  const star = matched(key, subpath) ?? '';
  return targetString(map[key])?.replaceAll('*', () => star);
}

const isRelative = (specifier: string): boolean => /^\.\.?(?:\/|$)/u.test(specifier);

function spellings(base: string): readonly string[] {
  return [base, base.replace(/\.js$/u, '.ts'), `${base}.ts`, `${base}.d.ts`, `${base}/index.ts`];
}

function named(packages: readonly Package[], specifier: string): Package | undefined {
  return packages
    .filter(({ name }) => name !== '' && (specifier === name || specifier.startsWith(`${name}/`)))
    .sort((a, b) => b.name.length - a.name.length)[0];
}

function resolver(
  packages: readonly Package[],
  sources: ReadonlyMap<string, string>,
  folders: ReadonlySet<string>,
): PinnedTree['resolveSpecifier'] {
  const found = (from: string, specifier: string, file: string | undefined): string => {
    if (file !== undefined) return file;
    throw new TreeError({
      message: `${idOf(from, folders)}: no source for '${specifier}'`,
      checkout: false,
    });
  };
  return (from, specifier) => {
    if (isRelative(specifier)) {
      const base = path.posix.join(path.posix.dirname(from), specifier);
      return found(
        from,
        specifier,
        spellings(base).find((file) => sources.has(file)),
      );
    }
    const owner = named(packages, specifier);
    if (owner === undefined) return undefined;
    const target = exported(owner.exports, `.${specifier.slice(owner.name.length)}`);
    const file = target === undefined ? undefined : path.posix.join(owner.folder, target);
    return found(from, specifier, file !== undefined && sources.has(file) ? file : undefined);
  };
}

export function readPinnedTree(dir: string, pin: string): PinnedTree {
  checkCheckout(dir, pin);
  const entries = listed(dir, pin).filter((entry) => !isVendored(entry.path));
  const manifests = entries.filter((entry) => entry.path.endsWith(MANIFEST));
  const folders = new Set(manifests.map((entry) => path.posix.dirname(entry.path)));
  const wanted = entries.filter((entry) => underSource(entry.path, folders) !== undefined);
  const texts = blobs(dir, [...manifests, ...wanted]);
  const textOf = (file: string): string => texts.get(file) ?? '';
  const packages = manifests.map((entry) => packageOf(entry.path, textOf(entry.path)));
  const sources = new Map(wanted.map((entry) => [entry.path, textOf(entry.path)]));
  const modules = wanted
    .filter((entry) => !isPrivate(entry.path))
    .map((entry) => ({ path: entry.path, id: idOf(entry.path, folders) }));
  return { modules, textOf, resolveSpecifier: resolver(packages, sources, folders) };
}
