import { nodesOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { bare, importOf, memberName, textOf } from './user-sources.ts';
import type { FileReading } from './user-sources.ts';

export interface PathArguments {
  readonly call: string;
  readonly paths: readonly NodeRecord[];
}

const ROOT_MODULES: ReadonlySet<string> = new Set(['node:fs', 'fs']);

const FS_MODULES: ReadonlySet<string> = new Set([
  ...ROOT_MODULES,
  'node:fs/promises',
  'fs/promises',
]);

const PROMISES = 'promises';

const SYNC_SUFFIX = 'Sync';

const NATIVE = 'native';

const NATIVE_OWNERS: ReadonlySet<string> = new Set(['realpath', 'realpathSync']);

const ONE_PATH: readonly string[] = Object.freeze([
  'access',
  'appendFile',
  'chmod',
  'chown',
  'createReadStream',
  'createWriteStream',
  'exists',
  'lchmod',
  'lchown',
  'lstat',
  'lutimes',
  'mkdir',
  'mkdtemp',
  'mkdtempDisposable',
  'open',
  'openAsBlob',
  'opendir',
  'readdir',
  'readFile',
  'readlink',
  'realpath',
  'rm',
  'rmdir',
  'stat',
  'statfs',
  'truncate',
  'unlink',
  'unwatchFile',
  'utimes',
  'watch',
  'watchFile',
  'writeFile',
]);

const TWO_PATHS: readonly string[] = Object.freeze(['copyFile', 'cp', 'link', 'rename', 'symlink']);

const PATH_COUNTS: ReadonlyMap<string, number> = new Map([
  ...ONE_PATH.map((name): [string, number] => [name, 1]),
  ...TWO_PATHS.map((name): [string, number] => [name, 2]),
]);

function pathCountOf(name: string): number | undefined {
  const base = name.endsWith(SYNC_SUFFIX) ? name.slice(0, -SYNC_SUFFIX.length) : name;
  return PATH_COUNTS.get(base);
}

interface Chain {
  readonly root: NodeRecord | undefined;
  readonly names: readonly (string | undefined)[];
}

function chainOf(callee: NodeRecord): Chain {
  const names: (string | undefined)[] = [];
  let current: NodeRecord | undefined = callee;
  while (current?.['type'] === 'MemberExpression') {
    names.unshift(memberName(current));
    current = bare(current['object']);
  }
  return { root: current, names };
}

function membersAfter(source: string, imported: string, names: Chain['names']): Chain['names'] {
  if (imported === PROMISES) return ROOT_MODULES.has(source) ? names : [];
  if (imported !== 'default' && imported !== '*') return [];
  return ROOT_MODULES.has(source) && names[0] === PROMISES ? names.slice(1) : names;
}

function memberFunctionOf(
  source: string,
  imported: string,
  names: Chain['names'],
): string | undefined {
  if (names.length === 0) return imported;
  const members = membersAfter(source, imported, names);
  return members.length === 1 ? members[0] : undefined;
}

function functionNameOf(reading: FileReading, callee: NodeRecord): string | undefined {
  const { root, names } = chainOf(callee);
  const entry = importOf(reading, root);
  if (entry === undefined || !FS_MODULES.has(entry.source)) return undefined;
  const isNative = names.at(-1) === NATIVE;
  const owner = isNative ? names.slice(0, -1) : names;
  const name = memberFunctionOf(entry.source, entry.imported, owner);
  return isNative && !NATIVE_OWNERS.has(name ?? '') ? undefined : name;
}

function leadingPaths(call: NodeRecord, count: number): readonly NodeRecord[] {
  const paths = nodesOf(call['arguments']).slice(0, count);
  const spread = paths.findIndex((path) => path['type'] === 'SpreadElement');
  return spread < 0 ? paths : paths.slice(0, spread);
}

export function pathArgumentsOf(reading: FileReading, call: NodeRecord): PathArguments | undefined {
  const callee = bare(call['callee']);
  if (callee === undefined) return undefined;
  const name = functionNameOf(reading, callee);
  const count = name === undefined ? undefined : pathCountOf(name);
  return count === undefined
    ? undefined
    : { call: textOf(reading, callee), paths: leadingPaths(call, count) };
}
