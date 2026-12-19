import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { run as runOp } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import { execOf } from '../agent-director/src/airlocks/exec.ts';
import { HerdrError } from '../agent-director/src/errors.ts';
import { herdrPort } from '../agent-director/src/herdr.ts';
import {
  decodeEnvelope,
  HERDR_FIELD_NAMES,
  HERDR_METHODS,
  statusOf,
  toAgent,
  toForeground,
  toPlace,
} from '../agent-director/src/herdr-decode.ts';
import type { HerdrPort } from '../agent-director/src/ports.ts';
import { writeStubCommand } from './support/agent-director/stub-command.ts';
import type { StubRule } from './support/agent-director/stub-command.ts';
import { valueOf } from './support/results.ts';

const answer = (result: unknown): string => JSON.stringify({ result });
const refusal = (code: string): string => JSON.stringify({ error: { code, message: code } });
const AGENT = { name: 's1', pane_id: 'w1:p1', kind: 'claude', status: 'idle', agent_session: 'r1' };
const PLACE = {
  workspace: { workspace_id: 'w1', label: 'slot', cwd: '/repo' },
  root_pane: { pane_id: 'w1:p1' },
};

function errorOf<A, E>(result: Result<A, E>): E {
  return result.kind === 'failure'
    ? result.error
    : unreachable(`expected a failure, got ${result.kind}`);
}

