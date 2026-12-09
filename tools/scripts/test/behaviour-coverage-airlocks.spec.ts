import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Result } from '@better-effect/core';
import { afterEach, describe, expect, it, rs } from '@rstest/core';
import {
  kindOf,
  listEntries,
  parseJsonText,
  readTextFile,
  realPathOf,
  runGit,
} from '../../../packages/tools/behaviour-coverage/src/airlocks/behaviour-coverage-io.ts';
import { BehaviourCoverageError } from '../../../packages/tools/behaviour-coverage/src/errors.ts';
import { messageOf, valueOf } from './support/api-map-results.ts';
import { fixtureGit, isolatedGitEnvironment } from './support/isolated-git.ts';

const roots: string[] = [];

function treeWith(files: Readonly<Record<string, string>>): string {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'coverage-door-')));
  roots.push(root);
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  return root;
}

function initRepo(root: string): void {
  fixtureGit(root, ['init', '--quiet'], isolatedGitEnvironment(root));
}

async function topOf(root: string): Promise<string> {
  const shown = valueOf(await runGit(root, ['rev-parse', '--show-toplevel']));
  return shown.toString('utf8').trim();
}

function expectDoorFailure<A>(result: Result<A, BehaviourCoverageError>, raw: string): void {
  const error = result.kind === 'failure' ? result.error : undefined;
  expect(error).toBeInstanceOf(BehaviourCoverageError);
  expect(messageOf(result)).toContain(raw);
}

afterEach(() => {
  rs.unstubAllEnvs();
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe('behaviour-coverage door', () => {
  it('[BCIO-01] a file is read as text (valid)', async () => {
    const root = treeWith({ 'rows.jsonl': 'one line\n' });
    expect(valueOf(await readTextFile(path.join(root, 'rows.jsonl')))).toBe('one line\n');
  });

  it('[BCIO-02] a missing file and a folder are failures with the system code (invalid)', async () => {
    const root = treeWith({});
    expectDoorFailure(await readTextFile(path.join(root, 'absent')), 'ENOENT');
    expectDoorFailure(await readTextFile(root), 'EISDIR');
  });

  it('[BCIO-03] valid JSON text is parsed (valid)', async () => {
    expect(valueOf(await parseJsonText('{"packages":["core"]}'))).toStrictEqual({
      packages: ['core'],
    });
  });

  it('[BCIO-04] broken JSON text is a failure that mentions JSON (invalid)', async () => {
    expectDoorFailure(await parseJsonText('{ not json'), 'JSON');
  });

  it('[BCIO-05] a folder lists names with kinds, a missing folder lists nothing and a file fails (exceptional)', async () => {
    const root = treeWith({ 'a.txt': '', 'inner/b.txt': '' });
    const listed = valueOf(await listEntries(root));
    expect(listed.toSorted((left, right) => left.name.localeCompare(right.name))).toStrictEqual([
      { name: 'a.txt', kind: 'file' },
      { name: 'inner', kind: 'directory' },
    ]);
    expect(valueOf(await listEntries(path.join(root, 'absent')))).toStrictEqual([]);
    expectDoorFailure(await listEntries(path.join(root, 'a.txt')), 'ENOTDIR');
  });

  it('[BCIO-06] a link is not followed and a path below a file is missing (exceptional)', async () => {
    const root = treeWith({ 'a.txt': '' });
    symlinkSync(path.join(root, 'nowhere'), path.join(root, 'dangling'));
    const kinds = await Promise.all(
      ['a.txt', 'dangling', 'absent', 'a.txt/x'].map(async (name) =>
        valueOf(await kindOf(path.join(root, name))),
      ),
    );
    expect(kinds).toStrictEqual(['file', 'link', 'missing', 'missing']);
    expectDoorFailure(await kindOf(path.join(root, 'x'.repeat(300))), 'ENAMETOOLONG');
  });

  it('[BCIO-07] git output comes back as bytes (valid)', async () => {
    const root = treeWith({});
    initRepo(root);
    expect(await topOf(root)).toBe(root);
  });

  it('[BCIO-08] a bad ref fails with the git message and an inherited GIT_DIR is not used (exceptional)', async () => {
    const root = treeWith({});
    initRepo(root);
    rs.stubEnv('GIT_DIR', path.join(root, 'elsewhere'));
    expect(await topOf(root)).toBe(root);
    expectDoorFailure(await runGit(root, ['rev-parse', '--verify', 'no-such-ref']), 'fatal:');
  });

  it('[BCIO-09] a link resolves to its target and a missing path is a failure (exceptional)', async () => {
    const root = treeWith({ 'a.txt': '' });
    symlinkSync(path.join(root, 'a.txt'), path.join(root, 'to-a'));
    expect(valueOf(await realPathOf(path.join(root, 'to-a')))).toBe(path.join(root, 'a.txt'));
    expectDoorFailure(await realPathOf(path.join(root, 'absent')), 'ENOENT');
  });
});
