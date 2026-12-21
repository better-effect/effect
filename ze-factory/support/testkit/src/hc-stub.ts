import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { argv, env, stdout } from 'node:process';
import type { Command } from '@better-effect/zf-model/internal/model.ts';
import { isDoubleOrder, modelDouble } from './model-double.ts';
import type { DoubleScript } from './model-double.ts';

export interface StubHarness {
  kind: string;
  model: string;
  status: string | null;
  queue: string[];
  screen: string;
  sends: number;
}

export interface StubTerminal {
  name: string;
  address: string;
  cwd: string;
  labels: Record<string, string>;
  state: 'live' | 'finished';
  screen: string;
  turn: number;
  harness: StubHarness | null;
}

export interface HcStubState {
  counter: number;
  terminals: StubTerminal[];
  sent: { name: string; text: string }[];
}

export interface StubScriptEntry {
  readonly statuses: readonly string[];
  readonly screen?: string;
  readonly result?: { readonly path: string; readonly text: string };
  readonly notReady?: { readonly screen: string };
  readonly echoTyped?: boolean;
  readonly modelDouble?: DoubleScript;
}

export type StubScript = Readonly<Record<string, StubScriptEntry>>;

export const HC_STUB_STATE = 'HC_STUB_STATE';
export const HC_STUB_SCRIPT = 'HC_STUB_SCRIPT';
export const STUB_VERSION = '0.0.0-stub';
export const STUB_CORE_ID = 'stub-core-1';
const stubDocFile = (): string => path.join(import.meta.dirname, 'hc-openrpc.json');
export const STUB_KINDS: readonly string[] = Object.freeze(['claude', 'codex', 'opencode', 'grok']);
const CLEAR_COMMANDS: readonly string[] = Object.freeze(['/clear', '/new']);
const ORDER_FILE: Readonly<RegExp> = Object.freeze(/(\/\S+?)\/work-order(?:-\d+)?\.md/u);
const ENV_NONCE: Readonly<RegExp> = Object.freeze(/ ok ([A-Za-z0-9_-]+)\s*$/u);

export function emptyStubState(): HcStubState {
  return { counter: 0, terminals: [], sent: [] };
}

export function hcStubCommand(
  stateFile: string,
  scriptFile?: string,
): { command: Command; env: Readonly<Record<string, string>> } {
  return {
    command: [process.execPath, import.meta.filename],
    env: {
      [HC_STUB_STATE]: stateFile,
      ...(scriptFile === undefined ? {} : { [HC_STUB_SCRIPT]: scriptFile }),
    },
  };
}

type Answer = { readonly result: unknown } | { readonly kind: string; readonly message: string };
type Params = Readonly<Record<string, unknown>>;
interface Context {
  readonly state: HcStubState;
  readonly script: StubScript;
  readonly params: Params;
}

const fail = (kind: string, message: string): Answer => ({ kind, message });
const good = (result: unknown): Answer => ({ result });

function isRecordLike(value: unknown): value is Record<string, unknown> {
  return Object.prototype.toString.call(value) === '[object Object]';
}

function isStubState(value: unknown): value is HcStubState {
  return isRecordLike(value) && Array.isArray(value['terminals']) && Array.isArray(value['sent']);
}

function loadState(file: string): HcStubState {
  const parsed: unknown = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined;
  return isStubState(parsed) ? parsed : emptyStubState();
}

function isScript(value: unknown): value is StubScript {
  return isRecordLike(value);
}

function loadScript(file: string | undefined): StubScript {
  const parsed: unknown =
    file !== undefined && existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined;
  return isScript(parsed) ? parsed : {};
}

function text(params: Params, key: string): string {
  const value = params[key];
  return typeof value === 'string' ? value : '';
}

function find(state: HcStubState, target: string): StubTerminal | undefined {
  const live = state.terminals.filter((each) => each.state === 'live');
  return (
    live.find((each) => each.name === target || each.address === target) ??
    state.terminals.find((each) => each.address === target || each.name === target)
  );
}

function terminalJSON(terminal: StubTerminal): Record<string, unknown> {
  const live = terminal.state === 'live';
  const program = terminal.harness?.kind ?? 'zsh';
  return {
    address: terminal.address,
    name: terminal.name,
    labels: terminal.labels,
    state: terminal.state,
    status:
      terminal.harness?.status === null || terminal.harness === null
        ? null
        : { state: terminal.harness.status },
    turn: terminal.turn,
    cwd: terminal.cwd,
    parent: null,
    foreground: live ? { pid: 100, name: program, argv: [program], cwd: terminal.cwd } : null,
  };
}

