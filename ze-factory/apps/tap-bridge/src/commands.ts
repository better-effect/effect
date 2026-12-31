import { createHash } from 'node:crypto';
import path from 'node:path';
import { execPath, pid } from 'node:process';
import { fileURLToPath } from 'node:url';
import { isArray, isNumber, isRecord, isString, propertyOf } from '@better-effect/kernel/guards';
import { CLAUDE_BINARY, claudeRemoteCommand } from '@better-effect/zf-harness-claude';
import { makeDirectory, parseJson } from '@better-effect/tools-io';
import { trustFromFile } from '@better-effect/tools-pick';
import { execOf, readTextFile, writeAtomicFile } from '@better-effect/zf-host-node';
import { CORE_LABELS, instanceIDOf } from '@better-effect/zf-model';
import type { Environment } from '@better-effect/zf-model';
import { DEFAULT_SESSION_HOST } from '@better-effect/zf-registry';
import type { HostTerminal } from '@better-effect/zf-session-host-contract';
import { DEFAULT_CLOCK } from '@better-effect/kernel';
import { launchLine, shellKindOf } from '@better-effect/zf-sessions';
import { runBridge } from './bridge.ts';
import type { Bell } from './airlocks/files.ts';
import type { Feed } from './bridge.ts';
import { chatClient } from './chat-client.ts';
import { deskTerminalPort } from './desk.ts';
import { feedsOf, inTurn, lateFeeds, roomsOf } from './feeds.ts';
import type { Feeds } from './feeds.ts';
import type { RosterRow } from './model/feeds.ts';
import {
  DECISION_LABELS,
  FILES,
  GH_TIMEOUT_MS,
  EVENTS_PAGE,
  QUESTION_LABELS,
  READ_TOOLS,
  READY_WAIT_MS,
  RESUME_PROMPT,
  SECOND_MS,
  CLOSE_STEP_MS,
  CLOSE_TRIES,
  START_SESSION,
  TERMINAL_NAME,
  TOOL_SERVER,
  TRUST_TRIES,
  TRUST_WAIT_MS,
  WHERE_LABEL,
  WRITE_TOOLS,
} from './config.ts';
import { channelPlan } from './model/channels.ts';
import { stepOf } from './model/guide.ts';
import { isOwner, localConfigOf } from './model/local-config.ts';
import type { LocalConfig } from './model/local-config.ts';
import { spoolName } from './model/hook.ts';
import { optionsOf } from './model/options.ts';
import type { BridgeOptions } from './model/options.ts';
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
} from './model/session-files.ts';
import { done, EMPTY_STATE, failed } from './model/types.ts';
import type { BridgeState, ChatLists, ChatPort, Outcome } from './model/types.ts';
import { preflight } from './preflight.ts';
import { repositoryReads } from './repository-reads.ts';
import { readyConfig } from './setup.ts';
import { signIn } from './sign-in.ts';
import { spoolBell, spoolPort } from './spool.ts';
import type { TokenSource } from './chat-client.ts';
import { saveToken, tokenSource } from './token-source.ts';

export interface CommandInput {
  readonly home: string;
  readonly env: Environment;
  readonly print: (line: string) => void;
  readonly log: (line: string) => void;
  readonly sleep: (ms: number) => Promise<void>;
  readonly running: () => boolean;
  readonly ask: (question: string, secret: boolean) => Promise<Outcome<string>>;
  readonly code: () => string;
}

type SessionHost = ReturnType<typeof DEFAULT_SESSION_HOST.connect>;

const DEFAULT_SHELL = '/bin/sh';
const OPTIONS_PLACE = '../../../config/ze-factory.json';

const KEY_CUTS: readonly number[] = Object.freeze([0, 8, 12, 16, 20, 32]);

export function keyOf(reply: string, part: number): string {
  const hex = createHash('sha256')
    .update(`${reply}#${String(part)}`)
    .digest('hex');
  return KEY_CUTS.slice(1)
    .map((to, index) => hex.slice(KEY_CUTS[index], to))
    .join('-');
}

export function stateOf(value: unknown): BridgeState {
  const own = propertyOf(value, 'own', isArray) ?? [];
  const seen = propertyOf(value, 'seen', isRecord);
  const session = propertyOf(seen, 'session', isString);
  const line = propertyOf(seen, 'line', isNumber);
  const events = propertyOf(value, 'events', isNumber);
  const traces = propertyOf(value, 'traces', isNumber);
  return {
    after: propertyOf(value, 'after', isNumber),
    own: own.filter(isString),
    ...(session === undefined || line === undefined ? {} : { seen: { session, line } }),
    ...(events === undefined ? {} : { events }),
    ...(traces === undefined ? {} : { traces }),
  };
}

