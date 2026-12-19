import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { run as runOp } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import { execOf } from '../agent-director/src/airlocks/exec.ts';
import { herdrPort } from '../agent-director/src/herdr.ts';
import { toIntegrations } from '../agent-director/src/herdr-decode.ts';
import type { HerdrPort } from '../agent-director/src/ports.ts';
import { writeStubCommand } from './support/agent-director/stub-command.ts';
import type { StubRule } from './support/agent-director/stub-command.ts';
import { valueOf } from './support/results.ts';

const STATUS_TEXT = [
  'pi: not installed (/home/octo/.pi/agent/extensions/herdr-agent-state.ts)',
  'claude: current (/home/octo/.claude/hooks/herdr-agent-state.sh)',
  'codex: outdated (v3 < v4) (/home/octo/.codex/herdr-agent-state.sh)',
  'opencode: needs repair (settings missing) (/home/octo/.config/opencode/plugins/herdr-agent-state.js)',
  'letta (experimental): not installed (/home/octo/.letta/hooks/herdr-agent-session.sh)',
].join('\n');

function failureCode<A>(result: Result<A, { readonly code: string }>): string {
  return result.kind === 'failure' ? result.error.code : `not a failure: ${result.kind}`;
}

describe('herdr text answers: unit tests generated from this BDD description: Given a Herdr 0.9.5 that prints the screen of agent read and the table of integration status as plain text, When the Herdr airlock reads a screen or the integrations, Then the screen is the stdout as it is, the table gives one row for each line that names a target and a known state, and a failure still gives the error code of Herdr', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'ad-ht-'));
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const stubbed = (rules: readonly StubRule[]): HerdrPort =>
    herdrPort({
      command: writeStubCommand(folder, rules).command,
      exec: execOf(process.env),
    });

  it('[ADHT-01] a read gives the stdout of agent read as it is, blank lines and last line without a newline included', async () => {
    const screen = ' ▐▛███▜▌   Claude Code\n\n❯ \n──────\n  bypass permissions on';
    const port = stubbed([{ match: ['agent', 'read'], stdout: screen }]);
    expect(valueOf(await runOp(port.read('s1', 'visible', 40)))).toBe(screen);
  });

  it('[ADHT-02] a screen that looks like json is text, never an answer to decode', async () => {
    const screen = '{"result":{"text":"inner"}}';
    const port = stubbed([{ match: ['agent', 'read'], stdout: screen }]);
    expect(valueOf(await runOp(port.read('s1', 'recent-unwrapped')))).toBe(screen);
  });

  it('[ADHT-03] an empty screen is the empty text', async () => {
    const port = stubbed([{ match: ['agent', 'read'], stdout: '' }]);
    expect(valueOf(await runOp(port.read('s1', 'visible')))).toBe('');
  });

  it('[ADHT-04] a read that Herdr refuses gives its error code from stderr', async () => {
    const refusal = JSON.stringify({
      id: 'cli:agent:read',
      error: { code: 'agent_not_idle', message: 'the agent is working' },
    });
    const port = stubbed([{ match: ['agent', 'read'], stderr: refusal, exit: 1 }]);
    expect(failureCode(await runOp(port.read('s1', 'recent-unwrapped', 60)))).toBe(
      'agent_not_idle',
    );
  });

  it('[ADHT-05] a read that fails with no error body gives a failed code and the text of stderr', async () => {
    const port = stubbed([{ match: ['agent', 'read'], stderr: 'boom', exit: 2 }]);
    const result = await runOp(port.read('s1', 'visible'));
    expect(failureCode(result)).toBe('failed');
    expect(result.kind === 'failure' ? result.error.message : '').toBe('boom');
  });

  it('[ADHT-06] the table of integration status gives each target with its state', async () => {
    const port = stubbed([{ match: ['integration', 'status'], stdout: `${STATUS_TEXT}\n` }]);
    expect(valueOf(await runOp(port.integrations()))).toStrictEqual([
      { kind: 'pi', installed: false, outdated: false },
      { kind: 'claude', installed: true, outdated: false },
      { kind: 'codex', installed: true, outdated: true },
      { kind: 'opencode', installed: true, outdated: true },
      { kind: 'letta', installed: false, outdated: false },
    ]);
  });

  it('[ADHT-07] a line with no target, no state or an unknown state is no row', () => {
    expect(
      toIntegrations(
        [
          '',
          'no colon here',
          ': current (x)',
          'claude: something else (x)',
          'claude:',
          'two words: current (x)',
          'grok: current (/p)',
        ].join('\n'),
      ),
    ).toStrictEqual([{ kind: 'grok', installed: true, outdated: false }]);
  });

  it('[ADHT-08] carriage returns and ansi styling around a line do not hide the state', () => {
    const styled = '\u001B[32mclaude\u001B[0m: current (/p)\r\n';
    expect(toIntegrations(styled)).toStrictEqual([
      { kind: 'claude', installed: true, outdated: false },
    ]);
  });

  it('[ADHT-09] a failing integration status gives its error code and an empty table is no integration', async () => {
    const refusal = JSON.stringify({
      id: 'x',
      error: { code: 'server_not_running', message: 'down' },
    });
    const down = stubbed([{ match: ['integration', 'status'], stderr: refusal, exit: 1 }]);
    expect(failureCode(await runOp(down.integrations()))).toBe('server_not_running');
    const empty = stubbed([{ match: ['integration', 'status'], stdout: '' }]);
    expect(valueOf(await runOp(empty.integrations()))).toStrictEqual([]);
  });
});
