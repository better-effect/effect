import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { run as runOp } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import { execOf } from '../agent-director/src/airlocks/exec.ts';
import { herdrPort } from '../agent-director/src/herdr.ts';
import { decodeEnvelope } from '../agent-director/src/herdr-decode.ts';
import type { HerdrPort } from '../agent-director/src/ports.ts';
import { sampleOrder } from './support/agent-director/fixtures.ts';
import { herdrStubCommand } from './support/agent-director/herdr-stub.ts';
import type { StubScript } from './support/agent-director/herdr-stub.ts';
import { valueOf } from './support/results.ts';

const LIMIT = 10_000;

function failureCode<A>(result: Result<A, { readonly code: string }>): string {
  return result.kind === 'failure' ? result.error.code : `not a failure: ${result.kind}`;
}

describe('herdr stub: unit tests generated from this BDD description: Given the Herdr double, When the Herdr airlock drives it, Then it answers as Herdr would and keeps its state between calls', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'ad-herdr-stub-'));
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const driven = (
    script?: StubScript,
  ): { readonly port: HerdrPort; readonly stateFile: string; readonly resultFile: string } => {
    const stateFile = path.join(folder, 'state.json');
    const scriptFile = script === undefined ? undefined : path.join(folder, 'script.json');
    if (scriptFile !== undefined) writeFileSync(scriptFile, JSON.stringify(script));
    const stub = herdrStubCommand(stateFile, scriptFile);
    const exec = execOf({ ...process.env, ...stub.env });
    return {
      port: herdrPort({ command: stub.command, exec, timeout: LIMIT }),
      stateFile,
      resultFile: path.join(folder, 'result.json'),
    };
  };

  const started = async (port: HerdrPort, name = 's1'): Promise<string> => {
    const place = valueOf(
      await runOp(port.createWorkspace({ cwd: '/repo', label: name, env: { K: 'v' } })),
    );
    const agent = await runOp(
      port.startAgent({
        name,
        kind: 'claude',
        paneId: place.paneId,
        args: ['--model', 'claude-sonnet-5-5'],
        timeout: 1000,
      }),
    );
    expect(valueOf(agent).status).toBe('idle');
    return place.paneId;
  };

  it('[ADHS-01] create, start, prompt and get walk the agent to working and then idle', async () => {
    const { port } = driven({ s1: { statuses: ['working', 'idle'], screen: 'busy' } });
    await started(port);
    expect(valueOf(await runOp(port.read('s1', 'visible')))).toBe(
      'herdr-double model claude-sonnet-5-5\n',
    );
    valueOf(await runOp(port.prompt('s1', 'do the work')));
    expect(valueOf(await runOp(port.agent('s1')))?.status).toBe('working');
    expect(valueOf(await runOp(port.agent('s1')))?.status).toBe('idle');
    expect(valueOf(await runOp(port.read('s1', 'recent-unwrapped')))).toBe('busy');
  });

  it('[ADHS-02] the environment line prints ad-env-ok with its nonce in the pane', async () => {
    const { port } = driven();
    const pane = await started(port);
    valueOf(await runOp(port.runInPane(pane, "export A=1; printf 'ad-env-ok-n0nce\\n'")));
    valueOf(await runOp(port.waitOutput(pane, 'ad-env-ok-n0nce', 1000)));
    expect(failureCode(await runOp(port.waitOutput(pane, 'other text', 1000)))).toBe('timeout');
  });

  it('[ADHS-03] an unknown command answers with an error envelope and exit 1', async () => {
    const stub = herdrStubCommand(path.join(folder, 'state.json'));
    const exec = execOf({ ...process.env, ...stub.env });
    const [program = '', ...words] = stub.command;
    const output = valueOf(
      await runOp(exec({ command: program, args: [...words, 'bogus', 'thing'], timeout: LIMIT })),
    );
    expect(output.code).toBe(1);
    expect(decodeEnvelope(output.stderr)).toStrictEqual({
      error: { code: 'unknown_command', message: 'unknown command bogus thing' },
    });
    const { port } = driven();
    expect(valueOf(await runOp(port.version()))).toBe('0.0.0-stub');
    expect(valueOf(await runOp(port.serverRuns()))).toBe(true);
    const id = valueOf(await runOp(port.serverID()));
    expect(id).toMatch(/^\d+-\S+$/u);
    expect(valueOf(await runOp(port.serverID()))).toBe(id);
  });

  it('[ADHS-04] the state is kept in the file between calls', async () => {
    const { port, stateFile } = driven();
    await started(port);
    const workspaces = valueOf(await runOp(port.workspaces()));
    expect(workspaces).toStrictEqual([
      { workspaceId: 'w1', label: 's1', rootPaneId: 'w1:p1', cwd: '/repo' },
    ]);
    valueOf(await runOp(port.setToken('w1:p1', 'summary', '#1 plan')));
    valueOf(await runOp(port.renameWorkspace('w1', 'renamed')));
    expect(readFileSync(stateFile, 'utf8')).toContain('"w1:p1:summary":"#1 plan"');
    valueOf(await runOp(port.closeWorkspace('w1')));
    expect(valueOf(await runOp(port.workspaces()))).toStrictEqual([]);
    expect(valueOf(await runOp(port.agents())).map((agent) => agent.name)).toStrictEqual(['s1']);
  });

  it('[ADHS-05] a scripted agent_not_ready leaves the dialog on the screen and the agent blocked', async () => {
    const { port } = driven({
      s1: { statuses: [], notReady: { screen: 'Do you trust this folder? (enter)' } },
    });
    await started(port);
    expect(failureCode(await runOp(port.prompt('s1', 'go')))).toBe('agent_not_ready');
    expect(valueOf(await runOp(port.agent('s1')))?.status).toBe('blocked');
    expect(valueOf(await runOp(port.read('s1', 'visible')))).toBe(
      'Do you trust this folder? (enter)',
    );
  });

  it('[ADHS-06] the scripted result file is written when the last status is reached', async () => {
    const { port, resultFile } = driven({
      s1: {
        statuses: ['working', 'idle'],
        result: { path: path.join(folder, 'result.json'), text: '{"ok":1}' },
      },
    });
    await started(port);
    valueOf(await runOp(port.prompt('s1', 'work')));
    valueOf(await runOp(port.agent('s1')));
    expect(existsSync(resultFile)).toBe(false);
    valueOf(await runOp(port.agent('s1')));
    expect(readFileSync(resultFile, 'utf8')).toBe('{"ok":1}');
  });

  it('[ADHS-09] a scripted model double reads the work order named in the prompt and writes the result and its body', async () => {
    const { port } = driven({ s1: { statuses: ['working', 'idle'], modelDouble: 'handoff' } });
    const runDir = path.join(folder, 'run-1');
    mkdirSync(runDir);
    const order = sampleOrder({ runId: 'run-1', runDir });
    writeFileSync(path.join(runDir, 'work-order.json'), JSON.stringify(order));
    await started(port);
    valueOf(await runOp(port.prompt('s1', `read the file ${runDir}/work-order.md`)));
    const result: unknown = JSON.parse(readFileSync(path.join(runDir, 'result.json'), 'utf8'));
    expect(result).toMatchObject({ runId: 'run-1', outcome: 'handed-off' });
    expect(readFileSync(path.join(runDir, 'bodies/0.md'), 'utf8')).toContain('PLAN READY');
  });

  it('[ADHS-10] a model double without a work order file writes nothing and the prompt still works', async () => {
    const { port } = driven({ s1: { statuses: ['working'], modelDouble: 'handoff' } });
    await started(port);
    valueOf(await runOp(port.prompt('s1', `read the file ${folder}/nowhere/work-order.md`)));
    expect(existsSync(path.join(folder, 'nowhere', 'result.json'))).toBe(false);
  });

  it('[ADHS-07] a clear command gives a new session reference and two ctrl+c keys remove the agent', async () => {
    const { port } = driven();
    await started(port);
    const before = valueOf(await runOp(port.agent('s1')))?.sessionRef;
    valueOf(await runOp(port.prompt('s1', '/clear')));
    const after = valueOf(await runOp(port.agent('s1')))?.sessionRef;
    expect(after).not.toBe(before);
    valueOf(await runOp(port.sendKeys('s1', ['ctrl+c', 'ctrl+c'])));
    expect(valueOf(await runOp(port.agent('s1')))).toBeUndefined();
    expect(failureCode(await runOp(port.sendKeys('s1', ['esc'])))).toBe('agent_not_found');
  });

  it('[ADHS-08] integrations start not installed and an install is kept', async () => {
    const { port } = driven();
    const before = valueOf(await runOp(port.integrations()));
    expect(before.map((entry) => entry.installed)).toStrictEqual([false, false, false, false]);
    valueOf(await runOp(port.installIntegration('codex')));
    const after = valueOf(await runOp(port.integrations()));
    expect(after.find((entry) => entry.kind === 'codex')?.installed).toBe(true);
    expect(
      failureCode(
        await runOp(
          port.startAgent({ name: 'x', kind: 'grok', paneId: 'nope', args: [], timeout: 1000 }),
        ),
      ),
    ).toBe('pane_not_found');
  });
});