async function configOf(home: string): Promise<Outcome<LocalConfig>> {
  const file = path.join(home, FILES.config);
  const text = await readTextFile(file)({});
  if (text.kind !== 'ok') return text;
  if (text.value === undefined) return failed(`no config at ${file}`);
  const parsed = parseJson(text.value);
  return parsed.kind === 'ok' ? localConfigOf(parsed.value) : parsed;
}

export async function readOptions(file: string): Promise<Outcome<BridgeOptions>> {
  const text = await readTextFile(file)({});
  if (text.kind !== 'ok') return text;
  const parsed = parseJson(text.value ?? '{}');
  return parsed.kind === 'ok' ? optionsOf(parsed.value) : parsed;
}

async function savedState(file: string): Promise<BridgeState> {
  const text = await readTextFile(file)({});
  if (text.kind !== 'ok' || text.value === undefined) return EMPTY_STATE;
  const parsed = parseJson(text.value);
  return parsed.kind === 'ok' ? stateOf(parsed.value) : EMPTY_STATE;
}

export async function githubSecret(
  home: string,
  fromLogin: () => Promise<Outcome<string>>,
): Promise<Outcome<string>> {
  const text = await readTextFile(path.join(home, FILES.githubToken))({});
  if (text.kind !== 'ok') return text;
  const kept = (text.value ?? '').trim();
  if (isToken(kept)) return done(kept);
  const signed = await fromLogin();
  if (signed.kind !== 'ok') return signed;
  return isToken(signed.value.trim())
    ? done(signed.value.trim())
    : failed('gh gave no GitHub token: run gh auth login, then run again');
}

interface StartLines {
  readonly fresh: readonly string[];
  readonly resumed: readonly string[] | undefined;
}

async function scriptOf(
  home: string,
  name: string,
  command: readonly string[],
): Promise<Outcome<readonly string[]>> {
  const script = path.join(home, name);
  const body = startScript(launchLine(command, path.join(home, FILES.desk), 'posix'));
  const wrote = await writeAtomicFile(script, body, pid)({});
  return wrote.kind === 'ok' ? done(['/bin/sh', script]) : wrote;
}

async function sessionFiles(
  home: string,
  config: LocalConfig,
  secret: string,
  asyncTool: boolean,
): Promise<Outcome<{ readonly mcp: string; readonly settings: string }>> {
  const hook = fileURLToPath(new URL('hook-main.ts', import.meta.url));
  const hookLine = launchLine(
    [execPath, '--conditions=@better-effect/source', hook, path.join(home, FILES.spool)],
    path.dirname(hook),
    'posix',
  );
  const mcp = path.join(home, FILES.mcpConfig);
  const settings = path.join(home, FILES.hookSettings);
  const folders = [FILES.desk, FILES.spool].map((name) => makeDirectory(path.join(home, name)));
  const failedFolder = folders.find((made) => made.kind !== 'ok');
  if (failedFolder !== undefined) return failedFolder;
  const wroteServers = await writeAtomicFile(mcp, mcpConfigOf(config.githubMcp, secret), pid)({});
  if (wroteServers.kind !== 'ok') return wroteServers;
  const wroteHook = await writeAtomicFile(settings, hookSettingsOf(hookLine, asyncTool), pid)({});
  return wroteHook.kind === 'ok' ? done({ mcp, settings }) : wroteHook;
}

async function startCommand(
  home: string,
  config: LocalConfig,
  fromLogin: () => Promise<Outcome<string>>,
  resume: string | undefined,
  asyncTool: boolean,
): Promise<Outcome<StartLines>> {
  const token = await githubSecret(home, fromLogin);
  if (token.kind !== 'ok') return token;
  const files = await sessionFiles(home, config, token.value, asyncTool);
  if (files.kind !== 'ok') return files;
  const profile = {
    model: config.model,
    mcpConfig: files.value.mcp,
    settings: files.value.settings,
    allowedTools: allowedTools(TOOL_SERVER, [...READ_TOOLS, ...WRITE_TOOLS]),
  };
  const start = claudeRemoteCommand(profile);
  if (start.kind !== 'ok') return failed(`the start profile has no ${start.missing}`);
  const fresh = await scriptOf(home, FILES.start, start.command);
  if (fresh.kind !== 'ok') return fresh;
  const again = resume === undefined ? undefined : claudeRemoteCommand({ ...profile, resume });
  if (again?.kind !== 'ok') return done({ fresh: fresh.value, resumed: undefined });
  const resumed = await scriptOf(home, FILES.resume, again.command);
  return resumed.kind === 'ok' ? done({ fresh: fresh.value, resumed: resumed.value }) : resumed;
}

