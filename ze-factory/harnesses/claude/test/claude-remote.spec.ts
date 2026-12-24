import { describe, expect, it } from '@rstest/core';
import { claudeRemoteCommand } from '../src/index.ts';

const START = {
  model: 'claude-opus-5-5',
  mcpConfig: '/home/kit/desk-mcp.json',
  settings: '/home/kit/desk-settings.json',
};

function commandOf(input: Parameters<typeof claudeRemoteCommand>[0]): readonly string[] {
  const start = claudeRemoteCommand(input);
  return start.kind === 'ok' ? start.command : [];
}

describe('claude remote start: unit tests generated from this BDD description: Given a model, an MCP file and a settings file, When a session is started for a person who is not at the machine, Then the command gives Claude Code no built-in tool, only the MCP servers of the file, no settings of the user, and no way to skip a permission, and a missing value is a typed failure', () => {
  it('[CR-01] the command names the model, the two files and no built-in tool (valid)', () => {
    expect(commandOf(START)).toEqual([
      'claude',
      '--model',
      'claude-opus-5-5',
      '--restricted',
      '--tools',
      '',
      '--strict-mcp-config',
      '--mcp-config',
      '/home/kit/desk-mcp.json',
      '--settings',
      '/home/kit/desk-settings.json',
      '--permission-mode',
      'dontAsk',
    ]);
  });

  it('[CR-02] the prompt is the last argument, and an empty prompt adds none (valid)', () => {
    expect(commandOf({ ...START, prompt: ' go ' }).slice(-2)).toEqual(['--', 'go']);
    expect(commandOf({ ...START, prompt: '  ' })).toEqual(commandOf(START));
  });

  it('[CR-03] the command never skips permissions and never adds a folder (invalid)', () => {
    const command = commandOf({ ...START, prompt: 'go' });
    expect(command).not.toContain('bypassPermissions');
    expect(command).not.toContain('--dangerously-skip-permissions');
    expect(command).not.toContain('--add-dir');
    expect(command[command.indexOf('--tools') + 1]).toBe('');
  });

  it('[CR-04] a model that is no Claude model id is refused (invalid)', () => {
    expect(claudeRemoteCommand({ ...START, model: 'gpt-6-luna' })).toEqual({
      kind: 'failure',
      missing: 'model',
    });
    expect(claudeRemoteCommand({ ...START, model: '' })).toEqual({
      kind: 'failure',
      missing: 'model',
    });
    expect(claudeRemoteCommand({ ...START, model: 'claude-opus-5-5 --add-dir /' })).toEqual({
      kind: 'failure',
      missing: 'model',
    });
  });

  it('[CR-05] a missing MCP file or settings file is a typed failure (exceptional)', () => {
    expect(claudeRemoteCommand({ ...START, mcpConfig: ' ' })).toEqual({
      kind: 'failure',
      missing: 'mcp-config',
    });
    expect(claudeRemoteCommand({ ...START, settings: '' })).toEqual({
      kind: 'failure',
      missing: 'settings',
    });
  });
  it('[CR-06] the allowed tools are one argument, so only those tools run with no question (valid)', () => {
    const command = commandOf({
      ...START,
      allowedTools: ['mcp__github__issue_read', 'mcp__github__list_issues'],
    });
    expect(command.slice(-2)).toEqual([
      '--allowedTools',
      'mcp__github__issue_read,mcp__github__list_issues',
    ]);
    expect(commandOf({ ...START, allowedTools: [] })).toEqual(commandOf(START));
    expect(
      commandOf({ ...START, allowedTools: ['mcp__github__get_me'], prompt: 'go' }).slice(-2),
    ).toEqual(['--', 'go']);
  });

  it('[CR-07] an allowed tool with a space, a comma or a bracket is refused (invalid)', () => {
    for (const name of ['Bash(rm *)', 'a,b', 'a b', '']) {
      expect(claudeRemoteCommand({ ...START, allowedTools: [name] })).toEqual({
        kind: 'failure',
        missing: 'allowed-tools',
      });
    }
  });

  it('[CR-08] a start that continues a conversation names its session, after the allowed tools (valid)', () => {
    const command = commandOf({
      ...START,
      allowedTools: ['mcp__github__get_me'],
      resume: '0b1c2d3e-aaaa-bbbb-cccc-1234567890ab',
    });
    expect(command.slice(-4)).toEqual([
      '--allowedTools',
      'mcp__github__get_me',
      '--resume',
      '0b1c2d3e-aaaa-bbbb-cccc-1234567890ab',
    ]);
    expect(commandOf({ ...START, resume: undefined })).toEqual(commandOf(START));
  });

  it('[CR-09] a session name with a space, a slash, a leading option or no character is refused (invalid, exceptional)', () => {
    for (const resume of ['a b', '../x', '--model', '', 'x'.repeat(65)]) {
      expect(claudeRemoteCommand({ ...START, resume })).toEqual({
        kind: 'failure',
        missing: 'resume',
      });
    }
  });
});
