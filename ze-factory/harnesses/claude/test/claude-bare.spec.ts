import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import type { HarnessHost, HarnessPlace } from '@better-effect/zf-harness-contract';
import { claudeHarness } from '../src/claude.ts';
import {
  CLAUDE_BARE_NOTICE,
  CLAUDE_USER_AND_PROJECT_SOURCES,
  CLAUDE_USER_SOURCES,
  claudeBareSettings,
  claudeReadRules,
} from '../src/bare.ts';

function hostOf(env: Readonly<Record<string, string | undefined>>, userHome: string): HarnessHost {
  return {
    exec: () => async () => Promise.resolve(ok({ code: 0, stdout: '', stderr: '' })),
    env,
    userHome,
    readText: () => async () => Promise.resolve(ok(undefined)),
    listedModels: () => [],
  };
}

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

function valueOf(words: readonly string[], flag: string): string | undefined {
  const at = words.indexOf(flag);
  return at === -1 ? undefined : words[at + 1];
}

function settingsOf(words: readonly string[]): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(valueOf(words, '--settings') ?? 'null');
  return parsed !== null && typeof parsed === 'object'
    ? Object.fromEntries(Object.entries(parsed))
    : {};
}

describe('claude bare start: unit tests generated from this BDD description: Given the start input of a work order or of a text reply and the home of the person, When Claude Code builds its start command and its start environment, Then a work order turns off the skills, the slash commands, the hooks, the MCP servers, the claude.ai connectors and the auto memory and reads the user and project settings (CLB-01), a text reply reads the user settings only (CLB-02), the CLAUDE.md and the rules of each Claude home are excluded once (CLB-03), the start adds no environment variable and uses neither --bare nor --safe-mode nor a key (CLB-04), the notice says what stays (CLB-05), a home with a quote or a blank config folder still gives one valid settings word (CLB-06), and every start, also one of an unusual home, turns off the prompt suggestions, because each one is a hidden call that reads the whole context again (CLB-08), and a confined text reply cannot write outside its folders, also when the user settings allow every write (CLB-09)', () => {
  const claude = claudeHarness(hostOf({}, '/home/kit'));

  it('[CLB-01] a work order turns off the user customizations and keeps the user and project settings (valid)', () => {
    const words = claude.session.startCommand(input(WORK));
    expect(valueOf(words, '--setting-sources')).toBe(CLAUDE_USER_AND_PROJECT_SOURCES);
    expect(words).toContain('--disable-slash-commands');
    expect(words).toContain('--strict-mcp-config');
    expect(words).not.toContain('--mcp-config');
    expect(settingsOf(words)).toMatchObject({
      disableAllHooks: true,
      autoMemoryEnabled: false,
      promptSuggestionEnabled: false,
      disableClaudeAiConnectors: true,
      syncClaudeAiPlugins: false,
      syncClaudeAiSkills: false,
    });
    expect(words).toContain('bypassPermissions');
  });

  it('[CLB-02] a text reply reads the user settings only and keeps its file tools (valid)', () => {
    const words = claude.session.startCommand(input(REPLY));
    expect(valueOf(words, '--setting-sources')).toBe(CLAUDE_USER_SOURCES);
    expect(words.filter((word) => word === '--setting-sources')).toHaveLength(1);
    expect(words).toContain('Read,Glob,Grep,Write,Edit');
    expect(words).toContain('--disable-slash-commands');
  });

  it('[CLB-07] a confined text reply gets one Read rule for each read-only folder of its place, and a work order or an open place gets none (valid, invalid)', () => {
    const confined: HarnessPlace = {
      ...REPLY,
      confine: true,
      readOnly: ['/main', '/main/.git', '/main', 'relative'],
    };
    expect(settingsOf(claude.session.startCommand(input(confined)))['permissions']).toMatchObject({
      allow: ['Read(//main/**)', 'Read(//main/.git/**)'],
    });
    expect(claudeReadRules({ ...confined, confine: false })).toStrictEqual([]);
    expect(claudeReadRules({ ...WORK, confine: true, readOnly: ['/main'] })).toStrictEqual([]);
    expect(claudeReadRules({ ...REPLY, confine: true })).toStrictEqual([]);
    expect(settingsOf(claude.session.startCommand(input(REPLY)))).not.toHaveProperty('permissions');
    expect(settingsOf(claude.session.startCommand(input(WORK)))).not.toHaveProperty('permissions');
  });

  it('[CLB-09] a confined text reply refuses each write outside its folders and each call that would ask a person, also with no read-only folder, and another start gets neither key (valid, invalid, exceptional)', () => {
    const closed = { blockWritesOutsideWorkingDirectories: true, denyInsteadOfPrompting: true };
    const permissions = (place: HarnessPlace): unknown =>
      settingsOf(claude.session.startCommand(input(place)))['permissions'];
    expect(permissions({ ...REPLY, confine: true, readOnly: ['/main'] })).toStrictEqual({
      ...closed,
      allow: ['Read(//main/**)'],
    });
    expect(permissions({ ...REPLY, confine: true })).toStrictEqual(closed);
    expect(permissions({ ...REPLY, confine: true, readOnly: ['relative'] })).toStrictEqual(closed);
    expect(permissions({ ...WORK, confine: true, readOnly: ['/main'] })).toBeUndefined();
  });

  it('[CLB-03] the CLAUDE.md and the rules of each Claude home are excluded, once for one home (valid, exceptional)', () => {
    const same = settingsOf(claude.session.startCommand(input(WORK)));
    expect(same['claudeMdExcludes']).toStrictEqual([
      '/home/kit/.claude/CLAUDE.md',
      '/home/kit/.claude/rules/**',
    ]);
    const moved = claudeHarness(hostOf({ CLAUDE_CONFIG_DIR: '/cfg/claude' }, '/home/kit'));
    expect(settingsOf(moved.session.startCommand(input(WORK)))['claudeMdExcludes']).toStrictEqual([
      '/cfg/claude/CLAUDE.md',
      '/cfg/claude/rules/**',
      '/home/kit/.claude/CLAUDE.md',
      '/home/kit/.claude/rules/**',
    ]);
  });

  it('[CLB-04] the start adds no environment variable and no word that drops the login or names a key (invalid)', () => {
    expect(claude.session.startEnv('m')).toStrictEqual({});
    expect(claude.session.startEnv('m', true)).toStrictEqual({});
    for (const place of [WORK, REPLY]) {
      const words = claude.session.startCommand(input(place));
      expect(words).not.toContain('--bare');
      expect(words).not.toContain('--safe-mode');
      expect(words).not.toContain('--restricted');
      expect(words.join(' ')).not.toMatch(/api.?key|apiKeyHelper|ANTHROPIC_/iu);
    }
  });

  it('[CLB-05] the start notice says what stays loaded (valid)', () => {
    expect(claude.session.startNotice).toBe(CLAUDE_BARE_NOTICE);
    expect(claude.session.bare.kept).toBe(CLAUDE_BARE_NOTICE);
    expect(CLAUDE_BARE_NOTICE).toContain('plugins');
    expect(CLAUDE_BARE_NOTICE).toContain('bypass mode');
  });

  it('[CLB-08] every start turns the prompt suggestions off once, and the notice says so (valid, invalid, exceptional)', () => {
    const odd = claudeHarness(hostOf({ CLAUDE_CONFIG_DIR: '   ' }, "/home/o'brien"));
    const confined: HarnessPlace = { ...REPLY, confine: true, readOnly: ['/main'] };
    for (const harness of [claude, odd]) {
      for (const place of [WORK, REPLY, confined]) {
        const words = harness.session.startCommand(input(place));
        expect(settingsOf(words)['promptSuggestionEnabled']).toBe(false);
        expect(words.join(' ')).not.toContain('"promptSuggestionEnabled":true');
      }
    }
    expect(CLAUDE_BARE_NOTICE).toContain('prompt suggestions');
  });

  it('[CLB-06] a home with a quote and a blank config folder still give one valid settings word (exceptional)', () => {
    const quoted = claudeHarness(hostOf({ CLAUDE_CONFIG_DIR: '   ' }, "/home/o'brien"));
    const words = quoted.session.startCommand(input(WORK));
    expect(words.filter((word) => word === '--settings')).toHaveLength(1);
    expect(settingsOf(words)['claudeMdExcludes']).toStrictEqual([
      "/home/o'brien/.claude/CLAUDE.md",
      "/home/o'brien/.claude/rules/**",
    ]);
    expect(claudeBareSettings(hostOf({}, '/h'))).toBe(
      valueOf(claudeHarness(hostOf({}, '/h')).session.startCommand(input(WORK)), '--settings'),
    );
  });
});