async function acceptTrust(host: SessionHost, input: CommandInput): Promise<void> {
  for (let tries = 0; tries < TRUST_TRIES; tries += 1) {
    const screen = await host.read(TERMINAL_NAME)({});
    const keys = screen.kind === 'ok' ? trustKeys(screen.value) : undefined;
    if (keys !== undefined) {
      await host.keys(TERMINAL_NAME, [...keys])({});
      return;
    }
    await input.sleep(TRUST_WAIT_MS);
  }
}

function wordOf(value: string | undefined): string | undefined {
  const word = (value ?? '').trim();
  return word === '' ? undefined : word;
}

async function spaceOf(host: SessionHost, input: CommandInput): Promise<string | undefined> {
  const { variables } = DEFAULT_SESSION_HOST;
  const named = wordOf(input.env[variables.placement]);
  if (named !== undefined) return named;
  const terminal = wordOf(input.env[variables.terminal]);
  const read = terminal === undefined ? undefined : await host.placementOf(terminal)({});
  const own = read?.kind === 'ok' ? wordOf(read.value) : undefined;
  if (own !== undefined) return own;
  const listed = await host.terminals()({});
  if (listed.kind !== 'ok') return undefined;
  return listed.value
    .filter((row) => row.ended === undefined && row.name !== TERMINAL_NAME)
    .flatMap((row) => wordOf(row.placement) ?? [])
    .at(0);
}

async function shown(
  host: SessionHost,
  input: CommandInput,
  exists: boolean,
): Promise<string | undefined> {
  const space = await spaceOf(host, input);
  if (space === undefined) {
    for (const line of stepOf('window').slice(1)) input.print(line);
    return undefined;
  }
  if (exists) await host.place(TERMINAL_NAME, space)({});
  return space;
}

type SessionProbe = Pick<SessionHost, 'foreground'>;

async function inSession(host: SessionProbe, home: string): Promise<boolean> {
  const foreground = await host.foreground(TERMINAL_NAME)({});
  const scripts = [FILES.start, FILES.resume].map((name) => path.join(home, name));
  return (
    foreground.kind === 'ok' &&
    scripts.some((script) => isSession(foreground.value, CLAUDE_BINARY, script))
  );
}

export async function closeSession(
  host: Pick<SessionHost, 'foreground' | 'keys' | 'send'>,
  home: string,
  wait: (ms: number) => Promise<void>,
  leave: boolean,
): Promise<boolean> {
  for (let tries = 0; tries < CLOSE_TRIES && (await inSession(host, home)); tries += 1) {
    await host.keys(TERMINAL_NAME, ['ctrl+c', 'ctrl+c'])({});
    await wait(CLOSE_STEP_MS);
  }
  if (await inSession(host, home)) return false;
  if (leave) await host.send(TERMINAL_NAME, 'exit')({});
  return true;
}

async function launched(
  host: SessionHost,
  input: CommandInput,
  command: readonly string[],
): Promise<Outcome<void>> {
  const desk = path.join(input.home, FILES.desk);
  const shell = input.env['SHELL'] ?? DEFAULT_SHELL;
  const started = await host.send(
    TERMINAL_NAME,
    launchLine(command, desk, shellKindOf(shell) ?? 'posix'),
  )({});
  if (started.kind !== 'ok') return started;
  await acceptTrust(host, input);
  await input.sleep(READY_WAIT_MS);
  return done(undefined);
}

async function deskTerminal(host: SessionHost, input: CommandInput): Promise<Outcome<void>> {
  const terminals = await host.terminals()({});
  if (terminals.kind !== 'ok') return terminals;
  const exists = terminals.value.some(
    (terminal) => terminal.name === TERMINAL_NAME && terminal.ended === undefined,
  );
  const placement = await shown(host, input, exists);
  if (exists) {
    const closed = await closeSession(host, input.home, input.sleep, false);
    return closed
      ? done(undefined)
      : failed(
          'the old session in the desk terminal did not stop: close that terminal, then run again',
        );
  }
  const opened = await host.open({
    name: TERMINAL_NAME,
    cwd: path.join(input.home, FILES.desk),
    shell: input.env['SHELL'] ?? DEFAULT_SHELL,
    where: WHERE_LABEL,
    placement,
  })({});
  return opened.kind === 'ok' ? done(undefined) : opened;
}

