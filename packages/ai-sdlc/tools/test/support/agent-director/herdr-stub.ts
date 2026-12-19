import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { argv, env, exit, stderr, stdout } from 'node:process';
import type { Command } from '../../../agent-director/src/model.ts';
import { isDoubleOrder, modelDouble } from './model-double.ts';
import type { DoubleScript } from './model-double.ts';

export interface StubWorkspace {
  workspaceId: string;
  paneId: string;
  label: string;
  cwd: string;
}

export interface StubAgent {
  name: string;
  paneId: string;
  kind: string;
  status: string;
  sessionRef: string;
  completionSeq: number;
  screen: string;
  model: string;
  queue: string[];
}

export interface HerdrStubState {
  counter: number;
  workspaces: StubWorkspace[];
  agents: StubAgent[];
  panes: Record<string, string>;
  tokens: Record<string, string>;
  installed: string[];
  prompts: { name: string; text: string }[];
}

export interface StubScriptEntry {
  readonly statuses: readonly string[];
  readonly screen?: string;
  readonly result?: { readonly path: string; readonly text: string };
  readonly notReady?: { readonly screen: string };
  readonly modelDouble?: DoubleScript;
}

export type StubScript = Readonly<Record<string, StubScriptEntry>>;

export const HERDR_STUB_STATE = 'HERDR_STUB_STATE';
export const HERDR_STUB_SCRIPT = 'HERDR_STUB_SCRIPT';
export const STUB_VERSION = 'herdr 0.0.0-stub';
export const STUB_SCHEMA_FILE = path.join(import.meta.dirname, 'herdr-schema.json');
export const STUB_KINDS: readonly string[] = Object.freeze(['claude', 'codex', 'opencode', 'grok']);
const CLEAR_COMMANDS: readonly string[] = Object.freeze(['/clear', '/new']);
const EXIT_KEYS: readonly string[] = Object.freeze(['ctrl+c', 'ctrl+c']);

export function emptyStubState(): HerdrStubState {
  return {
    counter: 0,
    workspaces: [],
    agents: [],
    panes: {},
    tokens: {},
    installed: [],
    prompts: [],
  };
}

export function herdrStubCommand(
  stateFile: string,
  scriptFile?: string,
): { command: Command; env: Readonly<Record<string, string>> } {
  return {
    command: [process.execPath, import.meta.filename],
    env: {
      [HERDR_STUB_STATE]: stateFile,
      ...(scriptFile === undefined ? {} : { [HERDR_STUB_SCRIPT]: scriptFile }),
    },
  };
}

interface Reply {
  readonly out?: unknown;
  readonly raw?: unknown;
  readonly error?: { readonly code: string; readonly message: string };
}

const fail = (code: string, message: string): Reply => ({ error: { code, message } });
const good = (type: string, body: Record<string, unknown> = {}): Reply => ({
  out: { type, ...body },
});
const bare = (raw: unknown): Reply => ({ raw });

