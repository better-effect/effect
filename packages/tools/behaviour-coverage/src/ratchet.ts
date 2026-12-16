import path from 'node:path';
import { ok } from '@better-effect/kernel';
import type { EntryKind } from '@better-effect/tools-io';
import { entryKind, git, parseJson, pathExists, readText, realPath } from '@better-effect/tools-io';
import {
  allowedId,
  discoverSpecFiles,
  failed,
  fromIo,
  isRowsFile,
  listFrom,
  packageOfRows,
  ROWS_SUFFIX,
  scanTitleIds,
  SPEC_SUFFIX,
  TEST_FOLDER,
} from './files.ts';
import type { Options, Paths, Step } from './files.ts';
import { computeCoverage, parseRows } from './ledger.ts';
import type { CoverageInput, LedgerRow } from './ledger.ts';

const SHOWN_HASH_LENGTH = 12;
const REGULAR_FILE_MODES: readonly string[] = Object.freeze(['100644', '100755']);
const SYMBOLIC_LINK_MODE = '120000';
const GIT_LINE_END: Readonly<RegExp> = Object.freeze(/\n$/);

interface Base {
  readonly top: string;
  readonly sha: string;
}

interface TreeRecord {
  readonly mode: string;
  readonly oid: string;
  readonly path: string;
}

interface TreePaths {
  readonly rows: string;
  readonly allow: string;
  readonly packagesRoot: string;
}

interface Inside {
  readonly root: string;
  readonly treePath: string;
}

type FileText = readonly [string, string];

type Side = Omit<CoverageInput, 'enforced'>;

export interface Comparison {
  readonly errors: readonly string[];
  readonly closing: string;
}

export type Ratchet = (head: Omit<Side, 'specIds'>) => Step<Comparison>;

function runGit(cwd: string, args: readonly string[], input?: string): Step<Buffer> {
  return fromIo(git(cwd, args, input));
}

function realPathOf(target: string): Step<string> {
  return fromIo(realPath(target));
}

function isLinkAt(target: string): Step<boolean> {
  const kind = fromIo(entryKind(target));
  return kind.kind === 'ok' ? ok(kind.value === 'link') : kind;
}

function kindOf(target: string): Step<EntryKind> {
  return fromIo(entryKind(target));
}

function readTextFile(file: string): Step<string> {
  return fromIo(readText(file));
}

function complaintOf(message: string): string {
  const [, ...complaint] = message.split('\n');
  return complaint.join('\n').trim();
}

function mergeBase(cwd: string, ref: string): Step<string> {
  const found = runGit(cwd, ['merge-base', '--end-of-options', ref, 'HEAD']);
  if (found.kind === 'ok') return ok(found.value.toString('utf8').trim());
  if (found.kind !== 'failure') return found;
  const problem = `--base ${ref}: no merge base with HEAD; fetch the ref first (git fetch origin main)`;
  return failed([problem, complaintOf(found.error.message)].join('\n').trim());
}

function treeRecords(output: string): readonly TreeRecord[] {
  return output
    .split('\0')
    .filter((record) => record !== '')
    .map((record) => {
      const tab = record.indexOf('\t');
      const [mode = '', , oid = ''] = record.slice(0, tab).split(' ');
      return { mode, oid, path: record.slice(tab + 1) };
    });
}

function listTree(base: Base, args: readonly string[]): Step<readonly TreeRecord[]> {
  const listed = runGit(base.top, ['ls-tree', '-z', base.sha, ...args]);
  return listed.kind === 'ok' ? ok(treeRecords(listed.value.toString('utf8'))) : listed;
}

function treeEntry(base: Base, treePath: string): Step<TreeRecord | undefined> {
  const listed = listTree(base, ['--', treePath]);
  return listed.kind === 'ok'
    ? ok(listed.value.find((record) => record.path === treePath))
    : listed;
}

function treeListing(base: Base, folder: string, recursive: boolean): Step<readonly TreeRecord[]> {
  const prefix = folder === '' ? '' : `${folder}/`;
  const pathspec = prefix === '' ? [] : ['--', prefix];
  const listed = listTree(base, [...(recursive ? ['-r'] : []), ...pathspec]);
  if (listed.kind !== 'ok') return listed;
  return ok(
    listed.value
      .filter((record) => REGULAR_FILE_MODES.includes(record.mode))
      .map((record) => ({ ...record, path: record.path.slice(prefix.length) })),
  );
}