async function ensureSession(
  host: SessionHost,
  input: CommandInput,
  lines: StartLines,
): Promise<Outcome<boolean>> {
  const terminal = await deskTerminal(host, input);
  if (terminal.kind !== 'ok') return terminal;
  input.print('The Claude session starts. The bridge waits until its GitHub tools are ready.');
  if (lines.resumed !== undefined) {
    const again = await launched(host, input, lines.resumed);
    if (again.kind !== 'ok') return again;
    if (await inSession(host, input.home)) return done(true);
    input.print('The last conversation could not be continued. A new one starts.');
  }
  const fresh = await launched(host, input, lines.fresh);
  return fresh.kind === 'ok' ? done(false) : fresh;
}

async function countOf(
  input: CommandInput,
  repository: string,
  labels: readonly string[],
): Promise<number | undefined> {
  const listed = await execOf(input.env)({
    command: 'gh',
    args: [
      'issue',
      'list',
      '-R',
      repository,
      '--state',
      'open',
      '--limit',
      '500',
      ...labels.flatMap((label) => ['--label', label]),
      '--json',
      'number',
      '--jq',
      'length',
    ],
    timeout: GH_TIMEOUT_MS,
  })({});
  if (listed.kind !== 'ok' || listed.value.code !== 0) return undefined;
  const count = Number(listed.value.stdout.trim());
  return Number.isInteger(count) ? count : undefined;
}

async function announce(input: CommandInput, config: LocalConfig): Promise<void> {
  const [questions, decisions] = await Promise.all([
    countOf(input, config.repository, QUESTION_LABELS),
    countOf(input, config.repository, DECISION_LABELS),
  ]);
  const text = summaryOf(questions, decisions);
  for (const line of ['', ...text.split('\n')]) input.print(line);
  const session = `${START_SESSION}-${input.code()}`;
  const file = path.join(input.home, FILES.spool, spoolName(0, session));
  const event = { session_id: session, last_assistant_message: text };
  await writeAtomicFile(file, JSON.stringify(event), pid)({});
}

async function loginOf(input: CommandInput): Promise<Outcome<string>> {
  const who = await execOf(input.env)({
    command: 'gh',
    args: ['api', 'user', '--jq', '.login'],
    timeout: GH_TIMEOUT_MS,
  })({});
  if (who.kind !== 'ok') return who;
  const login = who.value.stdout.trim();
  return who.value.code === 0 && login !== ''
    ? done(login)
    : failed('gh names no GitHub login: run gh auth login first');
}

async function loginToken(input: CommandInput): Promise<Outcome<string>> {
  const told = await execOf(input.env)({
    command: 'gh',
    args: ['auth', 'token'],
    timeout: GH_TIMEOUT_MS,
  })({});
  if (told.kind !== 'ok') return told;
  return done(told.value.code === 0 ? told.value.stdout.trim() : '');
}

async function repositoryOf(input: CommandInput): Promise<Outcome<string>> {
  const seen = await execOf(input.env)({
    command: 'gh',
    args: ['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner'],
    timeout: GH_TIMEOUT_MS,
  })({});
  if (seen.kind !== 'ok') return seen;
  return done(seen.value.code === 0 ? seen.value.stdout.trim() : '');
}

async function ownerRuns(input: CommandInput, config: LocalConfig): Promise<Outcome<void>> {
  const login = await loginOf(input);
  if (login.kind !== 'ok') return login;
  return isOwner(login.value, config)
    ? done(undefined)
    : failed('only the owner of the repository runs the chat bridge');
}

function chatOf(config: LocalConfig, token: TokenSource): ChatPort & ChatLists {
  return chatClient({
    endpoint: config.endpoint,
    roomId: config.roomId,
    timelineId: config.timelineId,
    token,
  });
}

async function setUp(input: CommandInput, token: TokenSource): Promise<Outcome<LocalConfig>> {
  return readyConfig({
    home: input.home,
    print: input.print,
    ask: input.ask,
    code: input.code,
    sleep: input.sleep,
    running: input.running,
    login: async () => loginOf(input),
    repository: async () => repositoryOf(input),
    signIn: async (endpoint) => signIn(endpoint, input.print)({}),
    saveToken,
    chat: (config) => chatOf(config, token),
  });
}

