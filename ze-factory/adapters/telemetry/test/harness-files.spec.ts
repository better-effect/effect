import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { nestedFiles, realPath } from '../src/airlocks/harness-files.ts';

const homes: string[] = [];

function root(): string {
  const made = mkdtempSync(path.join(tmpdir(), 'harness-files.'));
  homes.push(made);
  return made;
}

function session(base: string, project: string, name: string, file: boolean, mtime: number): void {
  const folder = path.join(base, project, name);
  mkdirSync(folder, { recursive: true });
  if (!file) return;
  const target = path.join(folder, 'updates.jsonl');
  writeFileSync(target, '{}\n');
  utimesSync(target, mtime / 1000, mtime / 1000);
}

afterEach(() => {
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true });
});

describe('harness files: unit tests generated from this BDD description: Given a sessions folder with project folders and session folders, When nestedFiles looks for the updates file changed since a time, Then only the files at or after the time come back with their session name (HFS-01), a session folder with no file, a stray file and a missing root are left out without a failure (HFS-02, HFS-03), and the real path of a symlinked folder is the folder itself, and a missing path gives a failure (HFS-04)', () => {
  it('[HFS-01] a recent file is listed with its session and an old file is not (valid)', () => {
    const base = root();
    session(base, 'proj', 'fresh', true, 2_000_000);
    session(base, 'proj', 'stale', true, 1_000_000);
    session(base, 'other', 'edge', true, 1_500_000);
    const found = nestedFiles(base, 'updates.jsonl', 1_500_000);
    expect(found.kind).toBe('ok');
    const names = found.kind === 'ok' ? found.value.map((each) => each.session).toSorted() : [];
    expect(names).toStrictEqual(['edge', 'fresh']);
    const first = found.kind === 'ok' ? found.value[0] : undefined;
    expect(first?.file.endsWith('updates.jsonl')).toBe(true);
  });

  it('[HFS-02] a session folder with no updates file and a stray file at the project level are left out (invalid)', () => {
    const base = root();
    session(base, 'proj', 'empty', false, 0);
    writeFileSync(path.join(base, 'proj', 'notes.txt'), 'x');
    writeFileSync(path.join(base, 'loose.txt'), 'x');
    expect(nestedFiles(base, 'updates.jsonl', 0)).toStrictEqual({ kind: 'ok', value: [] });
  });

  it('[HFS-03] a root that does not exist gives an empty list (exceptional)', () => {
    const base = path.join(root(), 'absent');
    expect(nestedFiles(base, 'updates.jsonl', 0)).toStrictEqual({ kind: 'ok', value: [] });
  });

  it('[HFS-04] a symlink resolves to its folder, and a missing path and a dangling link fail (valid, invalid, exceptional)', () => {
    const base = root();
    const folder = path.join(base, 'real');
    mkdirSync(folder);
    symlinkSync(folder, path.join(base, 'link'));
    symlinkSync(path.join(base, 'gone'), path.join(base, 'dangling'));
    expect(realPath(path.join(base, 'link'))).toStrictEqual({
      kind: 'ok',
      value: realpathSync(folder),
    });
    expect(realPath(path.join(base, 'absent')).kind).toBe('failure');
    expect(realPath(path.join(base, 'dangling')).kind).toBe('failure');
  });
});
