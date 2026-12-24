import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import type { HarnessHost, HarnessPlace } from '@better-effect/zf-harness-contract';
import { opencodeHarness } from '../src/opencode.ts';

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

describe('opencode text reply place: unit tests generated from this BDD description: Given the place of a text reply session, When OpenCode builds its start command and environment, Then the session starts in the run folder with the auto word, an editable worktree adds no word and no deny rule for file edits (OCP-01), a read only worktree gives the same command (OCP-02), and the text reply environment denies the shell, the subagent and the web but not the edit tools, also for an editable worktree (OCP-03)', () => {
  const opencode = opencodeHarness(HOST);

  it('[OCP-01] an editable worktree adds no word to the command (valid)', () => {
    expect(opencode.session.startCommand(input(EDITABLE))).toStrictEqual(
      opencode.session.startCommand(input(READ_ONLY)),
    );
    const words = opencode.session.startCommand(input(EDITABLE));
    expect(words).toContain('--auto');
    expect(words).toContain('/run/one');
    expect(words).not.toContain(TREE);
  });

  it('[OCP-02] a place with no folder gives the command with no root word (invalid, exceptional)', () => {
    const words = opencode.session.startCommand(input({ ...EDITABLE, root: 'relative' }));
    expect(words).not.toContain('relative');
    expect(words).not.toContain(TREE);
  });

  it('[OCP-03] the text reply environment denies the shell, the subagent and the web, and no edit tool (valid)', () => {
    const text = opencode.session.startEnv('m', true)['OPENCODE_CONFIG_CONTENT'] ?? '';
    for (const action of ['shell', 'subagent', 'webfetch', 'websearch']) {
      expect(text).toContain(`"action":"${action}","resource":"*","effect":"deny"`);
    }
    expect(text).not.toContain('"action":"edit"');
    expect(text).not.toContain('"action":"write"');
    expect(text.match(/"effect":"deny"/gu)).toHaveLength(4);
  });
});