async function works(
  input: CommandInput,
  command: string,
  args: readonly string[],
): Promise<boolean> {
  const ran = await execOf(input.env)({ command, args: [...args], timeout: GH_TIMEOUT_MS })({});
  return ran.kind === 'ok' && ran.value.code === 0;
}

async function labelsOf(
  host: Pick<SessionHost, 'terminalLabels'>,
  row: HostTerminal,
): Promise<Readonly<Record<string, string>>> {
  if (row.ended !== undefined) return {};
  if (row.labels !== undefined) return row.labels;
  const read = await host.terminalLabels(row.address)({});
  return read.kind === 'ok' ? read.value : {};
}

export async function rowsOf(
  host: Pick<SessionHost, 'terminals' | 'terminalLabels'>,
): Promise<Outcome<readonly RosterRow[]>> {
  const listed = await host.terminals()({});
  if (listed.kind !== 'ok') return listed;
  const rows: RosterRow[] = [];
  for (const row of listed.value.filter((found) => found.ours && found.name !== TERMINAL_NAME)) {
    const labels = await labelsOf(host, row);
    rows.push({
      name: row.name,
      where: labels[CORE_LABELS.where],
      summary: labels[CORE_LABELS.summary],
      ended: row.ended !== undefined,
    });
  }
  return done(rows);
}

interface Running {
  readonly input: CommandInput;
  readonly host: SessionHost;
  readonly config: LocalConfig;
  readonly options: BridgeOptions;
  readonly token: TokenSource;
}

async function noFeed(state: BridgeState): ReturnType<Feed> {
  return Promise.resolve({ state, failure: undefined });
}

async function openFeeds(run: Running): Promise<Outcome<Feeds>> {
  const { input, host, config, options, token } = run;
  const rooms = await roomsOf(chatOf(config, token), config.roomId);
  if (rooms.kind !== 'ok') return rooms;
  const { status, runners } = rooms.value;
  const ports = Object.fromEntries(
    Object.entries({ status, runners }).flatMap(([role, room]) =>
      room === undefined
        ? []
        : [[role, chatOf({ ...config, roomId: room, timelineId: undefined }, token)]],
    ),
  );
  const read = repositoryReads(execOf(input.env), options.conditionalReads);
  const route = `repos/${config.repository}/issues`;
  const page = `per_page=${String(EVENTS_PAGE)}`;
  const feeds = feedsOf({
    repository: config.repository,
    events: async () => read(`${route}/events?${page}`),
    comments: async () => read(`${route}/comments?sort=created&direction=desc&${page}`),
    owner: config.ownerLogin,
    trust: trustFromFile(),
    rows: async () => rowsOf(host),
    post: async (role, text, key) => {
      const sent = await ports[role]?.post(text, key);
      return sent === undefined || sent.kind === 'ok' ? done(undefined) : sent;
    },
    now: () => DEFAULT_CLOCK.now(),
    keyOf,
    code: input.code(),
    statusMs: options.statusSeconds * SECOND_MS,
    runnersMs: options.runnersSeconds * SECOND_MS,
  });
  return done({
    status: status === undefined ? noFeed : feeds.status,
    runners: runners === undefined ? noFeed : feeds.runners,
  });
}

async function openDesk(
  run: Omit<Running, 'token'>,
  session: string | undefined,
): Promise<Outcome<boolean>> {
  const { input, host, config, options } = run;
  const lines = await startCommand(
    input.home,
    config,
    async () => loginToken(input),
    session,
    options.asyncToolHook,
  );
  return lines.kind === 'ok' ? ensureSession(host, input, lines.value) : lines;
}

async function revived(run: Running, stateFile: string): Promise<Outcome<void>> {
  const { input, host, config } = run;
  const state = await savedState(stateFile);
  const resumed = await openDesk(run, state.seen?.session);
  if (resumed.kind !== 'ok') return resumed;
  if (!(await inSession(host, input.home))) return failed('the desk session did not start again');
  const prompt = resumed.value ? RESUME_PROMPT : firstPromptOf(config.repository);
  return host.send(TERMINAL_NAME, prompt)({});
}