function isRecordLike(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStubState(value: unknown): value is HerdrStubState {
  return (
    isRecordLike(value) &&
    Array.isArray(value['workspaces']) &&
    Array.isArray(value['agents']) &&
    Array.isArray(value['installed']) &&
    Array.isArray(value['prompts']) &&
    isRecordLike(value['panes']) &&
    isRecordLike(value['tokens'])
  );
}

function isScript(value: unknown): value is StubScript {
  return isRecordLike(value);
}

function loadState(file: string): HerdrStubState {
  const parsed: unknown = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined;
  return isStubState(parsed) ? parsed : emptyStubState();
}

function loadScript(file: string | undefined): StubScript {
  const parsed: unknown =
    file !== undefined && existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined;
  return isScript(parsed) ? parsed : {};
}

function valueOf(args: readonly string[], flag: string): string | undefined {
  const at = args.indexOf(flag);
  return at < 0 ? undefined : args[at + 1];
}

function spaceOf(pane: string): string {
  return pane.split(':')[0] ?? '';
}

function paneJSON(pane: string, cwd: string): Record<string, unknown> {
  const space = spaceOf(pane);
  return {
    agent_status: 'unknown',
    cwd,
    focused: false,
    pane_id: pane,
    revision: 1,
    tab_id: `${space}:t1`,
    terminal_id: `t-${pane}`,
    tokens: {},
    workspace_id: space,
  };
}

function workspaceJSON(place: StubWorkspace): Record<string, unknown> {
  return {
    active_tab_id: `${place.workspaceId}:t1`,
    agent_status: 'unknown',
    focused: false,
    label: place.label,
    number: 1,
    pane_count: 1,
    tab_count: 1,
    tokens: {},
    workspace_id: place.workspaceId,
  };
}

function agentJSON(agent: StubAgent): Record<string, unknown> {
  return {
    ...paneJSON(agent.paneId, ''),
    agent: agent.kind,
    agent_status: agent.status,
    agent_session: {
      agent: agent.kind,
      kind: 'id',
      source: `herdr:${agent.kind}`,
      value: agent.sessionRef,
    },
    completion_seq: agent.completionSeq,
    name: agent.name,
  };
}

function nextID(state: HerdrStubState, prefix: string): string {
  state.counter += 1;
  return `${prefix}${String(state.counter)}`;
}

function modelOf(args: readonly string[]): string {
  const at = args.findIndex((word) => word === '--model' || word === '-m');
  return at < 0 ? '' : (args[at + 1] ?? '');
}

interface Context {
  readonly socket: string;
  readonly state: HerdrStubState;
  readonly script: StubScript;
  readonly args: readonly string[];
}

type Handler = (context: Context) => Reply;

function workspaceCreate({ state, args }: Context): Reply {
  const id = nextID(state, 'w');
  const place: StubWorkspace = {
    workspaceId: id,
    paneId: `${id}:p1`,
    label: valueOf(args, '--label') ?? '',
    cwd: valueOf(args, '--cwd') ?? '',
  };
  state.workspaces.push(place);
  state.panes[place.paneId] = '';
  return good('workspace_created', {
    workspace: workspaceJSON(place),
    root_pane: paneJSON(place.paneId, place.cwd),
    tab: { tab_id: `${id}:t1`, workspace_id: id },
  });
}

function workspaceList({ state }: Context): Reply {
  return good('workspace_list', { workspaces: state.workspaces.map(workspaceJSON) });
}

function paneList({ state }: Context): Reply {
  return good('pane_list', {
    panes: state.workspaces.map((place) => paneJSON(place.paneId, place.cwd)),
  });
}

function workspaceClose({ state, args }: Context): Reply {
  const before = state.workspaces.length;
  state.workspaces = state.workspaces.filter((place) => place.workspaceId !== args[2]);
  return state.workspaces.length < before
    ? good('ok')
    : fail('workspace_not_found', `no workspace ${args[2] ?? ''}`);
}

function workspaceRename({ state, args }: Context): Reply {
  const place = state.workspaces.find((candidate) => candidate.workspaceId === args[2]);
  if (place === undefined) return fail('workspace_not_found', `no workspace ${args[2] ?? ''}`);
  place.label = args[3] ?? '';
  return good('workspace_info', { workspace: workspaceJSON(place) });
}

function paneRun({ state, args }: Context): Reply {
  const pane = args[2] ?? '';
  const command = args[3] ?? '';
  if (!(pane in state.panes)) return fail('pane_not_found', `no pane ${pane}`);
  const nonce = /ad-env-(?:%s-|ok-)([A-Za-z0-9]+)/u.exec(command)?.[1];
  if (command.includes('ad-env-')) {
    state.panes[pane] = `ad-env-ok-${nonce ?? 'nonce'}\n`;
  }
  return good('ok');
}

function paneWait({ state, args }: Context): Reply {
  const pane = args[2] ?? '';
  const text = valueOf(args, '--match') ?? '';
  return (state.panes[pane] ?? '').includes(text)
    ? good('output_matched', { pane_id: pane })
    : fail('timeout', `no output ${text} in ${pane}`);
}

function paneProcessInfo({ state, args }: Context): Reply {
  const pane = valueOf(args, '--pane') ?? '';
  if (!(pane in state.panes)) return fail('pane_not_found', `no pane ${pane}`);
  const agent = state.agents.find((known) => known.paneId === pane);
  return good('pane_process_info', {
    process_info: {
      pane_id: pane,
      foreground_processes: [{ pid: 1, name: agent === undefined ? 'zsh' : agent.kind }],
    },
  });
}

function paneToken({ state, args }: Context): Reply {
  const [name = '', value = ''] = (valueOf(args, '--token') ?? '').split('=');
  state.tokens[`${args[2] ?? ''}:${name}`] = value;
  return good('ok');
}

function agentStart({ state, args }: Context): Reply {
  const [name = '', pane = ''] = [args[2], valueOf(args, '--pane')];
  if (!(pane in state.panes)) return fail('pane_not_found', `no pane ${pane}`);
  const model = modelOf(args);
  const agent: StubAgent = {
    name,
    paneId: pane,
    kind: valueOf(args, '--kind') ?? '',
    status: 'idle',
    sessionRef: nextID(state, 'sess-'),
    completionSeq: 0,
    screen: `herdr-double model ${model}\n`,
    model,
    queue: [],
  };
  state.agents = [...state.agents.filter((known) => known.name !== name), agent];
  return good('agent_started', { agent: agentJSON(agent), argv: [] });
}

function agentList({ state }: Context): Reply {
  return good('agent_list', { agents: state.agents.map(agentJSON) });
}

function writeResult(entry: StubScriptEntry): void {
  if (entry.result !== undefined) writeFileSync(entry.result.path, entry.result.text);
}

function isTarget(agent: StubAgent, target: string | undefined): boolean {
  return agent.name === target || agent.paneId === target;
}

function agentGet({ state, script, args }: Context): Reply {
  const agent = state.agents.find((known) => isTarget(known, args[2]));
  if (agent === undefined) return fail('agent_not_found', `no agent ${args[2] ?? ''}`);
  const next = agent.queue.shift();
  if (next !== undefined) {
    agent.status = next;
    agent.completionSeq += next === 'idle' || next === 'done' ? 1 : 0;
    const entry = script[agent.name];
    if (agent.queue.length === 0 && entry !== undefined) writeResult(entry);
  }
  return good('agent_info', { agent: agentJSON(agent) });
}

function agentRead({ state, args }: Context): Reply {
  const agent = state.agents.find((known) => known.name === args[2]);
  return agent === undefined
    ? fail('agent_not_found', `no agent ${args[2] ?? ''}`)
    : good('pane_read', {
        read: {
          format: 'text',
          pane_id: agent.paneId,
          revision: 1,
          source: valueOf(args, '--source') ?? 'visible',
          tab_id: `${spaceOf(agent.paneId)}:t1`,
          text: agent.screen,
          truncated: false,
          workspace_id: spaceOf(agent.paneId),
        },
      });
}

function agentPrompt({ state, script, args }: Context): Reply {
  const agent = state.agents.find((known) => known.name === args[2]);
  if (agent === undefined) return fail('agent_not_found', `no agent ${args[2] ?? ''}`);
  const text = args[3] ?? '';
  const entry = script[agent.name];
  if (entry?.notReady !== undefined) {
    agent.status = 'blocked';
    agent.screen = entry.notReady.screen;
    return fail('agent_not_ready', 'the agent waits for a person');
  }
  state.prompts.push({ name: agent.name, text });
  if (CLEAR_COMMANDS.includes(text)) return clearAgent(state, agent);
  const turn = state.prompts.filter(
    (prompt) => prompt.name === agent.name && !CLEAR_COMMANDS.includes(prompt.text),
  ).length;
  runModelDouble(text, entry, turn);
  return workAgent(agent, entry);
}

const ORDER_FILE = /(\/\S+?)\/work-order(?:-\d+)?\.md/u;

function runModelDouble(text: string, entry: StubScriptEntry | undefined, turn: number): void {
  const dir = ORDER_FILE.exec(text)?.[1];
  const script = entry?.modelDouble;
  if (dir === undefined || script === undefined) return;
  const orderFile = path.join(dir, 'work-order.json');
  if (!existsSync(orderFile)) return;
  const parsed: unknown = JSON.parse(readFileSync(orderFile, 'utf8'));
  if (!isDoubleOrder(parsed)) return;
  const output = modelDouble(parsed, script, turn);
  for (const [file, body] of Object.entries(output.files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), body);
  }
  if (output.result !== undefined) writeFileSync(path.join(dir, 'result.json'), output.result);
}

