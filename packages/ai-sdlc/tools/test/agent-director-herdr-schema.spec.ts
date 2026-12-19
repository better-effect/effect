import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import type { Server } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { run as runOp } from '@better-effect/kernel';
import { execOf } from '../agent-director/src/airlocks/exec.ts';
import { contractGaps, MAX_NODES } from '../agent-director/src/contract-gaps.ts';
import { herdrPort } from '../agent-director/src/herdr.ts';
import {
  HERDR_FIELD_NAMES,
  HERDR_METHODS,
  isNotFound,
  toAgent,
  toIntegration,
  toPlace,
} from '../agent-director/src/herdr-decode.ts';
import type { HerdrPort } from '../agent-director/src/ports.ts';
import { herdrStubCommand } from './support/agent-director/herdr-stub.ts';
import { writeStubCommand } from './support/agent-director/stub-command.ts';
import type { StubRule } from './support/agent-director/stub-command.ts';
import { valueOf } from './support/results.ts';

const SCHEMA_FILE = path.join(import.meta.dirname, 'support/agent-director/herdr-schema.json');
const answer = (result: unknown): string => JSON.stringify({ id: 'cli:1', result });
const refusal = (code: string): string =>
  JSON.stringify({ id: 'cli:1', error: { code, message: code } });

const PANE = {
  agent_status: 'unknown',
  cwd: '/repo',
  focused: false,
  pane_id: 'w1:p1',
  revision: 1,
  tab_id: 'w1:t1',
  terminal_id: 't1',
  tokens: {},
  workspace_id: 'w1',
};
const SPLIT_PANE = { ...PANE, pane_id: 'w1:p2', cwd: '/repo/sub' };
const OTHER_TAB_PANE = { ...PANE, pane_id: 'w1:p3', tab_id: 'w1:t2', cwd: '/elsewhere' };
const WORKSPACE = {
  active_tab_id: 'w1:t1',
  agent_status: 'unknown',
  focused: false,
  label: 'slot',
  number: 1,
  pane_count: 1,
  tab_count: 1,
  tokens: {},
  workspace_id: 'w1',
};
const AGENT = {
  agent: 'claude',
  agent_session: { agent: 'claude', kind: 'id', source: 'herdr:claude', value: 'r1' },
  agent_status: 'idle',
  completion_seq: 3,
  focused: false,
  name: 's1',
  pane_id: 'w1:p1',
  revision: 1,
  tab_id: 'w1:t1',
  terminal_id: 't1',
  tokens: {},
  workspace_id: 'w1',
};

function schemaOf(): unknown {
  const parsed: unknown = JSON.parse(readFileSync(SCHEMA_FILE, 'utf8'));
  return parsed;
}

