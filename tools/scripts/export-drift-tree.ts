// Reads one commit of a checkout from its Git object store: the packages under `packages/`, their
// TypeScript sources and what an import specifier of one of them means. The working tree is never
// read, nothing is fetched and nothing is written.
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

/** The most bytes one Git call may answer with. */
export const GIT_OUTPUT_LIMIT: number = 256 * 1024 * 1024;

const PACKAGES = 'packages/';
const MANIFEST = '/package.json';
const SOURCE: RegExp = /(?:\.d)?\.tsx?$/u;
const VENDOR = 'node_modules';
const PRIVATE = 'internal';
/** The conditions of an `exports` entry that give a source path, in order of preference. */
const CONDITIONS = ['types', 'import', 'default'] as const;

/** A problem with the input of a run; `checkout` marks one that a fresh checkout of the pin solves. */
export class TreeError extends Error {
  override readonly name = 'TreeError';
  readonly checkout: boolean;

  constructor(message: string, checkout: boolean) {
    super(message);
    this.checkout = checkout;
  }
}

/** A source file that is a public module of the release. */
export interface ModuleFile {
  readonly path: string;
  /** The package path under `packages/`, then the path under `src` without the extension. */
  readonly id: string;
}

/** The sources of one commit. */
export interface PinnedTree {
  readonly modules: readonly ModuleFile[];
  /** The text of a source file, public or internal. */
  readonly textOf: (file: string) => string;
  /**
   * The source file that `specifier`, written in `from`, means; `undefined` when it names a package
   * outside the release. A relative or workspace specifier without a file throws.
   */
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

function git(dir: string, args: readonly string[], input = ''): Buffer {
  return execFileSync('git', ['-C', dir, ...args], {
    input,
    maxBuffer: GIT_OUTPUT_LIMIT,
    stdio: 'pipe',
    env: { ...process.env, GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1' },
  });
}

function revision(dir: string, what: string): string {
  try {
    return git(dir, ['rev-parse', what]).toString('utf8').trim();
  } catch {
    throw new TreeError(`${dir} is not a Git checkout`, true);
  }
}

function checkCheckout(dir: string, pin: string): void {
  const top = revision(dir, '--show-toplevel');
  if (realpathSync(top) !== realpathSync(dir)) {
    throw new TreeError(`${dir} is not the top folder of its checkout ${top}`, true);
  }
  const head = revision(dir, 'HEAD');
  if (head !== pin) throw new TreeError(`${dir} is at ${head}, not at the pin ${pin}`, true);
}

/** The files under `packages/` of the commit. */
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

/** The text of every entry, read by one `cat-file --batch` call. */
function blobs(dir: string, entries: readonly Entry[]): ReadonlyMap<string, string> {
  const input = entries.map((entry) => `${entry.object}\n`).join('');
  const out = git(dir, ['cat-file', '--batch'], input);
  const texts = new Map<string, string>();
  let at = 0;
  for (const entry of entries) {
    const end = out.indexOf('\n', at);
    const [, type, size] = out.toString('utf8', at, end).split(' ');
    if (type !== 'blob') {
      throw new TreeError(`the object of ${entry.path} is missing from ${dir}`, true);
    }
    const start = end + 1;
    texts.set(entry.path, out.toString('utf8', start, start + Number(size)));
    at = start + Number(size) + 1;
  }
  return texts;
}

const isVendored = (file: string): boolean => file.split('/').includes(VENDOR);

/** The folder of the deepest package that holds `file`. */
function holderOf(file: string, folders: ReadonlySet<string>): string | undefined {
  let folder = path.posix.dirname(file);
  while (folder !== '.' && !folders.has(folder)) folder = path.posix.dirname(folder);
  return folder === '.' ? undefined : folder;
}

/** The path of a source under the `src` folder of its package; `undefined` for any other file. */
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

/** An `exports` field as a map from subpath to target; a bare target or condition object is `.`. */
function subpaths(exports: unknown): Readonly<Record<string, unknown>> {
  if (typeof exports === 'string') return { '.': exports };
  if (!isRecord(exports)) return {};
  return Object.keys(exports).some((key) => key.startsWith('.')) ? exports : { '.': exports };
}

/** What a pattern key's `*` stands for in `subpath`; `undefined` when the key does not match. */
function matched(key: string, subpath: string): string | undefined {
  const [head, tail, more] = key.split('*');
  if (head === undefined || tail === undefined || more !== undefined) return undefined;
  const fits = subpath.length >= key.length && subpath.startsWith(head) && subpath.endsWith(tail);
  return fits ? subpath.slice(head.length, subpath.length - tail.length) : undefined;
}

/** Node's order of two pattern keys: the longer part before `*` first, then the longer key. */
const byPrecedence = (a: string, b: string): number =>
  b.indexOf('*') - a.indexOf('*') || b.length - a.length;

function targetString(target: unknown): string | undefined {
  if (typeof target === 'string') return target;
  if (!isRecord(target)) return undefined;
  return CONDITIONS.map((condition) => target[condition]).find(
    (value) => typeof value === 'string',
  );
}

/** The target that an `exports` field gives for `subpath`. */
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

/** The files a relative specifier may mean, in the order they are tried. */
function spellings(base: string): readonly string[] {
  return [base, base.replace(/\.js$/u, '.ts'), `${base}.ts`, `${base}.d.ts`, `${base}/index.ts`];
}

/** The package a bare specifier names: the longest name that is it or a folder prefix of it. */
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
    throw new TreeError(`${idOf(from, folders)}: no source for '${specifier}'`, false);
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

/** Checks that `dir` is a checkout at `pin` and reads the sources of that commit. */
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
    .filter((entry) => !(underSource(entry.path, folders) ?? '').split('/').includes(PRIVATE))
    .map((entry) => ({ path: entry.path, id: idOf(entry.path, folders) }));
  return { modules, textOf, resolveSpecifier: resolver(packages, sources, folders) };
}