function readBlobs(base: Base, records: readonly TreeRecord[]): Step<readonly FileText[]> {
  const request = records.map((record) => `${record.oid}\n`).join('');
  const batch = runGit(base.top, ['cat-file', '--batch'], request);
  if (batch.kind !== 'ok') return batch;
  const output = batch.value;
  const blobs: FileText[] = [];
  let at = 0;
  for (const record of records) {
    const end = output.indexOf('\n', at);
    const [, type, size] = output.toString('utf8', at, end).split(' ');
    if (type !== 'blob') return failed(`git cat-file: ${record.path} is no file at the base`);
    at = end + 1 + Number(size) + 1;
    blobs.push([record.path, output.toString('utf8', end + 1, at - 1)]);
  }
  return ok(blobs);
}

function ancestorsOf(target: string): readonly string[] {
  const parent = path.dirname(target);
  return parent === target ? [target] : [...ancestorsOf(parent), target];
}

function insideRepository(top: string, target: string): Step<Inside | undefined> {
  const real = realPathOf(top);
  if (real.kind !== 'ok') return real;
  for (const dir of ancestorsOf(target)) {
    const there = pathExists(dir);
    if (there.kind !== 'ok' || !there.value) continue;
    const resolved = realPathOf(dir);
    if (resolved.kind !== 'ok') return resolved;
    if (resolved.value === real.value) {
      return ok({ root: dir, treePath: path.relative(dir, target).split(path.sep).join('/') });
    }
  }
  return ok(undefined);
}

function prefixesOf(treePath: string): readonly string[] {
  const parts = treePath === '' ? [] : treePath.split('/');
  return parts.map((_part, index) => parts.slice(0, index + 1).join('/'));
}

function linkOnPath(base: Base, inside: Inside): Step<string | undefined> {
  for (const component of prefixesOf(inside.treePath)) {
    const linked = isLinkAt(path.join(inside.root, component));
    if (linked.kind !== 'ok') return linked;
    if (linked.value) return ok(`${component} (in the working tree)`);
    const entry = treeEntry(base, component);
    if (entry.kind !== 'ok') return entry;
    if (entry.value?.mode === SYMBOLIC_LINK_MODE) return ok(`${component} (at the base)`);
  }
  return ok(undefined);
}

function ratchetPath(base: Base, paths: Paths, option: string, value: string): Step<string> {
  const inside = insideRepository(base.top, paths.resolve(value));
  if (inside.kind !== 'ok') return inside;
  if (inside.value === undefined) {
    return failed(`--base: ${option} ${value} is outside the repository; it has no base version`);
  }
  const link = linkOnPath(base, inside.value);
  if (link.kind !== 'ok') return link;
  if (link.value !== undefined) {
    return failed(
      `--base: ${option} ${value} goes through the symbolic link ${link.value}; ratchet paths must be real paths inside the repository`,
    );
  }
  return ok(inside.value.treePath);
}

function titleIds(files: readonly FileText[]): ReadonlySet<string> {
  return new Set(files.flatMap(([file, text]) => scanTitleIds(text, file)));
}

function isSpecPath(file: string): boolean {
  const [, folder, ...rest] = file.split('/');
  return folder === TEST_FOLDER && rest.length > 0 && file.endsWith(SPEC_SUFFIX);
}

function baseRows(base: Base, folder: string): Step<Side['rowsByPackage']> {
  const listed = treeListing(base, folder, false);
  if (listed.kind !== 'ok') return listed;
  const blobs = readBlobs(
    base,
    listed.value.filter((record) => isRowsFile(record.path)),
  );
  if (blobs.kind !== 'ok') return blobs;
  const shown = base.sha.slice(0, SHOWN_HASH_LENGTH);
  const rowsByPackage = new Map<string, readonly LedgerRow[]>();
  for (const [name, text] of blobs.value) {
    const rows = parseRows(text, `${shown}:${path.posix.join(folder, name)}`);
    if (rows.kind !== 'ok') return rows;
    rowsByPackage.set(packageOfRows(name), rows.value);
  }
  return ok(rowsByPackage);
}

function baseAllowed(base: Base, file: string): Step<ReadonlySet<string>> {
  const entry = treeEntry(base, file);
  if (entry.kind !== 'ok') return entry;
  const found = entry.value;
  const records = found !== undefined && REGULAR_FILE_MODES.includes(found.mode) ? [found] : [];
  const blobs = readBlobs(base, records);
  if (blobs.kind !== 'ok') return blobs;
  const source = `${base.sha.slice(0, SHOWN_HASH_LENGTH)}:${file}`;
  const allowed = new Set<string>();
  for (const [, text] of blobs.value) {
    const data = fromIo(parseJson(text));
    if (data.kind !== 'ok') return data;
    const ids = listFrom(data.value, source, 'rows', allowedId);
    if (ids.kind !== 'ok') return ids;
    for (const id of ids.value) allowed.add(id);
  }
  return ok(allowed);
}