export async function runCommand(input: CommandInput): Promise<Outcome<void>> {
  const host = DEFAULT_SESSION_HOST.connect({
    command: DEFAULT_SESSION_HOST.defaultCommand,
    exec: execOf(input.env),
    harnessOf: () => undefined,
    instance: instanceIDOf(input.home),
  });
  const ready = await preflight({
    print: input.print,
    works: async (command, args) => works(input, command, args),
    hostWorks: async () => (await host.terminals()({})).kind === 'ok',
    hostFix: [DEFAULT_SESSION_HOST.texts.installFix, DEFAULT_SESSION_HOST.texts.startFix],
  });
  if (ready.kind !== 'ok') return ready;
  const options = await readOptions(fileURLToPath(new URL(OPTIONS_PLACE, import.meta.url)));
  if (options.kind !== 'ok') return options;
  const token = tokenSource(path.join(input.home, FILES.chatToken));
  const config = await setUp(input, token);
  if (config.kind !== 'ok') return config;
  const owner = await ownerRuns(input, config.value);
  if (owner.kind !== 'ok') return owner;
  const stateFile = path.join(input.home, FILES.state);
  const state = await savedState(stateFile);
  const run: Running = { input, host, config: config.value, options: options.value, token };
  const resumed = await openDesk(run, state.seen?.session);
  if (resumed.kind !== 'ok') return resumed;
  const prompt = resumed.value ? RESUME_PROMPT : firstPromptOf(config.value.repository);
  const asked = await host.send(TERMINAL_NAME, prompt)({});
  if (asked.kind !== 'ok') return asked;
  await announce(input, config.value);
  for (const line of stepOf('ready')) input.print(line);
  return bridged(run, stateFile, state);
}

async function openBell(spool: string): Promise<Bell | undefined> {
  const bell = await spoolBell(spool)({});
  return bell.kind === 'ok' ? bell.value : undefined;
}

async function bridged(
  run: Running,
  stateFile: string,
  state: BridgeState,
): Promise<Outcome<void>> {
  const { input, host, config, options, token } = run;
  const spool = path.join(input.home, FILES.spool);
  const feeds = lateFeeds(async () => openFeeds(run));
  const bell = options.wakeOnReply ? await openBell(spool) : undefined;
  try {
    await runBridge(
      {
        chat: chatOf(config, token),
        spool: spoolPort(spool),
        terminal: deskTerminalPort({
          host,
          checkMs: options.deskCheckSeconds * SECOND_MS,
          now: () => DEFAULT_CLOCK.now(),
          wait: input.sleep,
          revive: async () => revived(run, stateFile),
          log: input.log,
        }),
        log: { line: input.log },
        ownerId: config.ownerId,
        keyOf,
        save: async (next) => writeAtomicFile(stateFile, `${JSON.stringify(next)}\n`, pid)({}),
        wait: input.sleep,
        rest: bell === undefined ? undefined : async (ms) => bell.rest(input.sleep(ms)),
        running: input.running,
        pace: {
          pollMs: options.pollSeconds * SECOND_MS,
          failureMs: options.failureBaseSeconds * SECOND_MS,
          failureMaxMs: options.failureMaxSeconds * SECOND_MS,
        },
        ...(options.parallelFeeds
          ? { feeds: [feeds.status, feeds.runners] }
          : { feed: inTurn(feeds) }),
      },
      state,
    );
  } finally {
    bell?.close();
    const closed = await closeSession(
      host,
      input.home,
      async (ms) => DEFAULT_CLOCK.sleep(ms),
      true,
    );
    input.print(
      closed
        ? 'The desk session is closed. The next start continues its conversation.'
        : 'The desk session did not stop. Close the desk terminal by hand.',
    );
  }
  return done(undefined);
}

export async function signInCommand(input: CommandInput): Promise<Outcome<void>> {
  const config = await configOf(input.home);
  if (config.kind !== 'ok') return config;
  const token = await signIn(config.value.endpoint, input.print)({});
  if (token.kind !== 'ok') return token;
  return saveToken(path.join(input.home, FILES.chatToken), token.value);
}

export async function channelsCommand(input: CommandInput): Promise<Outcome<void>> {
  const config = await configOf(input.home);
  if (config.kind !== 'ok') return config;
  const file = path.join(input.home, FILES.blueprint);
  const text = await readTextFile(file)({});
  if (text.kind !== 'ok') return text;
  const blueprint = text.value === undefined ? undefined : parseJson(text.value);
  if (blueprint === undefined)
    input.log(`no blueprint at ${file}: the plan has the subscriptions only`);
  if (blueprint !== undefined && blueprint.kind !== 'ok') return blueprint;
  input.print(channelPlan(config.value.repository, blueprint?.value).trimEnd());
  return done(undefined);
}

export const COMMANDS: Readonly<Record<string, (input: CommandInput) => Promise<Outcome<void>>>> =
  Object.freeze({
    run: runCommand,
    'sign-in': signInCommand,
    channels: channelsCommand,
  });