function clearAgent(state: HerdrStubState, agent: StubAgent): Reply {
  agent.sessionRef = nextID(state, 'sess-');
  agent.status = 'idle';
  return good('agent_prompted', { agent: agentJSON(agent) });
}

function workAgent(agent: StubAgent, entry: StubScriptEntry | undefined): Reply {
  agent.status = 'working';
  agent.queue = [...(entry?.statuses ?? [])];
  agent.screen = entry?.screen ?? agent.screen;
  return good('agent_prompted', { agent: agentJSON(agent) });
}

function agentKeys({ state, args }: Context): Reply {
  const keys = args.slice(3);
  const found = state.agents.some((known) => isTarget(known, args[2]));
  if (!found) return fail('agent_not_found', `no agent ${args[2] ?? ''}`);
  if (keys.length === EXIT_KEYS.length && keys.every((key, at) => key === EXIT_KEYS[at])) {
    state.agents = state.agents.filter((known) => !isTarget(known, args[2]));
  }
  return good('ok');
}

function integrationStatus({ state }: Context): Reply {
  return good('integration_list', {
    integrations: STUB_KINDS.map((kind) => ({
      target: kind,
      state: state.installed.includes(kind) ? 'current' : 'not_installed',
      available: true,
      command: kind,
      label: kind,
    })),
  });
}