function baseSide(base: Base, tree: TreePaths): Step<Side> {
  const listed = treeListing(base, tree.packagesRoot, true);
  if (listed.kind !== 'ok') return listed;
  const specs = listed.value.filter((record) => isSpecPath(record.path));
  const rows = baseRows(base, tree.rows);
  if (rows.kind !== 'ok') return rows;
  const allowed = baseAllowed(base, tree.allow);
  if (allowed.kind !== 'ok') return allowed;
  const blobs = readBlobs(base, specs);
  if (blobs.kind !== 'ok') return blobs;
  return ok({ rowsByPackage: rows.value, allowed: allowed.value, specIds: titleIds(blobs.value) });
}

function pendingRows(side: Side): ReadonlyMap<string, readonly string[]> {
  const coverage = computeCoverage({ ...side, enforced: new Set<string>() });
  return new Map(coverage.map((item) => [item.name, item.uncovered]));
}

function ratchetErrors(ref: string, base: Side, head: Side): readonly string[] {
  const now = pendingRows(head);
  return [...pendingRows(base)].flatMap(([name, before]) => {
    const after = now.get(name);
    if (after === undefined) return [`${name}: rows file of the base is missing`];
    if (after.length <= before.length) return [];
    const risen = after.filter((id) => !before.includes(id)).join(', ');
    return [
      `${name}: pending spec rows rose from ${String(before.length)} to ${String(after.length)} since ${ref}; add a test titled [B-<id>] for: ${risen}`,
    ];
  });
}

function workingRows(
  rowsDir: string,
  rowsByPackage: Side['rowsByPackage'],
): Step<Side['rowsByPackage']> {
  const kept = new Map<string, readonly LedgerRow[]>();
  for (const [name, rows] of rowsByPackage) {
    const kind = kindOf(path.join(rowsDir, `${name}${ROWS_SUFFIX}`));
    if (kind.kind !== 'ok') return kind;
    if (kind.value === 'file') kept.set(name, rows);
  }
  return ok(kept);
}

function workingSpecs(packagesRoot: string): Step<readonly FileText[]> {
  const files = discoverSpecFiles(packagesRoot);
  if (files.kind !== 'ok') return files;
  const specs: FileText[] = [];
  for (const file of files.value) {
    const [name = ''] = path.relative(packagesRoot, file).split(path.sep);
    const folder = kindOf(path.join(packagesRoot, name, TEST_FOLDER));
    if (folder.kind !== 'ok') return folder;
    if (folder.value !== 'directory') continue;
    const text = readTextFile(file);
    if (text.kind !== 'ok') return text;
    specs.push([file, text.value]);
  }
  return ok(specs);
}

function workingSide(options: Options, paths: Paths, found: Omit<Side, 'specIds'>): Step<Side> {
  const rows = workingRows(paths.resolve(options.rows), found.rowsByPackage);
  if (rows.kind !== 'ok') return rows;
  const specs = workingSpecs(paths.resolve(options.packagesRoot));
  if (specs.kind !== 'ok') return specs;
  return ok({ rowsByPackage: rows.value, allowed: found.allowed, specIds: titleIds(specs.value) });
}

function treePathsOf(base: Base, options: Options, paths: Paths): Step<TreePaths> {
  const rows = ratchetPath(base, paths, '--rows', options.rows);
  if (rows.kind !== 'ok') return rows;
  const allow = ratchetPath(base, paths, '--allow', options.allow);
  if (allow.kind !== 'ok') return allow;
  const packagesRoot = ratchetPath(base, paths, '--packages-root', options.packagesRoot);
  if (packagesRoot.kind !== 'ok') return packagesRoot;
  return ok({ rows: rows.value, allow: allow.value, packagesRoot: packagesRoot.value });
}

export function openRatchet(ref: string, options: Options, paths: Paths): Step<Ratchet> {
  const sha = mergeBase(paths.cwd, ref);
  if (sha.kind !== 'ok') return sha;
  const shown = runGit(paths.cwd, ['rev-parse', '--show-toplevel']);
  if (shown.kind !== 'ok') return shown;
  const base: Base = {
    top: shown.value.toString('utf8').replace(GIT_LINE_END, ''),
    sha: sha.value,
  };
  const tree = treePathsOf(base, options, paths);
  if (tree.kind !== 'ok') return tree;
  return ok((head) => {
    const before = baseSide(base, tree.value);
    if (before.kind !== 'ok') return before;
    const after = workingSide(options, paths, head);
    if (after.kind !== 'ok') return after;
    return ok({
      errors: ratchetErrors(ref, before.value, after.value),
      closing: `ratchet: compared with ${ref} at ${sha.value.slice(0, SHOWN_HASH_LENGTH)}`,
    });
  });
}
