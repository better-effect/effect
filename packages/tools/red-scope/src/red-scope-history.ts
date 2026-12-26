import path from 'node:path';
import { ok } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { git } from '@better-effect/tools-io/git';
import type { GateFailure } from './commits.ts';
import { nulPaths } from './frozen-paths.ts';

const TEST_SUBJECT = Object.freeze(/^test(?:\([^)]*\))?!?:/u);
const GREEN_SUBJECT = Object.freeze(
  /^(?:build|chore|ci|docs|feat|fix|perf|refactor|revert|style)(?:\([^)]*\))?!?:/u,
);
const COMMIT_FORMAT = '--format=%H%x09%P%x09%s';
const OWNER_PASS_FILE_NAME = 'project.json';

export interface ChangedLines {
  readonly added: readonly string[];
  readonly deleted: readonly string[];
}

export interface Commit {
  readonly sha: string;
  readonly merge: boolean;
  readonly green: boolean;
}

export interface Ownership {
  readonly greenOnly: ReadonlySet<string>;
  readonly keepers: ReadonlyMap<string, readonly string[]>;
}

export interface OwnerPass {
  readonly file: string;
  readonly keepers: readonly string[];
  readonly line: string;
}

export function changedLines(diff: string): ChangedLines {
  const lines = diff.split('\n');
  const start = lines.findIndex((line) => line.startsWith('@@'));
  const body = start < 0 ? [] : lines.slice(start);
  return {
    added: body.filter((line) => line.startsWith('+')).map((line) => line.slice(1)),
    deleted: body.filter((line) => line.startsWith('-')).map((line) => line.slice(1)),
  };
}

function parseCommits(output: string): readonly Commit[] {
  const commits: Commit[] = [];
  let seenTest = false;
  for (const record of output.split('\0').filter((entry) => entry.trim() !== '')) {
    const [sha = '', parents = '', ...subject] = record.trim().split('\t');
    const title = subject.join('\t');
    const merge = parents.includes(' ');
    const green = !merge && seenTest && GREEN_SUBJECT.test(title);
    if (!merge && TEST_SUBJECT.test(title)) seenTest = true;
    commits.push({ sha, merge, green });
  }
  return commits;
}

export async function branchCommits(
  cwd: string,
  fork: string,
  red: string,
): Promise<Result<readonly Commit[], GateFailure>> {
  const output = await git(cwd, [
    'log',
    '--topo-order',
    '--reverse',
    '-z',
    COMMIT_FORMAT,
    `${fork}..${red}`,
  ]);
  return output.kind === 'ok' ? ok(parseCommits(output.value)) : output;
}

export async function ownershipOf(
  cwd: string,
  commits: readonly Commit[],
): Promise<Result<Ownership, GateFailure>> {
  const touched = new Set<string>();
  const keepers = new Map<string, readonly string[]>();
  for (const commit of commits.filter((entry) => !entry.merge)) {
    const listed = await git(cwd, [
      'diff-tree',
      '--no-commit-id',
      '--name-only',
      '--no-renames',
      '-r',
      '-z',
      commit.sha,
    ]);
    if (listed.kind !== 'ok') return listed;
    for (const file of nulPaths(listed.value)) {
      touched.add(file);
      if (!commit.green) keepers.set(file, [...(keepers.get(file) ?? []), commit.sha]);
    }
  }
  return ok({ greenOnly: new Set([...touched].filter((file) => !keepers.has(file))), keepers });
}

async function isOwnerPassDeletion(
  cwd: string,
  sha: string,
  pass: OwnerPass,
): Promise<Result<boolean, GateFailure>> {
  const output = await git(cwd, ['show', '--format=', '--no-renames', '-U0', sha, '--', pass.file]);
  if (output.kind !== 'ok') return output;
  const { added, deleted } = changedLines(output.value);
  return ok(added.length === 0 && deleted.length === 1 && deleted.join('').includes(pass.line));
}

export async function isOwnerPassFile(
  cwd: string,
  pass: OwnerPass,
): Promise<Result<boolean, GateFailure>> {
  const { file, keepers } = pass;
  if (path.posix.basename(file) !== OWNER_PASS_FILE_NAME || keepers.length === 0) return ok(false);
  for (const sha of keepers) {
    const verdict = await isOwnerPassDeletion(cwd, sha, pass);
    if (verdict.kind !== 'ok' || !verdict.value) return verdict;
  }
  return ok(true);
}
