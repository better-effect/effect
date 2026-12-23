import path from 'node:path';
import process from 'node:process';
import { err, ok, settleSync } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { gitBytesSync } from '@better-effect/tools-io/git';
import { realPath } from '@better-effect/tools-io/script-io';
import { TreeError } from './export-drift-error.ts';
import { isRecord } from '@better-effect/kernel/guards';

const PACKAGES = 'packages/';
const MANIFEST = '/package.json';
const SOURCE = /(?:\.d)?\.tsx?$/u;
const LINE_END = /\n$/u;
const VENDOR = 'node_modules';
const PRIVATE = 'internal';
const CONDITIONS = ['types', 'import', 'default'] as const;

export interface ModuleFile {
  readonly path: string;
  readonly id: string;
}

export interface PinnedTree {
  readonly modules: readonly ModuleFile[];
  readonly textOf: (file: string) => string;
  readonly resolveSpecifier: (
    from: string,
    specifier: string,
  ) => Result<string | undefined, TreeError>;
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

function refused(message: string, checkout: boolean): Result<never, TreeError> {
  return err(new TreeError({ message, checkout }));
}

function childEnvironment(): Result<NodeJS.ProcessEnv, TreeError> {
  const listing = gitBytesSync(process.cwd(), ['rev-parse', '--local-env-vars']);
  if (listing.kind === 'failure') return refused(listing.error.message, false);
  if (listing.kind !== 'ok') return listing;
  const bound = listing.value.toString('utf8').split('\n');
  const inherited = Object.entries(process.env).filter(([name]) => !bound.includes(name));
  return ok({
    ...Object.fromEntries(inherited),
    GIT_NO_LAZY_FETCH: '1',
    GIT_NO_REPLACE_OBJECTS: '1',
  });
}

function git(dir: string, args: readonly string[], input = ''): Result<Buffer, TreeError> {
  const env = childEnvironment();
  if (env.kind !== 'ok') return env;
  const out = gitBytesSync(dir, args, { input, env: env.value });
  return out.kind === 'failure' ? refused(out.error.message, true) : out;
}

function realFolder(folder: string): Result<string, TreeError> {
  const real = realPath(folder);
  return real.kind === 'failure' ? refused(real.error.message, true) : real;
}

function revision(dir: string, what: string): Result<string, TreeError> {
  const found = git(dir, ['rev-parse', what]);
  if (found.kind !== 'ok') return refused(`${dir} is not a Git checkout`, true);
  return ok(found.value.toString('utf8').replace(LINE_END, ''));
}

function checkCheckout(dir: string, pin: string): Result<undefined, TreeError> {
  const top = revision(dir, '--show-toplevel');
  if (top.kind !== 'ok') return top;
  const topFolder = realFolder(top.value);
  if (topFolder.kind !== 'ok') return topFolder;
  const dirFolder = realFolder(dir);
  if (dirFolder.kind !== 'ok') return dirFolder;
  if (topFolder.value !== dirFolder.value) {
    return refused(`${dir} is not the top folder of its checkout ${top.value}`, true);
  }
  const head = revision(dir, 'HEAD');
  if (head.kind !== 'ok') return head;
  if (head.value !== pin) return refused(`${dir} is at ${head.value}, not at the pin ${pin}`, true);
  return ok(undefined);
}

function listed(dir: string, pin: string): Result<readonly Entry[], TreeError> {
  const out = git(dir, ['ls-tree', '-r', '-z', '--full-tree', pin, '--', 'packages']);
  if (out.kind !== 'ok') return out;
  return ok(
    out.value
      .toString('utf8')
      .split('\0')
      .flatMap((record) => {
        const tab = record.indexOf('\t');
        const [, type, object] = record.slice(0, tab).split(' ');
        return type === 'blob' && object !== undefined
          ? [{ path: record.slice(tab + 1), object }]
          : [];
      }),
  );
}

function blobs(
  dir: string,
  entries: readonly Entry[],
): Result<ReadonlyMap<string, string>, TreeError> {
  const input = entries.map((entry) => `${entry.object}\n`).join('');
  const read = git(dir, ['cat-file', '--batch'], input);
  if (read.kind !== 'ok') return read;
  const out = read.value;
  const texts = new Map<string, string>();
  let at = 0;
  for (const entry of entries) {
    const end = out.indexOf('\n', at);
    const [, type, size] = out.toString('utf8', at, end).split(' ');
    if (type !== 'blob') return refused(`the object of ${entry.path} is missing from ${dir}`, true);
    const start = end + 1;
    texts.set(entry.path, out.toString('utf8', start, start + Number(size)));
    at = start + Number(size) + 1;
  }
  return ok(texts);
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

function packageOf(file: string, text: string): Result<Package, TreeError> {
  const manifest = settleSync((): unknown => JSON.parse(text));
  if (manifest.kind !== 'ok') return manifest;
  const fields = isRecord(manifest.value) ? manifest.value : {};
  const name = fields['name'];
  return ok({
    folder: path.posix.dirname(file),
    name: typeof name === 'string' ? name : '',
    exports: fields['exports'],
  });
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

const byPrecedence = (a: string, b: string): number => {
  const stars = b.indexOf('*') - a.indexOf('*');
  return stars === 0 ? b.length - a.length : stars;
};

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
    .toSorted(byPrecedence)[0];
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
    .toSorted((a, b) => b.name.length - a.name.length)[0];
}

function resolver(
  packages: readonly Package[],
  sources: ReadonlyMap<string, string>,
  folders: ReadonlySet<string>,
): PinnedTree['resolveSpecifier'] {
  const found = (
    from: string,
    specifier: string,
    file: string | undefined,
  ): Result<string, TreeError> => {
    if (file !== undefined) return ok(file);
    return refused(`${idOf(from, folders)}: no source for '${specifier}'`, false);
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
    if (owner === undefined) return ok(undefined);
    const target = exported(owner.exports, `.${specifier.slice(owner.name.length)}`);
    const file = target === undefined ? undefined : path.posix.join(owner.folder, target);
    return found(from, specifier, file !== undefined && sources.has(file) ? file : undefined);
  };
}

export function readPinnedTree(dir: string, pin: string): Result<PinnedTree, TreeError> {
  const checked = checkCheckout(dir, pin);
  if (checked.kind !== 'ok') return checked;
  const tracked = listed(dir, pin);
  if (tracked.kind !== 'ok') return tracked;
  const entries = tracked.value.filter((entry) => !isVendored(entry.path));
  const manifests = entries.filter((entry) => entry.path.endsWith(MANIFEST));
  const folders = new Set(manifests.map((entry) => path.posix.dirname(entry.path)));
  const wanted = entries.filter((entry) => underSource(entry.path, folders) !== undefined);
  const read = blobs(dir, [...manifests, ...wanted]);
  if (read.kind !== 'ok') return read;
  const texts = read.value;
  const textOf = (file: string): string => texts.get(file) ?? '';
  const packages: Package[] = [];
  for (const entry of manifests) {
    const parsed = packageOf(entry.path, textOf(entry.path));
    if (parsed.kind !== 'ok') return parsed;
    packages.push(parsed.value);
  }
  const sources = new Map(wanted.map((entry) => [entry.path, textOf(entry.path)]));
  const modules = wanted
    .filter((entry) => !isPrivate(entry.path))
    .map((entry) => ({ path: entry.path, id: idOf(entry.path, folders) }));
  return ok({ modules, textOf, resolveSpecifier: resolver(packages, sources, folders) });
}
