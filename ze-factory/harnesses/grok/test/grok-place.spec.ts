import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import type { HarnessHost, HarnessPlace } from '@better-effect/zf-harness-contract';
import { grokHarness } from '../src/grok.ts';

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

describe('grok text reply place: unit tests generated from this BDD description: Given the place of a text reply session, When Grok builds its start command, Then an editable worktree is an --add-dir folder after the --cwd root, with the file tools and the accept edits mode and no approve all word (GKP-01), a read only worktree adds no folder (GKP-02), a place that is not a text reply keeps no folder word (GKP-03), and a place that is not confined or a relative path adds none (GKP-04)', () => {
  const grok = grokHarness(HOST);

  it('[GKP-01] an editable worktree is an --add-dir folder after the root, and the run folder is not repeated (valid)', () => {
    const words = grok.session.startCommand(input(EDITABLE));
    expect(words).toContain('Read,Glob,Grep,Write,Edit');
    expect(words[words.indexOf('--permission-mode') + 1]).toBe('acceptEdits');
    expect(words).not.toContain('--always-approve');
    expect(words.slice(words.indexOf('--cwd'))).toStrictEqual([
      '--cwd',
      '/run/one',
      '--add-dir',
      TREE,
    ]);
  });

  it('[GKP-02] a read only worktree adds no folder (invalid)', () => {
    const words = grok.session.startCommand(input(READ_ONLY));
    expect(words).not.toContain('--add-dir');
    expect(words).not.toContain(TREE);
  });

  it('[GKP-03] a place that is not a text reply keeps the approve all word and adds no folder word (valid)', () => {
    const words = grok.session.startCommand(input({ ...EDITABLE, textReply: false }));
    expect(words).toContain('--always-approve');
    expect(words).not.toContain('--add-dir');
  });

  it('[GKP-04] a place that is not confined or a relative path adds no folder (exceptional)', () => {
    expect(grok.session.startCommand(input({ ...EDITABLE, confine: false }))).not.toContain(
      '--add-dir',
    );
    expect(
      grok.session.startCommand(input({ ...EDITABLE, writable: ['/run/one', 'wt-1'] })),
    ).not.toContain('--add-dir');
  });
});
