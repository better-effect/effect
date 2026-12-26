import { err, NamedError, ok } from '@better-effect/core';
import type { Err, Result } from '@better-effect/core';
import { git } from '@better-effect/tools-io/git';
import type { GitError } from '@better-effect/tools-io/git';

export const FROZEN_PATTERNS: readonly RegExp[] = [
  /(^|\/)(fixtures|fixture|__snapshots__)\//,
  /(^|\/)(?<!^packages\/)test\//,
  /\.spec\.ts$/,
  /\.feature\.md$/,
  /^tools\/lint-fixtures\//,
];

export const LEGACY_FEATURE_FILES = /^ai-plans\/bdd\/.+\.feature\.md$/u;

export class RawDiffError extends NamedError('RawDiffError')<{ readonly message: string }> {}

export interface DiffRecord {
  readonly status: string;
  readonly sourceMode: string;
  readonly targetMode: string;
  readonly sourceId: string;
  readonly targetId: string;
  readonly paths: readonly string[];
}

export interface Endpoint {
  readonly path: string;
  readonly key: string;
}

export interface DiffEndpoints {
  readonly listed: readonly string[];
  readonly removed: readonly Endpoint[];
  readonly added: readonly Endpoint[];
}

export type DiffFailure = GitError | RawDiffError;

const RAW_HEADER_FIELDS = 5;
const UNREADABLE_RECORD = 'unreadable raw diff record';
const ZERO_ID = /^0+$/u;

export function isFrozenPath(filePath: string): boolean {
  if (LEGACY_FEATURE_FILES.test(filePath)) {
    return false;
  }
  return FROZEN_PATTERNS.some((pattern) => pattern.test(filePath));
}

export function nulPaths(output: string): readonly string[] {
  return output.split('\0').filter((file) => file !== '');
}

const unreadable = (header: string): Err<RawDiffError> =>
  err(new RawDiffError({ message: `${UNREADABLE_RECORD}: ${header}` }));

function rawHeader(header: string): readonly string[] {
  const fields = header.startsWith(':') ? header.slice(1).split(' ') : [];
  return fields.length < RAW_HEADER_FIELDS ? [] : fields;
}

function recordAt(tokens: readonly string[], index: number): DiffRecord | undefined {
  const [sourceMode = '', targetMode = '', sourceId = '', targetId = '', status = ''] = rawHeader(
    String(tokens[index]),
  );
  const count = status.startsWith('R') || status.startsWith('C') ? 2 : 1;
  const paths = tokens.slice(index + 1, index + 1 + count);
  if (status === '' || paths.length !== count) return undefined;
  return { status, sourceMode, targetMode, sourceId, targetId, paths };
}

export function parseRawDiff(output: string): Result<readonly DiffRecord[], RawDiffError> {
  const tokens = nulPaths(output);
  const records: DiffRecord[] = [];
  let index = 0;
  while (index < tokens.length) {
    const record = recordAt(tokens, index);
    if (record === undefined) return unreadable(String(tokens[index]));
    records.push(record);
    index += 1 + record.paths.length;
  }
  return ok(records);
}

function endpointOf(record: DiffRecord): {
  readonly removed?: Endpoint;
  readonly added?: Endpoint;
} {
  const [file = ''] = record.paths;
  if (!isFrozenPath(file)) return {};
  if (record.status === 'D' && !ZERO_ID.test(record.sourceId)) {
    return { removed: { path: file, key: `${record.sourceMode} ${record.sourceId}` } };
  }
  if (record.status === 'A' && !ZERO_ID.test(record.targetId)) {
    return { added: { path: file, key: `${record.targetMode} ${record.targetId}` } };
  }
  return {};
}

function endpointsOf(records: readonly DiffRecord[]): DiffEndpoints {
  const listed: string[] = [];
  const removed: Endpoint[] = [];
  const added: Endpoint[] = [];
  for (const record of records) {
    const endpoint = endpointOf(record);
    if (endpoint.removed !== undefined) removed.push(endpoint.removed);
    else if (endpoint.added !== undefined) added.push(endpoint.added);
    else listed.push(...record.paths);
  }
  return { listed, removed, added };
}

