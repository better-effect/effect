import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import type { HarnessHost, HarnessPlace } from '@better-effect/zf-harness-contract';
import { claudeHarness } from '../src/claude.ts';

const HOST: HarnessHost = {
  exec: () => async () => Promise.resolve(ok({ code: 0, stdout: '', stderr: '' })),
  env: {},
  userHome: '/home/kit',
  readText: () => async () => Promise.resolve(ok(undefined)),
  listedModels: () => [],
};
const TREE = '/main/.worktrees/wt-1';
const EDITABLE: HarnessPlace = {
  root: '/run/one',
  writable: ['/run/one', TREE],
  readOnly: ['/main', '/main/.git', `${TREE}/.git`],
  confine: true,
  textReply: true,
};
const READ_ONLY: HarnessPlace = {
  root: '/run/one',
  writable: ['/run/one'],
  readOnly: ['/main', '/main/.git', TREE],
  confine: true,
  textReply: true,
};

const input = (place: HarnessPlace) => ({ model: 'm', slot: 's', place });

describe('claude text reply place: unit tests generated from this BDD description: Given the place of a text reply session, When Claude Code builds its start command, Then an editable worktree is one more --add-dir folder beside the run folder, with the file tools and the accept edits mode and no bypass word (CLP-01), a read only worktree is no --add-dir folder (CLP-02), and a relative or repeated worktree path is left out (CLP-03)', () => {
  const claude = claudeHarness(HOST);

  it('[CLP-01] an editable worktree is an --add-dir folder, and the session keeps the file tools and the accept edits mode (valid)', () => {
    const words = claude.session.startCommand(input(EDITABLE));
    expect(words).toContain('Read,Glob,Grep,Write,Edit');
    expect(words[words.indexOf('--permission-mode') + 1]).toBe('acceptEdits');
    expect(words).not.toContain('bypassPermissions');
    expect(words.slice(words.indexOf('--add-dir'), words.indexOf('--add-dir') + 4)).toStrictEqual([
      '--add-dir',
      '/run/one',
      '--add-dir',
      TREE,
    ]);
  });

  it('[CLP-02] a read only worktree is no --add-dir folder (invalid)', () => {
    const words = claude.session.startCommand(input(READ_ONLY));
    expect(words).not.toContain(TREE);
    expect(words.filter((word) => word === '--add-dir')).toHaveLength(1);
  });

  it('[CLP-03] a relative or repeated worktree path is left out (exceptional)', () => {
    const words = claude.session.startCommand(
      input({ ...EDITABLE, writable: ['/run/one', 'wt-1', TREE, TREE] }),
    );
    expect(words.filter((word) => word === TREE)).toHaveLength(1);
    expect(words).not.toContain('wt-1');
  });
});