describe('herdr airlock: unit tests generated from this BDD description: Given a stub herdr, When each port method runs, Then it sends the arguments of §A5 and maps each answer and error', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'ad-herdr-'));
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const stubbed = (
    rules: readonly StubRule[],
    options: { readonly timeout?: number; readonly words?: readonly string[] } = {},
  ): { readonly port: HerdrPort; readonly calls: () => readonly (readonly string[])[] } => {
    const stub = writeStubCommand(folder, rules);
    const command = [...stub.command, ...(options.words ?? [])];
    const exec = execOf(process.env);
    const port = herdrPort({
      command,
      exec,
      ...(options.timeout === undefined ? {} : { timeout: options.timeout }),
    });
    return { port, calls: stub.calls };
  };

  const failureOf = async <A>(source: Op<A, HerdrError>): Promise<HerdrError> =>
    errorOf(await runOp(source));

  it('[ADH-01] createWorkspace sends the folder, label, no focus and each env value, and gives the ids', async () => {
    const { port, calls } = stubbed([{ match: ['workspace', 'create'], stdout: answer(PLACE) }]);
    const place = valueOf(
      await runOp(port.createWorkspace({ cwd: '/repo', label: 'slot', env: { A: '1', B: '2' } })),
    );
    expect(place).toStrictEqual({ workspaceId: 'w1', paneId: 'w1:p1' });
    expect(calls()).toStrictEqual([
      [
        'workspace',
        'create',
        '--cwd',
        '/repo',
        '--label',
        'slot',
        '--no-focus',
        '--env',
        'A=1',
        '--env',
        'B=2',
      ],
    ]);
  });

  it('[ADH-02] startAgent puts the harness arguments after the double dash and returns the agent', async () => {
    const { port, calls } = stubbed([
      { match: ['agent', 'start'], stdout: answer({ agent: AGENT }) },
    ]);
    const started = await runOp(
      port.startAgent({
        name: 's1',
        kind: 'claude',
        paneId: 'w1:p1',
        args: ['--model', 'claude-sonnet-5-5'],
        timeout: 120_000,
      }),
    );
    expect(valueOf(started)).toStrictEqual({
      name: 's1',
      paneId: 'w1:p1',
      kind: 'claude',
      status: 'idle',
      sessionRef: 'r1',
      completionSeq: undefined,
    });
    expect(calls()).toStrictEqual([
      [
        'agent',
        'start',
        's1',
        '--kind',
        'claude',
        '--pane',
        'w1:p1',
        '--timeout',
        '120000',
        '--',
        '--model',
        'claude-sonnet-5-5',
      ],
    ]);
  });

  it('[ADH-03] prompt sends the text and never the wait flag', async () => {
    const { port, calls } = stubbed([{ match: ['agent', 'prompt'], stdout: answer({}) }]);
    valueOf(await runOp(port.prompt('s1', 'hello there')));
    expect(calls()).toStrictEqual([['agent', 'prompt', 's1', 'hello there']]);
  });

  it('[ADH-04] an agent that Herdr does not know is undefined, and a known one is decoded', async () => {
    const missing = stubbed([{ match: ['agent', 'get'], stderr: refusal('not_found'), exit: 1 }]);
    expect(valueOf(await runOp(missing.port.agent('s9')))).toBeUndefined();
    const known = stubbed([{ match: ['agent', 'get'], stdout: answer({ agent: AGENT }) }]);
    expect(valueOf(await runOp(known.port.agent('s1')))?.status).toBe('idle');
  });

  it('[ADH-05] an error envelope with agent_not_ready gives a HerdrError with that code', async () => {
    const { port } = stubbed([
      { match: ['agent', 'prompt'], stderr: refusal('agent_not_ready'), exit: 1 },
    ]);
    const failure = await failureOf(port.prompt('s1', 'go'));
    expect(failure).toBeInstanceOf(HerdrError);
    expect(failure.code).toBe('agent_not_ready');
  });

  it('[ADH-06] stdout that is not JSON gives the code bad-json, and a failed exit with no envelope gives failed', async () => {
    const garbled = stubbed([{ match: ['agent', 'list'], stdout: 'not json at all' }]);
    expect((await failureOf(garbled.port.agents())).code).toBe('bad-json');
    const broken = stubbed([{ match: ['agent', 'list'], stderr: 'boom', exit: 2 }]);
    const failure = await failureOf(broken.port.agents());
    expect(failure.code).toBe('failed');
    expect(failure.message).toBe('boom');
  });

  it('[ADH-07] a missing program gives the code not-installed', async () => {
    const port = herdrPort({
      command: [path.join(folder, 'no-such-herdr')],
      exec: execOf(process.env),
    });
    expect((await failureOf(port.version())).code).toBe('not-installed');
    const empty = herdrPort({ command: [], exec: execOf(process.env) });
    expect((await failureOf(empty.serverRuns())).code).toBe('not-installed');
  });

  it('[ADH-08] no answer within the time limit gives the code no-answer', async () => {
    const { port } = stubbed([{ match: ['agent', 'list'], stdout: answer({}), delay: 3000 }], {
      timeout: 100,
    });
    expect((await failureOf(port.agents())).code).toBe('no-answer');
  });

  it('[ADH-09] a command of two words keeps both before the arguments of each call', async () => {
    const { port, calls } = stubbed(
      [{ match: ['--machine', 'box', 'agent', 'list'], stdout: answer({ agents: [AGENT] }) }],
      { words: ['--machine', 'box'] },
    );
    const agents = valueOf(await runOp(port.agents()));
    expect(agents.map((agent) => agent.name)).toStrictEqual(['s1']);
    expect(calls()).toStrictEqual([['--machine', 'box', 'agent', 'list']]);
  });

  it('[ADH-10] an unknown status text decodes to unknown and a known one stays', () => {
    expect(statusOf('thinking')).toBe('unknown');
    expect(statusOf(undefined)).toBe('unknown');
    expect(statusOf('blocked')).toBe('blocked');
    expect(toAgent({ name: 'a', pane_id: 'p', status: 'thinking' })?.status).toBe('unknown');
    expect(toAgent({ name: 'a' })).toBeUndefined();
    expect(toPlace({ workspace: { workspace_id: 'w' } })).toBeUndefined();
    expect(toPlace(PLACE)).toStrictEqual({ workspaceId: 'w1', paneId: 'w1:p1' });
    expect(HERDR_METHODS).toHaveLength(11);
    expect(HERDR_METHODS).toContain('pane.process_info');
    expect(HERDR_FIELD_NAMES).toContain('completion_seq');
  });

  it('[ADH-11] an envelope without a result is bad-json, an error envelope keeps its code, a result is ok', () => {
    expect(decodeEnvelope('{"other":1}')).toBe('bad-json');
    expect(decodeEnvelope('[1]')).toBe('bad-json');
    expect(decodeEnvelope('')).toBe('bad-json');
    expect(decodeEnvelope(refusal('not_found'))).toStrictEqual({
      error: { code: 'not_found', message: 'not_found' },
    });
    expect(decodeEnvelope(answer(7))).toStrictEqual({ ok: 7 });
  });

  it('[ADH-12] the other methods send the arguments of §A5 and decode their answers', async () => {
    const { port, calls } = stubbed([
      { match: ['--version'], stdout: 'herdr 1.2.3\n' },
      { match: ['status', 'server'], stdout: answer({ server: { pid: process.pid } }) },
      { match: ['api', 'schema'], stdout: answer({ methods: ['agent.get'] }) },
      {
        match: ['integration', 'status'],
        stdout: answer({ integrations: [{ kind: 'claude', installed: true, outdated: false }] }),
      },
      { match: ['integration', 'install'], stdout: answer({}) },
      { match: ['workspace', 'list'], stdout: answer({ workspaces: [PLACE.workspace] }) },
      { match: ['workspace', 'close'], stdout: answer({}) },
      { match: ['workspace', 'rename'], stdout: answer({}) },
      { match: ['pane', 'run'], stdout: answer({}) },
      { match: ['pane', 'wait-output'], stdout: answer({}) },
      { match: ['pane', 'report-metadata'], stdout: answer({}) },
      { match: ['agent', 'send-keys'], stdout: answer({}) },
      { match: ['agent', 'read'], stdout: answer({ text: 'ready' }) },
      { match: ['notification', 'show'], stdout: answer({}) },
    ]);
    expect(valueOf(await runOp(port.version()))).toBe('1.2.3');
    expect(valueOf(await runOp(port.serverRuns()))).toBe(true);
    expect(valueOf(await runOp(port.serverID()))).toMatch(
      new RegExp(`^${String(process.pid)}@.+`, 'u'),
    );
    expect(valueOf(await runOp(port.schema()))).toStrictEqual({ methods: ['agent.get'] });
    expect(valueOf(await runOp(port.integrations()))).toStrictEqual([
      { kind: 'claude', installed: true, outdated: false },
    ]);
    valueOf(await runOp(port.installIntegration('codex')));
    expect(valueOf(await runOp(port.workspaces()))).toStrictEqual([
      { workspaceId: 'w1', label: 'slot', rootPaneId: undefined, cwd: '/repo' },
    ]);
    valueOf(await runOp(port.closeWorkspace('w1')));
    valueOf(await runOp(port.renameWorkspace('w1', 'new')));
    valueOf(await runOp(port.runInPane('w1:p1', 'echo hi')));
    valueOf(await runOp(port.waitOutput('w1:p1', 'hi', 5000)));
    valueOf(await runOp(port.setToken('w1:p1', 'summary', '#1 plan')));
    valueOf(await runOp(port.sendKeys('s1', ['ctrl+c', 'ctrl+c'])));
    expect(valueOf(await runOp(port.read('s1', 'visible', 40)))).toBe('ready');
    valueOf(await runOp(port.notify('title', 'body')));
    expect(calls()).toStrictEqual([
      ['--version'],
      ['status', 'server'],
      ['status', 'server'],
      ['api', 'schema', '--json'],
      ['integration', 'status'],
      ['integration', 'install', 'codex'],
      ['workspace', 'list'],
      ['workspace', 'close', 'w1'],
      ['workspace', 'rename', 'w1', 'new'],
      ['pane', 'run', 'w1:p1', 'echo hi'],
      ['pane', 'wait-output', 'w1:p1', '--match', 'hi', '--timeout', '5000'],
      [
        'pane',
        'report-metadata',
        'w1:p1',
        '--source',
        'agent-director',
        '--token',
        'summary=#1 plan',
      ],
      ['agent', 'send-keys', 's1', 'ctrl+c', 'ctrl+c'],
      ['agent', 'read', 's1', '--source', 'visible', '--lines', '40'],
      ['notification', 'show', 'title', '--body', 'body', '--sound', 'request'],
    ]);
  });

  it('[ADH-13] a server that is down gives false, no id, and a read without lines sends no lines flag', async () => {
    const { port, calls } = stubbed([
      { match: ['status', 'server'], stderr: 'not running', exit: 1 },
      { match: ['agent', 'read'], stdout: JSON.stringify({ result: 'plain text' }) },
    ]);
    expect(valueOf(await runOp(port.serverRuns()))).toBe(false);
    expect(valueOf(await runOp(port.serverID()))).toBeUndefined();
    expect(valueOf(await runOp(port.read('s1', 'detection')))).toBe('plain text');
    expect(calls().at(-1)).toStrictEqual(['agent', 'read', 's1', '--source', 'detection']);
  });

  it('[ADH-14] an answer with no usable value is bad-json for the call that needs it', async () => {
    const { port } = stubbed([
      { match: ['workspace', 'create'], stdout: answer({ workspace: {} }) },
      { match: ['api', 'schema'], stdout: 'nope' },
      { match: ['agent', 'start'], stdout: answer({}) },
    ]);
    const input = { cwd: '/r', label: 'l', env: {} };
    expect((await failureOf(port.createWorkspace(input))).code).toBe('bad-json');
    expect((await failureOf(port.schema())).code).toBe('bad-json');
    const start = { name: 's', kind: 'claude' as const, paneId: 'p', args: [], timeout: 1000 };
    expect((await failureOf(port.startAgent(start))).code).toBe('bad-json');
  });

  it('[ADH-15] the server id is the pid with the start time of the process, so a pid used again is another server', async () => {
    const { port } = stubbed([
      { match: ['status', 'server'], stdout: answer({ server: { pid: process.pid } }) },
    ]);
    const first = valueOf(await runOp(port.serverID()));
    const second = valueOf(await runOp(port.serverID()));
    expect(first).toMatch(new RegExp(`^${String(process.pid)}@\\S+`, 'u'));
    expect(second).toBe(first);
    const gone = stubbed([
      { match: ['status', 'server'], stdout: answer({ server: { pid: 2_147_483_000 } }) },
    ]);
    expect(valueOf(await runOp(gone.port.serverID()))).toBeUndefined();
  });

  it('[ADH-16] foreground names the programs in the foreground of a pane and says nothing when Herdr cannot tell', async () => {
    const { port, calls } = stubbed([
      {
        match: ['pane', 'process-info'],
        stdout: answer({
          foreground_processes: [
            { pid: 1, name: 'zsh' },
            { pid: 2, cmdline: ['/bin/vim', 'a'] },
          ],
        }),
      },
    ]);
    expect(valueOf(await runOp(port.foreground('w1:p1')))).toStrictEqual(['zsh', '/bin/vim']);
    expect(calls()).toStrictEqual([['pane', 'process-info', '--pane', 'w1:p1']]);
    expect(toForeground({ process_info: { processes: [{ name: 'bash' }] } })).toStrictEqual([
      'bash',
    ]);
    expect(toForeground({ foreground_processes: [] })).toStrictEqual([]);
    expect(toForeground({ shell_pid: 4 })).toBeUndefined();
    expect(toForeground('nope')).toBeUndefined();
    expect(toForeground({ foreground_processes: [{ pid: 3 }] })).toBeUndefined();
    const missing = stubbed([{ match: ['pane', 'process-info'], stdout: refusal('not_found') }]);
    expect((await failureOf(missing.port.foreground('w9:p9'))).code).toBe('not_found');
  });
});
