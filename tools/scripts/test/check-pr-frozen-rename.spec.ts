import { readdirSync, rmSync } from 'node:fs';
import { afterEach, describe, expect, it } from '@rstest/core';
import {
  NEEDS_BASELINE,
  PLAIN_BODY,
  RED_SPEC,
  baseline,
  changedSince,
  commit,
  expectEnding,
  git,
  makeRepo,
  mergeMain,
  ready,
  runGate,
  tempDir,
  tempDirs,
} from './support/pr-frozen.ts';
import { renameCommit, renameRepo, shortOf, trailerMessage } from './support/rename-repair.ts';
import type { ProcessResult } from './support/pr-frozen.ts';
import type { RenameRepo } from './support/rename-repair.ts';

const SPEC = 'pkg/test/a.spec.ts';
const SECOND_SPEC = 'pkg/test/b.spec.ts';
const MAIN_SPEC = 'other/test/m.spec.ts';
const THIRD_SPEC = 'pkg/test/c.spec.ts';
const SPEC_TEXT = 'const messageId = 1;\nuse(messageId);\n';
const RENAMED_TEXT = 'const messageID = 1;\nuse(messageID);\n';
const SECOND_TEXT = 'const alpha = 1;\nconst gamma = 2;\n';
const MESSAGE_TRAILER = 'messageId -> messageID';
const SUCCESS = 'frozen paths changed only by Rename-only trailers';
const FAILURE = 'frozen paths changed beyond the Rename-only trailers:';

const gateOf = (repo: RenameRepo, baseSha: string = repo.baseSha) =>
  runGate(repo.cwd, ready(PLAIN_BODY, baseSha));

const expectUnexplained = (result: ProcessResult, file: string): void => {
  expectEnding(result, 1, FAILURE);
  expect(result.output).toContain(file);
};

