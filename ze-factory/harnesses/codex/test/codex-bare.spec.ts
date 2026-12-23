import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import type { HarnessHost, HarnessPlace } from '@better-effect/zf-harness-contract';
import { codexHarness } from '../src/codex.ts';
import {
  CODEX_BARE_NOTICE,
  CODEX_NO_DEVELOPER_INSTRUCTIONS,
  CODEX_NO_NOTIFY,
} from '../src/bare.ts';

const HOST: HarnessHost = {
  exec: () => async () => Promise.resolve(ok({ code: 0, stdout: '', stderr: '' })),
  env: {},
  userHome: '/home/kit',
  readText: () => async () => Promise.resolve(ok(undefined)),
  listedModels: () => [],
};
const OPEN: HarnessPlace = {
  root: '/main/.worktrees/wt',
  writable: ['/main/.worktrees/wt'],
  confine: false,
};
const CONFINED: HarnessPlace = { ...OPEN, confine: true };
const REPLY: HarnessPlace = {
  root: '/run/one',
  writable: ['/run/one'],
  confine: false,
  textReply: true,
};
const input = (place: HarnessPlace) => ({ model: 'm', slot: 's', place });

function disabled(words: readonly string[]): readonly string[] {
  return words.flatMap((word, at) => (words[at - 1] === '--disable' ? [word] : []));
}

function configs(words: readonly string[]): readonly string[] {
  return words.flatMap((word, at) => (words[at - 1] === '-c' ? [word] : []));
}

describe('codex bare start: unit tests generated from this BDD description: Given a work order place with and without the sandbox and a text reply place, When Codex builds its start command, Then the hooks and the memories are turned off beside the old apps, plugins, browser and computer use features in every start (CDB-01), the developer instructions and the notify command are emptied by two config words (CDB-02), the sandbox, the effort, the working root and the model are kept (CDB-03), the start adds no environment variable, no profile and no home (CDB-04), and the start notice replaces the old one and says what stays loaded (CDB-05)', () => {
  const codex = codexHarness(HOST);

  it('[CDB-01] the hooks and the memories are turned off beside the old features in every start (valid)', () => {
    for (const place of [OPEN, CONFINED, REPLY]) {
      const off = disabled(codex.session.startCommand(input(place)));
      expect(off).toEqual(
        expect.arrayContaining([
          'hooks',
          'memories',
          'apps',
          'plugins',
          'computer_use',
          'browser_use',
        ]),
      );
      expect(new Set(off).size).toBe(off.length);
    }
  });

  it('[CDB-02] the developer instructions and the notify command are emptied (valid)', () => {
    const words = codex.session.startCommand(input(OPEN));
    expect(configs(words)).toEqual(
      expect.arrayContaining([CODEX_NO_DEVELOPER_INSTRUCTIONS, CODEX_NO_NOTIFY]),
    );
    expect(CODEX_NO_DEVELOPER_INSTRUCTIONS).toBe('developer_instructions=""');
    expect(CODEX_NO_NOTIFY).toBe('notify=[]');
  });

  it('[CDB-03] the sandbox words, the effort, the root and the model stay (valid)', () => {
    const open = codex.session.startCommand(input(OPEN));
    expect(open).toContain('--dangerously-bypass-approvals-and-sandbox');
    expect(open.slice(open.indexOf('-C'), open.indexOf('-C') + 2)).toStrictEqual([
      '-C',
      '/main/.worktrees/wt',
    ]);
    expect(open.slice(0, 3)).toStrictEqual(['codex', '--no-daemon', '-m']);
    expect(configs(open)).toContain('model_reasoning_effort=high');
    const confined = codex.session.startCommand(input(CONFINED));
    expect(confined).toContain('--ask-for-approval');
    expect(confined).not.toContain('--dangerously-bypass-approvals-and-sandbox');
  });

  it('[CDB-04] the start adds no environment variable, no profile, no home and no key (invalid)', () => {
    expect(codex.session.startEnv('m')).toStrictEqual({});
    const words = codex.session.startCommand(input(OPEN));
    for (const flag of ['-p', '--profile', '--oss', '--cloud', '--remote']) {
      expect(words).not.toContain(flag);
    }
    expect(words.join(' ')).not.toMatch(/api.?key|CODEX_HOME/iu);
  });

  it('[CDB-05] the start notice says what stays loaded and no longer claims the developer instructions stay (valid, exceptional)', () => {
    expect(codex.session.startNotice).toBe(CODEX_BARE_NOTICE);
    expect(CODEX_BARE_NOTICE).toContain('mcp_servers');
    expect(CODEX_BARE_NOTICE).toContain('~/.agents/skills');
    expect(CODEX_BARE_NOTICE).not.toContain(
      'It still loads the mcp_servers and the developer_instructions',
    );
  });
});
