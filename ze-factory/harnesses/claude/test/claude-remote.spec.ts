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
    expect(commandOf({ ...START, prompt: ' go ' }).at(-1)).toBe('go');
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
});