const repoWithSpec = (): RenameRepo => renameRepo({ [SPEC]: SPEC_TEXT });

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('check-pr-frozen with Rename-only trailers', () => {
  it('[PF-34] a commit that only swaps the named token in a frozen spec passes (valid)', () => {
    const repo = repoWithSpec();
    renameCommit(repo, { [SPEC]: RENAMED_TEXT }, [MESSAGE_TRAILER]);
    expectEnding(gateOf(repo), 0, `${SUCCESS} (1 names)`);
  });

  it('[PF-35] the same commit with one more changed token fails and names the file, line and token (invalid)', () => {
    const repo = repoWithSpec();
    renameCommit(repo, { [SPEC]: 'const messageID = 1;\nuse(other);\n' }, [MESSAGE_TRAILER]);
    const result = gateOf(repo);
    expectEnding(result, 1, FAILURE);
    expect(result.output).toContain(`${SPEC}:2:other`);
  });

  it('[PF-36] [regression] the same rename without a trailer keeps the old refusal', () => {
    const repo = repoWithSpec();
    commit(repo.cwd, 'rename', { [SPEC]: RENAMED_TEXT });
    const result = gateOf(repo);
    expectEnding(result, 1, NEEDS_BASELINE);
    expect(result.output).toContain(SPEC);
    expect(result.output).not.toContain(SUCCESS);
  });

  it('[PF-37] a name inside a longer identifier is not renamed: knowMsg stays, a rewrite of it fails', () => {
    const base = 'const nowMs = 1;\nconst knowMsg = nowMs;\n';
    const untouched = renameRepo({ [SPEC]: base });
    renameCommit(untouched, { [SPEC]: 'const now = 1;\nconst knowMsg = now;\n' }, ['nowMs -> now']);
    expectEnding(gateOf(untouched), 0, `${SUCCESS} (1 names)`);
    const rewritten = renameRepo({ [SPEC]: base });
    renameCommit(rewritten, { [SPEC]: 'const now = 1;\nconst knowMs = now;\n' }, ['nowMs -> now']);
    const result = gateOf(rewritten);
    expectEnding(result, 1, FAILURE);
    expect(result.output).toContain(`${SPEC}:2:knowMs`);
  });

  it('[PF-38] each malformed or ambiguous trailer fails and the message quotes it (invalid)', () => {
    const single: readonly string[] = ['messageId messageID', 'a -> a', '1a -> b', 'a.b -> c'];
    for (const text of single) {
      const repo = repoWithSpec();
      renameCommit(repo, { [SPEC]: RENAMED_TEXT }, [text]);
      const result = gateOf(repo);
      expectEnding(result, 1, `"${text}"`);
      expect(result.output).not.toContain(SUCCESS);
    }
    const pairs: readonly (readonly [string, string])[] = [
      ['a -> b', 'b -> c'],
      ['a -> b', 'a -> c'],
    ];
    for (const [first, second] of pairs) {
      const repo = repoWithSpec();
      renameCommit(repo, { [SPEC]: RENAMED_TEXT }, [first, second]);
      const result = gateOf(repo);
      expectEnding(result, 1, `"${first}"`);
      expect(result.output).toContain(`"${second}"`);
    }
  });

  it('[PF-39] an added, a deleted and a mode-changed frozen file are not explained by a trailer (invalid)', () => {
    const added = repoWithSpec();
    renameCommit(added, { [SECOND_SPEC]: 'const messageId = 2;\n' }, [MESSAGE_TRAILER]);
    expectUnexplained(gateOf(added), SECOND_SPEC);
    const deleted = renameRepo({ [SPEC]: SPEC_TEXT, [SECOND_SPEC]: SECOND_TEXT });
    git(deleted.cwd, ['rm', '-q', '--', SECOND_SPEC]);
    git(deleted.cwd, ['commit', '-q', '-m', trailerMessage('delete', [MESSAGE_TRAILER])]);
    expectUnexplained(gateOf(deleted), SECOND_SPEC);
    const changedMode = repoWithSpec();
    git(changedMode.cwd, ['update-index', '--chmod=+x', '--', SPEC]);
    git(changedMode.cwd, ['commit', '-q', '-m', trailerMessage('mode', [MESSAGE_TRAILER])]);
    expectUnexplained(gateOf(changedMode), SPEC);
  });

  it('[PF-40] two commits with their own trailers pass across a merge of main', () => {
    const repo = renameRepo({
      [SPEC]: SPEC_TEXT,
      [SECOND_SPEC]: SECOND_TEXT,
      [MAIN_SPEC]: 'const m = 1;\n',
    });
    renameCommit(repo, { [SPEC]: RENAMED_TEXT }, [MESSAGE_TRAILER]);
    const tip = mergeMain({ ...repo, redSha: repo.baseSha }, { [MAIN_SPEC]: 'const m = 2;\n' });
    renameCommit(repo, { [SECOND_SPEC]: 'const alpha = 1;\nconst delta = 2;\n' }, [
      'gamma -> delta',
    ]);
    expectEnding(gateOf(repo, tip), 0, `${SUCCESS} (2 names)`);
  });

  it('[PF-41] a later commit that changes a frozen file without its own trailer fails with its short sha (invalid)', () => {
    const repo = renameRepo({ [SPEC]: SPEC_TEXT, [SECOND_SPEC]: SECOND_TEXT });
    const first = renameCommit(repo, { [SPEC]: RENAMED_TEXT }, [MESSAGE_TRAILER]);
    const second = commit(repo.cwd, 'tweak', {
      [SECOND_SPEC]: 'const alpha = 1;\nconst delta = 2;\n',
    });
    const result = gateOf(repo);
    expectEnding(result, 1, shortOf(second));
    expect(result.output).not.toContain(shortOf(first));
  });

  it('[PF-42] [regression] a body with a RED-SHA ignores the trailers', () => {
    const repo = makeRepo({ red: { [RED_SPEC]: SPEC_TEXT } });
    commit(repo.cwd, trailerMessage('rename', [MESSAGE_TRAILER]), { [RED_SPEC]: RENAMED_TEXT });
    expectEnding(
      runGate(repo.cwd, ready(baseline(repo.redSha), repo.baseSha)),
      1,
      changedSince(repo.redSha),
    );
  });

  it('[PF-43] [regression] a trailer line written in the body text counts as no trailer (exceptional)', () => {
    const repo = repoWithSpec();
    commit(
      repo.cwd,
      `rename\n\nRename-only: ${MESSAGE_TRAILER}\n\nThis text follows the line above.\n`,
      { [SPEC]: RENAMED_TEXT },
    );
    expectEnding(gateOf(repo), 1, NEEDS_BASELINE);
  });

  it('[PF-44] the check leaves no temporary file and no change in the repository (exceptional)', () => {
    const repo = repoWithSpec();
    renameCommit(repo, { [SPEC]: RENAMED_TEXT }, [MESSAGE_TRAILER]);
    const scratch = tempDir('rename-scratch-');
    const variables = { ...ready(PLAIN_BODY, repo.baseSha), TMPDIR: scratch };
    expectEnding(runGate(repo.cwd, variables), 0, SUCCESS);
    expect(readdirSync(scratch)).toEqual([]);
    expect(git(repo.cwd, ['status', '--porcelain'])).toBe('');
    commit(repo.cwd, 'one more', { [SPEC]: 'const messageID = 3;\nuse(messageID);\n' });
    expectEnding(runGate(repo.cwd, variables), 1, FAILURE);
    expect(readdirSync(scratch)).toEqual([]);
    expect(git(repo.cwd, ['status', '--porcelain'])).toBe('');
  });

  it('[PF-45] a trailer on a later commit does not explain an earlier commit without one (invalid)', () => {
    const repo = repoWithSpec();
    const first = commit(repo.cwd, 'rename without trailer', { [SPEC]: RENAMED_TEXT });
    const second = renameCommit(repo, { 'src/b.ts': 'export const b = 1;\n' }, [MESSAGE_TRAILER]);
    const result = gateOf(repo);
    expectEnding(result, 1, shortOf(first));
    expect(result.output).not.toContain(shortOf(second));
  });

  it('[PF-46] a trailer is not reused by a later commit (invalid)', () => {
    const repo = renameRepo({ [SPEC]: SECOND_TEXT });
    const first = renameCommit(repo, { [SPEC]: 'const beta = 1;\nconst gamma = 2;\n' }, [
      'alpha -> beta',
    ]);
    const second = renameCommit(repo, { [SPEC]: 'const beta = 1;\nconst delta = 2;\n' }, [
      'alpha -> beta',
    ]);
    const result = gateOf(repo);
    expectEnding(result, 1, shortOf(second));
    expect(result.output).not.toContain(shortOf(first));
  });

  it('[PF-47] a merge commit that changes a frozen file beyond main and the branch fails with its short sha (invalid)', () => {
    const repo = renameRepo({
      [SPEC]: SPEC_TEXT,
      [THIRD_SPEC]: 'const alpha = 1;\n',
      [MAIN_SPEC]: 'const m = 1;\n',
    });
    const first = renameCommit(repo, { [SPEC]: RENAMED_TEXT }, [MESSAGE_TRAILER]);
    git(repo.cwd, ['checkout', '-q', 'main']);
    const tip = commit(repo.cwd, 'main moves', { [MAIN_SPEC]: 'const m = 2;\n' });
    git(repo.cwd, ['checkout', '-q', 'issue-1']);
    git(repo.cwd, ['merge', '-q', '--no-ff', '--no-commit', 'main']);
    const merge = commit(repo.cwd, 'merge main', { [THIRD_SPEC]: 'const alpha = 2;\n' });
    const result = gateOf(repo, tip);
    expectEnding(result, 1, shortOf(merge));
    expect(result.output).toContain(FAILURE);
    expect(result.output).toContain(THIRD_SPEC);
    expect(result.output).not.toContain(shortOf(first));
  });

  it('[PF-48] [regression] two commits that rename the same token in turn pass with one trailer each (valid)', () => {
    const repo = renameRepo({ [SPEC]: 'const a = 1;\n' });
    renameCommit(repo, { [SPEC]: 'const b = 1;\n' }, ['a -> b']);
    renameCommit(repo, { [SPEC]: 'const c = 1;\n' }, ['b -> c']);
    expectEnding(gateOf(repo), 0, `${SUCCESS} (2 names)`);
  });
});
