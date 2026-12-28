import { describe, expect, it } from '@rstest/core';
import {
  DEFAULT_GITHUB_MCP,
  DEFAULT_MODEL,
  READ_TOOLS,
  TOOL_SERVER,
  WRITE_TOOLS,
} from '../src/config.ts';
import { isOwner, localConfigOf } from '../src/model/local-config.ts';
import {
  allowedTools,
  firstPromptOf,
  hookSettingsOf,
  isSession,
  isToken,
  mcpConfigOf,
  startScript,
  summaryOf,
  trustKeys,
} from '../src/model/session-files.ts';
import { messageOf } from '../src/model/types.ts';

const GOOD = {
  endpoint: 'https://chat.example/mcp',
  roomId: 'room-1',
  ownerId: 'user-owner',
  ownerLogin: 'owner',
  repository: 'better-effect/effect',
};

describe('local config and session files: unit tests generated from this BDD description: Given the untracked config of the bridge and the values of a session, When the bridge decodes the config and writes the files of the session, Then a complete config gives the defaults, a wrong or missing value is refused, and the files hold exactly what Claude Code needs', () => {
  it('[LC-01] a complete config gets the default model and the default GitHub address (valid)', () => {
    const config = localConfigOf(GOOD);
    expect(config.kind).toBe('ok');
    if (config.kind !== 'ok') return;
    expect(config.value.model).toBe(DEFAULT_MODEL);
    expect(config.value.githubMcp).toBe(DEFAULT_GITHUB_MCP);
    expect(config.value.timelineId).toBeUndefined();
  });

  it('[LC-02] a config names each missing key (invalid)', () => {
    const config = localConfigOf({ endpoint: 'https://chat.example/mcp', roomId: ' ' });
    expect(config.kind).toBe('failure');
    if (config.kind === 'ok') return;
    expect(messageOf(config)).toContain('roomId, ownerId, ownerLogin, repository');
  });

  it('[LC-03] an http endpoint, a wrong repository and a model of another vendor are refused (invalid)', () => {
    expect(localConfigOf({ ...GOOD, endpoint: 'http://chat.example/mcp' }).kind).toBe('failure');
    expect(localConfigOf({ ...GOOD, githubMcp: 'file:///etc' }).kind).toBe('failure');
    expect(localConfigOf({ ...GOOD, repository: 'effect' }).kind).toBe('failure');
    expect(localConfigOf({ ...GOOD, model: 'gpt-6-luna' }).kind).toBe('failure');
  });

  it('[LC-04] a value that is no object is refused (exceptional)', () => {
    expect(localConfigOf(undefined).kind).toBe('failure');
    expect(localConfigOf('text').kind).toBe('failure');
  });

  it('[LC-05] only the exact owner login passes the owner gate (valid, invalid, exceptional)', () => {
    expect(isOwner('owner\n', GOOD)).toBe(true);
    expect(isOwner('Owner', GOOD)).toBe(false);
    expect(isOwner('other', GOOD)).toBe(false);
    expect(isOwner('', { ownerLogin: '' })).toBe(false);
  });

  it('[SF-01] the MCP file holds one server with the token in its header (valid)', () => {
    const parsed: unknown = JSON.parse(mcpConfigOf('https://gh.example/mcp/', 'tok'));
    expect(parsed).toEqual({
      mcpServers: {
        github: {
          type: 'http',
          url: 'https://gh.example/mcp/',
          headers: { Authorization: 'Bearer tok' },
        },
      },
    });
  });

  it('[SF-02] the settings file runs the command at the end of a turn and after each tool call, and the tool hook does not hold the turn unless the option is off (valid)', () => {
    const parsed: unknown = JSON.parse(hookSettingsOf('node hook.ts /spool', false));
    const hook = { type: 'command', command: 'node hook.ts /spool' };
    const run = [{ hooks: [hook] }];
    expect(parsed).toEqual({ hooks: { Stop: run, PostToolUse: run } });
    const free: unknown = JSON.parse(hookSettingsOf('node hook.ts /spool', true));
    expect(free).toEqual({
      hooks: { Stop: run, PostToolUse: [{ hooks: [{ ...hook, async: true }] }] },
    });
  });

  it('[SF-03] the first prompt names the repository and the rules of the session (valid)', () => {
    const prompt = firstPromptOf('better-effect/effect');
    expect(prompt).toContain('AGENTS.md of better-effect/effect');
    expect(prompt).toContain('DL row pending');
    expect(prompt).not.toContain('{repository}');
  });

  it('[SF-04] a token with a space, a quote or too few characters is no token (invalid, exceptional)', () => {
    expect(isToken('github_pat_11ABCDEFG0123456789_abcdef')).toBe(true);
    expect(isToken('short')).toBe(false);
    expect(isToken('github_pat_11ABCDEFG0123456789" x')).toBe(false);
    expect(isToken('')).toBe(false);
  });
  it('[SF-05] the start script is one short file that holds the long command (valid)', () => {
    expect(startScript("claude 'a long prompt'")).toBe("#!/bin/sh\nexec claude 'a long prompt'\n");
  });

  it('[SF-06] a terminal runs a session only when its foreground program is the binary (valid, invalid, exceptional)', () => {
    expect(isSession(['claude', '--model', 'x'], 'claude', '/h/desk-start.sh')).toBe(true);
    expect(isSession(['/opt/bin/claude'], 'claude', '/h/desk-start.sh')).toBe(true);
    expect(
      isSession(
        ['node', '/lib/node_modules/@anthropic-ai/claude-code/cli.js'],
        'claude',
        '/h/desk-start.sh',
      ),
    ).toBe(true);
    expect(isSession(['/bin/sh', '/h/desk-start.sh'], 'claude', '/h/desk-start.sh')).toBe(true);
    expect(isSession(['zsh'], 'claude', '/h/desk-start.sh')).toBe(false);
    expect(isSession(['not-claude'], 'claude', '/h/desk-start.sh')).toBe(false);
    expect(isSession(undefined, 'claude', '/h/desk-start.sh')).toBe(false);
  });

  it('[SF-07] the start summary names both counts, and a count that could not be read is unknown (valid, exceptional)', () => {
    const text = summaryOf(48, 3);
    expect(text).toContain('Open questions that wait for the owner: **48**');
    expect(text).toContain('Decisions of the models that wait for approval: **3**');
    expect(summaryOf(undefined, 0)).toContain('wait for the owner: **unknown**');
    expect(summaryOf(0, 0)).toContain('wait for approval: **0**');
  });
  it('[SF-08] the trust dialog with the cursor on No gets down and enter, with the cursor on Yes gets enter, and no dialog gets no key (valid, invalid, exceptional)', () => {
    const now = [
      ' Trust this folder?',
      ' ❯ No, exit',
      '   Yes, I trust this folder',
      ' enter to confirm · esc to cancel',
    ].join('\n');
    expect(trustKeys(now)).toEqual(['down', 'enter']);
    const old = [
      'Do you trust the files in this folder?',
      '❯ 1. Yes, proceed',
      '  2. No, exit',
      'Enter to confirm',
    ].join('\n');
    expect(trustKeys(old)).toEqual(['enter']);
    expect(trustKeys('❯ ')).toBeUndefined();
    expect(trustKeys('a comment says: Trust this folder? yes')).toBeUndefined();
    expect(trustKeys(`${old}\n> working\n${now}`)).toEqual(['down', 'enter']);
  });
  it('[SF-09] the allowed tools name the server, hold the issue tools and hold no tool that writes code (valid, invalid)', () => {
    const allowed = allowedTools(TOOL_SERVER, [...READ_TOOLS, ...WRITE_TOOLS]);
    expect(allowed).toContain('mcp__github__issue_read');
    expect(allowed).toContain('mcp__github__add_issue_comment');
    for (const name of [
      'push_files',
      'create_or_update_file',
      'delete_file',
      'merge_pull_request',
      'create_branch',
      'delete_repository',
      'create_pull_request',
    ]) {
      expect(allowed).not.toContain(`mcp__github__${name}`);
    }
    expect(allowedTools(TOOL_SERVER, [])).toEqual([]);
  });
});