function integrationInstall({ state, args }: Context): Reply {
  const kind = args[2] ?? '';
  if (!STUB_KINDS.includes(kind)) return fail('invalid_request', `no integration ${kind}`);
  if (!state.installed.includes(kind)) state.installed.push(kind);
  return good('integration_install', { target: kind, details: { messages: [] } });
}

function statusServer({ socket }: Context): Reply {
  if (!existsSync(socket)) writeFileSync(socket, '');
  return bare({
    status: 'running',
    running: true,
    version: STUB_VERSION.split(' ').at(-1),
    protocol: 22,
    socket,
  });
}

function apiSchema(): Reply {
  return bare(JSON.parse(readFileSync(STUB_SCHEMA_FILE, 'utf8')));
}

const HANDLERS: Readonly<Record<string, Handler>> = Object.freeze({
  'workspace create': workspaceCreate,
  'workspace list': workspaceList,
  'workspace close': workspaceClose,
  'workspace rename': workspaceRename,
  'pane list': paneList,
  'pane run': paneRun,
  'pane wait-output': paneWait,
  'pane report-metadata': paneToken,
  'pane process-info': paneProcessInfo,
  'agent start': agentStart,
  'agent list': agentList,
  'agent get': agentGet,
  'agent read': agentRead,
  'agent prompt': agentPrompt,
  'agent send-keys': agentKeys,
  'integration status': integrationStatus,
  'integration install': integrationInstall,
  'notification show': () => good('notification_show', { reason: 'shown', shown: true }),
  'status server': statusServer,
  'api schema': apiSchema,
});

export function answerOf(context: Context): Reply {
  const handler = HANDLERS[context.args.slice(0, 2).join(' ')];
  return handler === undefined
    ? fail('unknown_command', `unknown command ${context.args.join(' ')}`)
    : handler(context);
}

function mainOfStub(): void {
  const args = argv.slice(2);
  if (args[0] === '--version') {
    stdout.write(`${STUB_VERSION}\n`);
    return;
  }
  const stateFile = env[HERDR_STUB_STATE] ?? '';
  const state = loadState(stateFile);
  const reply = answerOf({
    socket: `${stateFile}.sock`,
    state,
    script: loadScript(env[HERDR_STUB_SCRIPT]),
    args,
  });
  writeFileSync(stateFile, JSON.stringify(state));
  if (reply.error === undefined) {
    stdout.write(`${JSON.stringify(reply.raw ?? { id: 'stub', result: reply.out })}\n`);
    return;
  }
  stderr.write(`${JSON.stringify({ id: 'stub', error: reply.error })}\n`);
  exit(1);
}

if (argv[1] === import.meta.filename) mainOfStub();
