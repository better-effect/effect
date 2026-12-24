import { causeOf, err, ok, op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import {
  listEntries,
  makeDirectory,
  pathExists,
  readBytes,
  removePath,
  writeFile,
} from '@better-effect/tools-io';
import path from 'node:path';
import { CHANGELOG, CHANGESET_DIR, MANIFEST } from './constants.ts';
import type { ReleaseTree } from './constants.ts';
import { ReleaseVersionError } from './errors.ts';
import type { Step } from './errors.ts';
import { packageFolders } from './manifests.ts';

export interface Snapshot {
  readonly directories: readonly string[];
  readonly files: ReadonlyMap<string, Buffer | undefined>;
}

interface Tree {
  readonly directories: readonly string[];
  readonly files: readonly string[];
}

function listTree(root: string, folder: string): Step<Tree> {
  const there = pathExists(path.join(root, folder));
  if (there.kind !== 'ok' || !there.value) return ok({ directories: [], files: [] });
  const entries = listEntries(path.join(root, folder));
  if (entries.kind !== 'ok') return entries;
  const directories = [folder];
  const files: string[] = [];
  for (const entry of entries.value) {
    const child = `${folder}/${entry.name}`;
    if (entry.kind !== 'directory') {
      files.push(child);
      continue;
    }
    const inner = listTree(root, child);
    if (inner.kind !== 'ok') return inner;
    directories.push(...inner.value.directories);
    files.push(...inner.value.files);
  }
  return ok({ directories, files });
}

export function takeSnapshot(tree: ReleaseTree): Step<Snapshot> {
  const { root } = tree;
  const changesets = listTree(root, CHANGESET_DIR);
  if (changesets.kind !== 'ok') return changesets;
  const folders = packageFolders(tree);
  if (folders.kind !== 'ok') return folders;
  const packageFiles = folders.value.flatMap((folder) => [
    `${folder}/${MANIFEST}`,
    `${folder}/${CHANGELOG}`,
  ]);
  const paths = [
    ...changesets.value.files,
    ...packageFiles,
    ...tree.sites.map((site) => site.file),
  ];
  const files = new Map<string, Buffer | undefined>();
  for (const file of paths) {
    const bytes = readBytesIfPresent(path.join(root, file));
    if (bytes.kind !== 'ok') return bytes;
    files.set(file, bytes.value);
  }
  return ok({ directories: changesets.value.directories, files });
}

function readBytesIfPresent(full: string): Step<Buffer | undefined> {
  const there = pathExists(full);
  return there.kind === 'ok' && there.value ? readBytes(full) : ok(undefined);
}

function restoreFile(full: string, bytes: Buffer | undefined): Step<void> {
  if (bytes === undefined) return removePath(full);
  const there = pathExists(full);
  if (there.kind === 'ok' && there.value) {
    const current = readBytes(full);
    if (current.kind !== 'ok') return current;
    if (current.value.equals(bytes)) return ok(undefined);
  }
  return writeFile(full, bytes);
}

export function restore(root: string, snapshot: Snapshot): readonly Error[] {
  const failures: Error[] = [];
  const attempt = (target: string, step: () => Step<unknown>): void => {
    const outcome = step();
    if (outcome.kind === 'ok') return;
    const thrown = causeOf(outcome);
    failures.push(
      new ReleaseVersionError({ message: `${target}: ${errorMessage(thrown)}`, cause: thrown }),
    );
  };
  attempt(CHANGESET_DIR, () => {
    const now = listTree(root, CHANGESET_DIR);
    if (now.kind !== 'ok') return now;
    const created = [
      ...now.value.files.filter((file) => !snapshot.files.has(file)),
      ...now.value.directories
        .filter((folder) => !snapshot.directories.includes(folder))
        .toReversed(),
    ];
    for (const entry of created) attempt(entry, () => removePath(path.join(root, entry), true));
    return ok(undefined);
  });
  for (const folder of snapshot.directories) {
    attempt(folder, () => makeDirectory(path.join(root, folder)));
  }
  for (const [file, bytes] of snapshot.files) {
    attempt(file, () => restoreFile(path.join(root, file), bytes));
  }
  return failures;
}

export function restoringOnFailure<A>(tree: ReleaseTree, write: () => Step<A>): Step<A> {
  const snapshot = takeSnapshot(tree);
  if (snapshot.kind !== 'ok') return snapshot;
  return restoredAfter(tree, snapshot.value, write());
}

export const restoringOnFailureOf = <A>(tree: ReleaseTree, write: Op<Step<A>>): Op<Step<A>> =>
  op('restoringOnFailure')(async (ctx) => {
    const snapshot = takeSnapshot(tree);
    if (snapshot.kind !== 'ok') return snapshot;
    return restoredAfter(tree, snapshot.value, await ctx.use(write));
  });

function restoredAfter<A>(tree: ReleaseTree, snapshot: Snapshot, done: Step<A>): Step<A> {
  if (done.kind === 'ok') return done;
  const failures = restore(tree.root, snapshot);
  if (failures.length === 0) return done;
  const thrown = causeOf(done);
  const failed = failures.map((failure) => failure.message).join('; ');
  return err(
    new AggregateError(
      [thrown, ...failures],
      `the tree is NOT fully restored, check ${failed}. The run failed with: ${errorMessage(thrown)}`,
      { cause: thrown },
    ),
  );
}