export async function changedPaths(
  cwd: string,
  revisions: readonly string[],
): Promise<Result<readonly string[], GitError>> {
  const output = await git(cwd, ['diff', '-z', '--name-only', '--no-renames', ...revisions, '--']);
  return output.kind === 'ok' ? ok(nulPaths(output.value)) : output;
}

export async function untrackedPaths(cwd: string): Promise<Result<readonly string[], GitError>> {
  const output = await git(cwd, ['ls-files', '-z', '--others', '--exclude-standard']);
  return output.kind === 'ok' ? ok(nulPaths(output.value)) : output;
}

export async function outstandingPaths(cwd: string): Promise<Result<Set<string>, GitError>> {
  const staged = await changedPaths(cwd, ['--cached']);
  if (staged.kind !== 'ok') return staged;
  const unstaged = await changedPaths(cwd, []);
  if (unstaged.kind !== 'ok') return unstaged;
  const untracked = await untrackedPaths(cwd);
  if (untracked.kind !== 'ok') return untracked;
  return ok(new Set([...staged.value, ...unstaged.value, ...untracked.value]));
}

export async function readDiffEndpoints(
  cwd: string,
  revisions: readonly string[],
): Promise<Result<DiffEndpoints, DiffFailure>> {
  const output = await git(cwd, [
    'diff',
    '-z',
    '--raw',
    '--no-abbrev',
    '--no-renames',
    ...revisions,
    '--',
  ]);
  if (output.kind !== 'ok') return output;
  const records = parseRawDiff(output.value);
  return records.kind === 'ok' ? ok(endpointsOf(records.value)) : records;
}

export async function listDiffEndpoints(options: {
  readonly cwd: string;
  readonly sha: string;
  readonly committed: boolean;
}): Promise<Result<DiffEndpoints, DiffFailure>> {
  const { cwd, sha, committed } = options;
  if (committed) return readDiffEndpoints(cwd, [sha, 'HEAD']);
  const endpoints = await readDiffEndpoints(cwd, [sha]);
  if (endpoints.kind !== 'ok') return endpoints;
  const untracked = await untrackedPaths(cwd);
  if (untracked.kind !== 'ok') return untracked;
  return ok({ ...endpoints.value, listed: [...endpoints.value.listed, ...untracked.value] });
}

function groupByKey(endpoints: readonly Endpoint[]): ReadonlyMap<string, readonly string[]> {
  const groups = new Map<string, string[]>();
  for (const { path: file, key } of endpoints) {
    groups.set(key, [...(groups.get(key) ?? []), file].toSorted());
  }
  return groups;
}

export function unpairedPaths(
  removed: readonly Endpoint[],
  added: readonly Endpoint[],
): readonly string[] {
  const removedGroups = groupByKey(removed);
  const addedGroups = groupByKey(added);
  const keys = new Set([...removedGroups.keys(), ...addedGroups.keys()]);
  return [...keys].flatMap((key) => {
    const gone = removedGroups.get(key) ?? [];
    const came = addedGroups.get(key) ?? [];
    const paired = Math.min(gone.length, came.length);
    return [...gone.slice(paired), ...came.slice(paired)];
  });
}

export function filterEndpoints(
  endpoints: DiffEndpoints,
  keep: (file: string) => boolean,
): DiffEndpoints {
  return {
    listed: endpoints.listed.filter(keep),
    removed: endpoints.removed.filter((endpoint) => keep(endpoint.path)),
    added: endpoints.added.filter((endpoint) => keep(endpoint.path)),
  };
}

export function frozenChanges(endpoints: DiffEndpoints): readonly string[] {
  const listed = endpoints.listed.filter(isFrozenPath);
  const unpaired = unpairedPaths(endpoints.removed, endpoints.added);
  return [...new Set([...listed, ...unpaired])].toSorted();
}

export function frozenFiles(endpoints: DiffEndpoints): readonly string[] {
  const files = [
    ...endpoints.listed,
    ...endpoints.removed.map((endpoint) => endpoint.path),
    ...endpoints.added.map((endpoint) => endpoint.path),
  ];
  return [...new Set(files.filter(isFrozenPath))];
}