function advance(terminal: StubTerminal, script: StubScript): void {
  const { harness } = terminal;
  const next = harness?.queue.shift();
  if (harness === null || next === undefined) return;
  harness.status = next;
  if (next === 'idle' || next === 'done') terminal.turn += 1;
  const entry = script[terminal.name];
  if (harness.queue.length === 0 && entry?.result !== undefined) {
    writeFileSync(entry.result.path, entry.result.text);
  }
}

function modelOf(words: readonly string[]): string {
  const at = words.findIndex((word) => word === '--model' || word === '-m');
  return at < 0 ? '' : (words[at + 1] ?? '');
}

function startHarness(
  terminal: StubTerminal,
  words: readonly string[],
  entry?: StubScriptEntry,
): void {
  const [kind = ''] = words;
  const model = modelOf(words);
  const dialog = entry?.notReady?.screen;
  const drawn = entry?.echoTyped === true ? terminal.screen : `core-double model ${model}\n`;
  terminal.harness = {
    kind,
    model,
    status: dialog === undefined ? 'idle' : 'blocked',
    queue: [],
    screen: dialog ?? drawn,
    sends: 0,
  };
}

function runModelDouble(line: string, entry: StubScriptEntry | undefined, turn: number): void {
  const dir = ORDER_FILE.exec(line)?.[1];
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

function toHarness(
  terminal: StubTerminal,
  harness: StubHarness,
  line: string,
  script: StubScript,
): Answer {
  if (harness.status === 'blocked') return fail('blocked', 'the program waits for a person');
  if (CLEAR_COMMANDS.includes(line)) {
    harness.status = 'idle';
    harness.screen = `core-double model ${harness.model}\n`;
    return good({ turn: terminal.turn, status: 'idle', started: true });
  }
  const entry = script[terminal.name];
  harness.sends += 1;
  runModelDouble(line, entry, harness.sends);
  harness.status = 'working';
  harness.queue = [...(entry?.statuses ?? [])];
  harness.screen = entry?.screen ?? harness.screen;
  return good({ turn: terminal.turn, status: 'idle', started: true });
}

function toShell(terminal: StubTerminal, line: string, script: StubScript): Answer {
  const nonce = line.includes('ad-env-') ? ENV_NONCE.exec(line)?.[1] : undefined;
  if (nonce !== undefined) terminal.screen = `ad-env-ok-${nonce}\n`;
  else if (script[terminal.name]?.echoTyped === true) terminal.screen += `${line}\n`;
  const words = line.replaceAll("'", '').split(/\s+/u);
  if (STUB_KINDS.includes(words[0] ?? '')) startHarness(terminal, words, script[terminal.name]);
  return good({ turn: terminal.turn, status: null, started: null });
}

function hello(): Answer {
  const doc: unknown = JSON.parse(readFileSync(stubDocFile(), 'utf8'));
  const list = isRecordLike(doc) && Array.isArray(doc['methods']) ? doc['methods'] : [];
  return good({
    core: { id: STUB_CORE_ID, name: 'stub' },
    generation: 1,
    version: STUB_VERSION,
    framed: false,
    features: [],
    methods: list.flatMap((method) => (isRecordLike(method) ? [method['name']] : [])),
  });
}

function status(state: HcStubState): Answer {
  const live = state.terminals.filter((each) => each.state === 'live').length;
  return good({
    core: { id: STUB_CORE_ID, name: 'stub' },
    version: STUB_VERSION,
    pid: 1,
    uptime_ms: 1,
    holders: [],
    live,
    finished: state.terminals.length - live,
  });
}

function run({ state, params }: Context): Answer {
  const name = text(params, 'name');
  if (state.terminals.some((each) => each.name === name && each.state === 'live')) {
    return fail('name_taken', `a live terminal is named ${name}`);
  }
  state.counter += 1;
  const labels = isRecordLike(params['labels']) ? params['labels'] : {};
  const terminal: StubTerminal = {
    name,
    address: `t${String(state.counter)}`,
    cwd: text(params, 'cwd'),
    labels: Object.fromEntries(Object.entries(labels).map(([key, value]) => [key, String(value)])),
    state: 'live',
    screen: '',
    turn: 0,
    harness: null,
  };
  state.terminals.push(terminal);
  return good(terminalJSON(terminal));
}

function needTerminal(state: HcStubState, params: Params): StubTerminal | Answer {
  const target = text(params, 'terminal');
  return find(state, target) ?? fail('not_found', `no terminal ${target}`);
}

function isTerminal(value: StubTerminal | Answer): value is StubTerminal {
  return 'address' in value;
}

function withTerminal(context: Context, use: (terminal: StubTerminal) => Answer): Answer {
  const found = needTerminal(context.state, context.params);
  return isTerminal(found) ? use(found) : found;
}

function get(context: Context): Answer {
  return withTerminal(context, (terminal) => {
    advance(terminal, context.script);
    return good(terminalJSON(terminal));
  });
}

function send(context: Context): Answer {
  return withTerminal(context, (terminal) => {
    if (terminal.state === 'finished') return fail('finished', `${terminal.name} has finished`);
    const line = text(context.params, 'text');
    context.state.sent.push({ name: terminal.name, text: line });
    return terminal.harness === null
      ? toShell(terminal, line, context.script)
      : toHarness(terminal, terminal.harness, line, context.script);
  });
}

function keys(context: Context): Answer {
  return withTerminal(context, (terminal) => {
    if (terminal.state === 'finished') return fail('finished', `${terminal.name} has finished`);
    const pressed = Array.isArray(context.params['keys']) ? context.params['keys'].map(String) : [];
    const { harness } = terminal;
    if (harness !== null && pressed.join(' ') === 'ctrl+c ctrl+c') terminal.harness = null;
    if (harness?.status === 'blocked' && pressed.includes('enter')) harness.status = 'idle';
    return good({ turn: terminal.turn, status: harness?.status ?? null });
  });
}

function read(context: Context): Answer {
  return withTerminal(context, (terminal) =>
    good({
      text: terminal.harness?.screen ?? terminal.screen,
      complete: true,
      how: 'screen',
    }),
  );
}

function label(context: Context): Answer {
  return withTerminal(context, (terminal) => {
    const labels = isRecordLike(context.params['labels']) ? context.params['labels'] : {};
    for (const [key, value] of Object.entries(labels)) terminal.labels[key] = String(value);
    return good(terminalJSON(terminal));
  });
}

const HANDLERS: Readonly<Record<string, (context: Context) => Answer>> = Object.freeze({
  hello: () => hello(),
  'server.status': ({ state }) => status(state),
  'rpc.discover': () => good(JSON.parse(readFileSync(stubDocFile(), 'utf8'))),
  'terminal.list': ({ state }) =>
    good({
      terminals: state.terminals.filter((each) => each.state === 'live').map(terminalJSON),
      hidden_finished: 0,
      machines: [],
    }),
  'terminal.get': get,
  'terminal.run': run,
  'terminal.send': send,
  'terminal.keys': keys,
  'terminal.read': read,
  'terminal.label': label,
});

export function answerOf(method: string, context: Context): Answer {
  const handler = HANDLERS[method];
  return handler === undefined ? fail('method_not_found', `no method ${method}`) : handler(context);
}

function lineOf(id: unknown, answer: Answer): string {
  if ('result' in answer) return JSON.stringify({ id, jsonrpc: '2.0', result: answer.result });
  const error = {
    code: answer.kind === 'method_not_found' ? -32601 : -32000,
    message: answer.message,
    data: { kind: answer.kind },
  };
  return JSON.stringify({ id, jsonrpc: '2.0', error });
}

function mainOfStub(): void {
  const stateFile = env[HC_STUB_STATE] ?? '';
  const state = loadState(stateFile);
  const script = loadScript(env[HC_STUB_SCRIPT]);
  for (const line of readFileSync(0, 'utf8').split('\n')) {
    if (line.trim() === '') continue;
    const request: unknown = JSON.parse(line);
    const method = isRecordLike(request) ? text(request, 'method') : '';
    const params =
      isRecordLike(request) && isRecordLike(request['params']) ? request['params'] : {};
    const id = isRecordLike(request) ? request['id'] : null;
    stdout.write(`${lineOf(id, answerOf(method, { state, script, params }))}\n`);
  }
  writeFileSync(stateFile, JSON.stringify(state));
}

if (argv[1] === import.meta.filename) mainOfStub();
