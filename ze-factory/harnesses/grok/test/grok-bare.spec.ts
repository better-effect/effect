import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import type { HarnessHost, HarnessPlace } from '@better-effect/zf-harness-contract';
import { grokHarness } from '../src/grok.ts';
import { GROK_BARE_ENV, GROK_BARE_NOTICE, GROK_NO_MEMORY } from '../src/bare.ts';

const HOST: HarnessHost = {
  exec: () => async () => Promise.resolve(ok({ code: 0, stdout: '', stderr: '' })),
  env: {},
  userHome: '/home/kit',
  readText: () => async () => Promise.resolve(ok(undefined)),
  listedModels: () => [],
};
const WORK: HarnessPlace = {
  root: '/main/.worktrees/wt',
  writable: ['/main/.worktrees/wt'],
  confine: false,
};
const REPLY: HarnessPlace = {
  root: '/run/one',
  writable: ['/run/one'],
  confine: false,
  textReply: true,
};
const input = (place: HarnessPlace) => ({ model: 'm', slot: 's', place });

describe('grok bare start: unit tests generated from this BDD description: Given a work order place and a text reply place, When Grok builds its start command and its start environment, Then the memory is turned off by its flag in both starts (GKB-01), the Claude and Cursor skills, hooks, MCP servers, rules and instruction files are turned off by ten environment variables and the prompt suggestions by one more (GKB-02), the environment holds no key, no config overlay and no relocated home (GKB-03), the model and the working root are kept (GKB-04), the notice says what stays loaded (GKB-05), and the variables are the same for every model and every place (GKB-06)', () => {
  const grok = grokHarness(HOST);

  it('[GKB-01] the memory flag is in the work order start and in the text reply start (valid)', () => {
    expect(grok.session.startCommand(input(WORK))).toContain(GROK_NO_MEMORY);
    expect(grok.session.startCommand(input(REPLY))).toContain(GROK_NO_MEMORY);
    expect(GROK_NO_MEMORY).toBe('--no-memory');
  });

  it('[GKB-02] ten variables turn off the Claude and Cursor sources and one the prompt suggestions, each to false (valid)', () => {
    const env = grok.session.startEnv('m');
    expect(Object.keys(env).toSorted()).toStrictEqual([
      'GROK_CLAUDE_AGENTS_ENABLED',
      'GROK_CLAUDE_HOOKS_ENABLED',
      'GROK_CLAUDE_MCPS_ENABLED',
      'GROK_CLAUDE_RULES_ENABLED',
      'GROK_CLAUDE_SKILLS_ENABLED',
      'GROK_CURSOR_AGENTS_ENABLED',
      'GROK_CURSOR_HOOKS_ENABLED',
      'GROK_CURSOR_MCPS_ENABLED',
      'GROK_CURSOR_RULES_ENABLED',
      'GROK_CURSOR_SKILLS_ENABLED',
      'GROK_PROMPT_SUGGESTIONS',
    ]);
    expect(new Set(Object.values(env))).toStrictEqual(new Set(['false']));
  });

  it('[GKB-03] the start sets no key, no config overlay, no relocated home and no word that Grok refuses (invalid)', () => {
    const names = Object.keys(grok.session.startEnv('m', true));
    for (const name of [
      'GROK_HOME',
      'GROK_CONFIG',
      'GROK_CONFIG_PATH',
      'GROK_AUTH_PATH',
      'XAI_API_KEY',
      'GROK_API_KEY',
      'HOME',
    ]) {
      expect(names).not.toContain(name);
    }
    expect(grok.session.startCommand(input(WORK))).not.toContain('--add-dir');
  });

  it('[GKB-04] the model and the working root stay in the start (valid)', () => {
    const words = grok.session.startCommand(input(WORK));
    expect(words.slice(0, 3)).toStrictEqual(['grok', '-m', 'm']);
    expect(words).toContain('--always-approve');
    expect(words.slice(words.indexOf('--cwd'), words.indexOf('--cwd') + 2)).toStrictEqual([
      '--cwd',
      '/main/.worktrees/wt',
    ]);
  });

  it('[GKB-05] the start notice says what stays loaded (valid)', () => {
    expect(grok.session.startNotice).toBe(GROK_BARE_NOTICE);
    expect(GROK_BARE_NOTICE).toContain('~/.grok/skills');
    expect(GROK_BARE_NOTICE).toContain('config.toml');
    expect(GROK_BARE_NOTICE).toContain('prompt suggestions');
  });

  it('[GKB-06] the variables do not depend on the model or the place (exceptional)', () => {
    expect(grok.session.startEnv('other-model', true)).toStrictEqual(GROK_BARE_ENV);
    expect(grok.session.startEnv('', false)).toStrictEqual(GROK_BARE_ENV);
  });
});
