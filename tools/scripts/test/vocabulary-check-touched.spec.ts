import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import {
  INDEX,
  entry,
  vocabularyOf,
  checkRoot,
  run,
  useVocabularyFixtures,
} from './support/vocabulary-check.ts';

useVocabularyFixtures();

function git(root: string, args: readonly string[]): void {
  const done = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
    cwd: root,
    encoding: 'utf8',
  });
  expect(done.status).toBe(0);
}

function committedRoot(): string {
  const root = checkRoot({
    vocabulary: vocabularyOf([entry('banned_run', [{ kind: 'export' }])]),
    files: { [INDEX]: 'export const banned_run = 1;\n' },
  });
  git(root, ['add', '.']);
  git(root, ['commit', '-q', '-m', 'content']);
  return root;
}

describe('vocabulary check: touched against untouched files', () => {
  it('[TG-05] a banned name in a file that no change touches is a warning and the exit code is 0 (valid)', async () => {
    const done = await run(committedRoot());

    expect(done.err).toContain(`warning: ${INDEX}:1: vocabulary banned_run`);
    expect(done.out).toContain('vocabulary: 1 warnings in untouched files, 0 findings in touched');
    expect(done.code).toBe(0);
  });

  it('[TG-06] the same name in a file that a change touches fails with exit code 1 (invalid)', async () => {
    const root = committedRoot();
    appendFileSync(path.join(root, INDEX), 'export const other = 2;\n');
    const done = await run(root);

    expect(done.err).not.toContain(`warning: ${INDEX}`);
    expect(done.err).toContain(`${INDEX}:1`);
    expect(done.out).toContain('vocabulary: 0 warnings in untouched files, 1 findings in touched');
    expect(done.code).toBe(1);
  });
});
