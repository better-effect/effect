import { createHash } from 'node:crypto';
import path from 'node:path';
import { pid } from 'node:process';
import { fileURLToPath } from 'node:url';
import { isArray, isNumber, isRecord, isString, propertyOf } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { trustFromFile } from '@better-effect/tools-pick';
import { execOf, readTextFile, writeAtomicFile } from '@better-effect/zf-host-node';
import { CORE_LABELS, instanceIDOf } from '@better-effect/zf-model';
import { DEFAULT_SESSION_HOST } from '@better-effect/zf-registry';
import type { HostTerminal } from '@better-effect/zf-session-host-contract';
import { DEFAULT_CLOCK } from '@better-effect/kernel';
import { runBridge } from './bridge.ts';
import type { Bell } from './airlocks/files.ts';
import type { Feed } from './bridge.ts';
import { deskTerminalPort } from './desk.ts';
import { feedsOf, inTurn, lateFeeds, roomsOf } from './feeds.ts';
import type { Feeds } from './feeds.ts';
import type { RosterRow } from './model/feeds.ts';
import { FILES, EVENTS_PAGE, RESUME_PROMPT, SECOND_MS, TERMINAL_NAME } from './config.ts';
import { channelPlan } from './model/channels.ts';
import { stepOf } from './model/guide.ts';
import { localConfigOf } from './model/local-config.ts';
import type { LocalConfig } from './model/local-config.ts';
import { optionsOf } from './model/options.ts';
import type { BridgeOptions } from './model/options.ts';
import { firstPromptOf } from './model/session-files.ts';
import { done, EMPTY_STATE, failed } from './model/types.ts';
import type { BridgeState, Outcome } from './model/types.ts';
import { preflight } from './preflight.ts';
import { repositoryReads } from './repository-reads.ts';
import { spoolBell, spoolPort } from './spool.ts';
import type { TokenSource } from './chat-client.ts';
import { saveToken, tokenSource } from './token-source.ts';
import { signIn } from './sign-in.ts';
import type { CommandInput } from './command-setup.ts';
import { announce, chatOf, loginToken, ownerRuns, setUp, works } from './command-setup.ts';
import { githubSecret } from './session-command.ts';
import { closeSession, ensureSession, inSession, startCommand } from './session-command.ts';
import type { SessionHost } from './session-command.ts';
export type { CommandInput };
export { closeSession, githubSecret };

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