describe('herdr schema alignment: unit tests generated from this BDD description: Given the answers of Herdr 0.9.5 as its api schema describes them, When the Herdr airlock decodes them and the contract check reads the schema, Then each field, method and error code is the one Herdr really uses', () => {
  let folder = '';
  const servers: Server[] = [];

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'ad-hx-'));
  });

  afterEach(() => {
    for (const server of servers.splice(0)) server.close();
    rmSync(folder, { recursive: true, force: true });
  });

  const stubbed = (
    rules: readonly StubRule[],
  ): { readonly port: HerdrPort; readonly calls: () => readonly (readonly string[])[] } => {
    const stub = writeStubCommand(folder, rules);
    return {
      port: herdrPort({ command: stub.command, exec: execOf(process.env) }),
      calls: stub.calls,
    };
  };

  const listening = async (name: string): Promise<string> => {
    const socket = path.join(folder, name);
    const server = createServer();
    servers.push(server);
    await new Promise<void>((resolve) => {
      server.listen(socket, resolve);
    });
    return socket;
  };

  const closed = async (server: Server): Promise<void> => {
    await new Promise<void>((resolve) => {
      server.close(() => {
        resolve();
      });
    });
  };

  it('[ADHX-01] an agent is decoded from agent, agent_status, agent_session.value and completion_seq', () => {
    expect(toAgent(AGENT)).toStrictEqual({
      name: 's1',
      paneId: 'w1:p1',
      kind: 'claude',
      status: 'idle',
      sessionRef: 'r1',
      completionSeq: 3,
    });
    expect(toAgent({ ...AGENT, agent_status: 'blocked', agent_session: null })).toMatchObject({
      status: 'blocked',
      sessionRef: undefined,
    });
  });

  it('[ADHX-02] a key Herdr does not use is not read, and an agent with no name is not ours', () => {
    expect(toAgent({ name: 's1', pane_id: 'p', status: 'idle', kind: 'claude' })).toMatchObject({
      status: 'unknown',
      kind: '',
    });
    expect(toAgent({ ...AGENT, name: null })).toBeUndefined();
    expect(toAgent({ ...AGENT, agent: null })?.kind).toBe('');
  });

  it('[ADHX-03] an integration is decoded from target and state', () => {
    const base = { available: true, command: 'claude', label: 'Claude' };
    expect(toIntegration({ ...base, target: 'claude', state: 'not_installed' })).toStrictEqual({
      kind: 'claude',
      installed: false,
      outdated: false,
    });
    expect(toIntegration({ ...base, target: 'codex', state: 'current' })).toStrictEqual({
      kind: 'codex',
      installed: true,
      outdated: false,
    });
    expect(toIntegration({ ...base, target: 'grok', state: 'outdated' })).toStrictEqual({
      kind: 'grok',
      installed: true,
      outdated: true,
    });
    expect(toIntegration({ ...base, state: 'current' })).toBeUndefined();
  });

  it('[ADHX-04] a workspace gets its root pane and folder from the panes of its active tab', async () => {
    const { port, calls } = stubbed([
      {
        match: ['workspace', 'list'],
        stdout: answer({
          type: 'workspace_list',
          workspaces: [WORKSPACE, { ...WORKSPACE, workspace_id: 'w2', label: 'empty' }],
        }),
      },
      {
        match: ['pane', 'list'],
        stdout: answer({ type: 'pane_list', panes: [OTHER_TAB_PANE, PANE, SPLIT_PANE] }),
      },
    ]);
    expect(valueOf(await runOp(port.workspaces()))).toStrictEqual([
      { workspaceId: 'w1', label: 'slot', rootPaneId: 'w1:p1', cwd: '/repo' },
      { workspaceId: 'w2', label: 'empty', rootPaneId: undefined, cwd: '' },
    ]);
    expect(calls()).toStrictEqual([
      ['workspace', 'list'],
      ['pane', 'list'],
    ]);
  });

  it('[ADHX-05] a created workspace gives the workspace id and the pane id of root_pane', () => {
    const created = { type: 'workspace_created', workspace: WORKSPACE, root_pane: PANE, tab: {} };
    expect(toPlace(created)).toStrictEqual({ workspaceId: 'w1', paneId: 'w1:p1' });
    expect(toPlace({ type: 'workspace_created', workspace: WORKSPACE })).toBeUndefined();
  });

  it('[ADHX-06] a read gives read.text of a pane_read answer', async () => {
    const reading = {
      type: 'pane_read',
      read: {
        format: 'text',
        pane_id: 'w1:p1',
        revision: 4,
        source: 'visible',
        tab_id: 'w1:t1',
        text: 'screen text',
        truncated: false,
        workspace_id: 'w1',
      },
    };
    const { port } = stubbed([{ match: ['agent', 'read'], stdout: answer(reading) }]);
    expect(valueOf(await runOp(port.read('s1', 'recent-unwrapped', 20)))).toBe('screen text');
  });

  it('[ADHX-07] serverRuns reads running from the json of status server, which exits 0 with the server down', async () => {
    const down = {
      status: 'not_running',
      running: false,
      version: null,
      protocol: null,
      socket: '/x/herdr.sock',
    };
    const up = { status: 'running', running: true, version: '0.9.5', protocol: 22, socket: '/x/s' };
    const stoppedPort = stubbed([{ match: ['status', 'server'], stdout: JSON.stringify(down) }]);
    expect(valueOf(await runOp(stoppedPort.port.serverRuns()))).toBe(false);
    expect(stoppedPort.calls()).toStrictEqual([['status', 'server', '--json']]);
    const runningPort = stubbed([{ match: ['status', 'server'], stdout: JSON.stringify(up) }]);
    expect(valueOf(await runOp(runningPort.port.serverRuns()))).toBe(true);
    const garbled = stubbed([{ match: ['status', 'server'], stdout: 'status: running' }]);
    expect(valueOf(await runOp(garbled.port.serverRuns()))).toBe(false);
  });

  it('[ADHX-08] the server id is the identity of the socket file, so a socket made again is another server', async () => {
    const socket = await listening('h.sock');
    const running = { status: 'running', running: true, version: '0.9.5', socket };
    const { port } = stubbed([{ match: ['status', 'server'], stdout: JSON.stringify(running) }]);
    const first = valueOf(await runOp(port.serverID()));
    expect(first).toMatch(/^\d+-\S+$/u);
    expect(valueOf(await runOp(port.serverID()))).toBe(first);
    const [server] = servers;
    if (server !== undefined) await closed(server);
    servers.length = 0;
    await listening('h.sock');
    const second = valueOf(await runOp(port.serverID()));
    expect(second).toMatch(/^\d+-\S+$/u);
    expect(second).not.toBe(first);
  });

  it('[ADHX-09] there is no server id when the server is down, has no socket, or the socket is gone', async () => {
    const down = stubbed([
      { match: ['status', 'server'], stdout: JSON.stringify({ running: false, socket: '/x/s' }) },
    ]);
    expect(valueOf(await runOp(down.port.serverID()))).toBeUndefined();
    const noSocket = stubbed([
      { match: ['status', 'server'], stdout: JSON.stringify({ running: true }) },
    ]);
    expect(valueOf(await runOp(noSocket.port.serverID()))).toBeUndefined();
    const gone = stubbed([
      {
        match: ['status', 'server'],
        stdout: JSON.stringify({ running: true, socket: path.join(folder, 'missing.sock') }),
      },
    ]);
    expect(valueOf(await runOp(gone.port.serverID()))).toBeUndefined();
    const broken = stubbed([{ match: ['status', 'server'], stderr: 'boom', exit: 3 }]);
    expect(valueOf(await runOp(broken.port.serverID()))).toBeUndefined();
  });

  it.each([
    ['not_found', true],
    ['agent_not_found', true],
    ['agent_name_not_found', true],
    ['pane_not_found', true],
    ['workspace_not_found', true],
    ['agent_not_ready', false],
    ['agent_blocked', false],
    ['timeout', false],
    ['', false],
  ])('[ADHX-10] the code %s is a not-found code: %s', (code, expected) => {
    expect(isNotFound(code)).toBe(expected);
  });

  it('[ADHX-11] an agent that Herdr names agent_not_found is undefined and another failure stays a failure', async () => {
    const missing = stubbed([
      { match: ['agent', 'get'], stderr: refusal('agent_not_found'), exit: 1 },
    ]);
    expect(valueOf(await runOp(missing.port.agent('s9')))).toBeUndefined();
    const stalled = stubbed([
      { match: ['agent', 'get'], stderr: refusal('server_unavailable'), exit: 1 },
    ]);
    expect((await runOp(stalled.port.agent('s9'))).kind).toBe('failure');
  });

  it('[ADHX-12] the methods and fields the airlock names all exist in the api schema of Herdr 0.9.5', () => {
    expect(contractGaps(schemaOf(), HERDR_METHODS, HERDR_FIELD_NAMES)).toStrictEqual({
      methods: [],
      fields: [],
    });
  });

  it('[ADHX-13] a method that Herdr 0.9.5 does not have is a gap', () => {
    expect(contractGaps(schemaOf(), ['pane.run', 'pane.wait_output'], ['installed'])).toStrictEqual(
      {
        methods: ['pane.run', 'pane.wait_output'],
        fields: ['installed'],
      },
    );
    expect(HERDR_METHODS).toContain('pane.wait_for_output');
    expect(HERDR_METHODS).not.toContain('pane.run');
    expect(HERDR_FIELD_NAMES).toContain('agent_status');
  });

  it('[ADHX-14] the schema that the Herdr double prints passes the contract check through the airlock', async () => {
    const stub = herdrStubCommand(path.join(folder, 'state.json'));
    const port = herdrPort({
      command: stub.command,
      exec: execOf({ ...process.env, ...stub.env }),
    });
    const schema = valueOf(await runOp(port.schema()));
    expect(contractGaps(schema, HERDR_METHODS, HERDR_FIELD_NAMES)).toStrictEqual({
      methods: [],
      fields: [],
    });
  });

  it('[ADHX-15] a method found after 80000 nodes is still found, and one past MAX_NODES is not', () => {
    const filler = Array.from({ length: 20_000 }, () => ({ a: [1, 2] }));
    const schema = { wanted: { method: 'agent.get' }, filler };
    expect(contractGaps(schema, ['agent.get'], [])).toStrictEqual({ methods: [], fields: [] });
    const huge = {
      wanted: { method: 'agent.get' },
      filler: Array.from({ length: MAX_NODES }, () => [1]),
    };
    expect(contractGaps(huge, ['agent.get'], []).methods).toStrictEqual(['agent.get']);
  });
});
