import path from 'node:path';
import { ok } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { git } from '@better-effect/tools-io/git';
import { nulPaths } from './frozen-diff.ts';
import type { GateFailure } from './frozen-history.ts';

const TEST_SUBJECT = /^test(?:\([^)]*\))?!?:/u;
const GREEN_SUBJECT =
  /^(?:build|chore|ci|docs|feat|fix|perf|refactor|revert|style)(?:\([^)]*\))?!?:/u;
const COMMIT_FORMAT = '--format=%H%x09%P%x09%s';
const OWNER_PASS_FILE_NAME = 'project.json';
const OWNER_PASS_LINE = 'tools/scripts/run-rslint.ts';

export interface ChangedLines {
  readonly added: readonly string[];
  readonly deleted: readonly string[];
}

export interface Commit {
  readonly sha: string;
  readonly merge: boolean;
  readonly green: boolean;
  readonly implementation: boolean;
}

export interface Ownership {
  readonly greenOnly: ReadonlySet<string>;
  readonly keepers: ReadonlyMap<string, readonly string[]>;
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
    const implementation = !merge && GREEN_SUBJECT.test(title);
    const green = seenTest && implementation;
    if (!merge && TEST_SUBJECT.test(title)) seenTest = true;
    commits.push({ sha, merge, green, implementation });
  }
  return commits;
}

export function withoutRedPhase(commits: readonly Commit[]): readonly Commit[] {
  return commits.map(({ sha, merge, implementation }) => ({
    sha,
    merge,
    green: implementation,
    implementation,
  }));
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
  file: string,
): Promise<Result<boolean, GateFailure>> {
  const output = await git(cwd, ['show', '--format=', '--no-renames', '-U0', sha, '--', file]);
  if (output.kind !== 'ok') return output;
  const { added, deleted } = changedLines(output.value);
  return ok(
    added.length === 0 && deleted.length === 1 && deleted.join('').includes(OWNER_PASS_LINE),
  );
}

export async function isOwnerPassFile(
  cwd: string,
  file: string,
  keepers: readonly string[],
): Promise<Result<boolean, GateFailure>> {
  if (path.posix.basename(file) !== OWNER_PASS_FILE_NAME || keepers.length === 0) return ok(false);
  for (const sha of keepers) {
    const verdict = await isOwnerPassDeletion(cwd, sha, file);
    if (verdict.kind !== 'ok' || !verdict.value) return verdict;
  }
  return ok(true);
}
