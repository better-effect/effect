import { MAX_PAGES, POST_MAX } from './config.ts';
import { blocksOf, forwardOf, primed, withOwn } from './model/forward.ts';
import type {
  BridgeLog,
  BridgeState,
  ChatEntry,
  ChatPort,
  Outcome,
  SpoolPort,
  TerminalPort,
} from './model/types.ts';
import { done, messageOf } from './model/types.ts';

export type Feed = (state: BridgeState) => Promise<Pass>;

export interface Pace {
  readonly pollMs: number;
  readonly failureMs: number;
  readonly failureMaxMs: number;
}

export interface BridgeDeps {
  readonly chat: ChatPort;
  readonly spool: SpoolPort;
  readonly terminal: TerminalPort;
  readonly log: BridgeLog;
  readonly ownerId: string;
  readonly keyOf: (reply: string, part: number) => string;
  readonly save: (state: BridgeState) => Promise<Outcome<void>>;
  readonly wait: (ms: number) => Promise<void>;
  readonly running: () => boolean;
  readonly pace: Pace;
  readonly rest?: ((ms: number) => Promise<void>) | undefined;
  readonly feed?: Feed | undefined;
  readonly feeds?: readonly Feed[] | undefined;
}

export interface Pass {
  readonly state: BridgeState;
  readonly failure: string | undefined;
}

export async function newEntries(
  chat: ChatPort,
  after: number,
): Promise<Outcome<readonly ChatEntry[]>> {
  const entries: ChatEntry[] = [];
  let cursor = after;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const read = await chat.read(cursor);
    if (read.kind !== 'ok') return read;
    entries.push(...read.value.entries);
    cursor = Math.max(cursor, ...read.value.entries.map((entry) => entry.seq));
    if (!read.value.more || read.value.entries.length === 0) break;
  }
  return done(entries);
}

async function sendAll(deps: BridgeDeps, texts: readonly string[]): Promise<string | undefined> {
  for (const text of texts) {
    const sent = await deps.terminal.send(text);
    if (sent.kind !== 'ok') return `send: ${messageOf(sent)}`;
  }
  return undefined;
}

async function inbound(deps: BridgeDeps, state: BridgeState): Promise<Pass> {
  const read = await newEntries(deps.chat, state.after ?? 0);
  if (read.kind !== 'ok') return { state, failure: `read: ${messageOf(read)}` };
  if (state.after === undefined) return { state: primed(read.value, state), failure: undefined };
  let current = state;
  let dropped = 0;
  let failure: string | undefined;
  for (const entry of read.value) {
    const forwarded = forwardOf([entry], current, deps.ownerId);
    const sent = await sendAll(deps, forwarded.texts);
    if (sent !== undefined) {
      failure = sent;
      break;
    }
    dropped += forwarded.dropped;
    current = forwarded.state;
  }
  if (dropped > 0) deps.log.line(`dropped ${String(dropped)} message(s) of another author`);
  return { state: current, failure };
}

async function outbound(deps: BridgeDeps, start: BridgeState): Promise<Pass> {
  const listed = await deps.spool.list(start.seen);
  if (listed.kind !== 'ok') return { state: start, failure: `spool: ${messageOf(listed)}` };
  let state = start;
  for (const reply of listed.value) {
    const parts = blocksOf(reply.text, POST_MAX);
    for (const [index, part] of parts.entries()) {
      const posted = await deps.chat.post(part, deps.keyOf(reply.id, index));
      if (posted.kind !== 'ok') return { state, failure: `post: ${messageOf(posted)}` };
      if (posted.value.askedAgent) deps.log.line('the chat started its own agent on a bridge line');
      state = withOwn(state, posted.value.messageId);
    }
    if (reply.next !== undefined) {
      state = { ...state, seen: { session: reply.session, line: reply.next } };
    }
    const removed = await deps.spool.remove(reply.id);
    if (removed.kind !== 'ok') return { state, failure: `spool: ${messageOf(removed)}` };
  }
  return { state, failure: undefined };
}

async function received(deps: BridgeDeps, state: BridgeState): Promise<Pass> {
  const tended = (await deps.terminal.tend?.()) ?? done(undefined);
  if (tended.kind !== 'ok') return { state, failure: `desk: ${messageOf(tended)}` };
  const incoming = await inbound(deps, state);
  if (incoming.state === state) return incoming;
  const kept = await deps.save(incoming.state);
  return kept.kind === 'ok'
    ? incoming
    : { state: incoming.state, failure: `state: ${messageOf(kept)}` };
}

export async function passOnce(deps: BridgeDeps, state: BridgeState): Promise<Pass> {
  const out = await outbound(deps, state);
  const saved = out.state === state ? done(undefined) : await deps.save(out.state);
  if (saved.kind !== 'ok') return { state: out.state, failure: `state: ${messageOf(saved)}` };
  if (out.failure !== undefined) return out;
  const incoming = await received(deps, out.state);
  if (incoming.failure !== undefined || deps.feed === undefined) return incoming;
  const fed = await deps.feed(incoming.state);
  if (fed.state !== incoming.state) {
    const kept = await deps.save(fed.state);
    if (kept.kind !== 'ok') return { state: fed.state, failure: `state: ${messageOf(kept)}` };
  }
  return fed;
}

export function failureWait(failures: number, pace: Pace): number {
  return Math.min(pace.failureMaxMs, pace.failureMs * 2 ** (failures - 1));
}

type Patch = Partial<BridgeState>;

interface Store {
  readonly now: () => BridgeState;
  readonly change: (patch: Patch) => Promise<Outcome<void>>;
}

function storeOf(deps: BridgeDeps, start: BridgeState): Store {
  let state = start;
  let saving: Promise<Outcome<void>> = Promise.resolve(done(undefined));
  const write = async (before: Promise<Outcome<void>>): Promise<Outcome<void>> => {
    await before;
    return deps.save(state);
  };
  return {
    now: () => state,
    change: async (patch) => {
      state = { ...state, ...patch };
      saving = write(saving);
      return saving;
    },
  };
}

function deskPart(state: BridgeState): Patch {
  const { after, own, seen } = state;
  return { after, own, ...(seen === undefined ? {} : { seen }) };
}

function feedPart(state: BridgeState): Patch {
  return { events: state.events, traces: state.traces };
}

async function loop(
  deps: BridgeDeps,
  turn: () => Promise<string | undefined>,
  rest: (ms: number) => Promise<void>,
): Promise<void> {
  let failures = 0;
  let told: string | undefined;
  while (deps.running()) {
    const failure = await turn();
    if (failure === undefined) {
      if (told !== undefined) deps.log.line(`works again after: ${told}`);
      failures = 0;
      told = undefined;
      await rest(deps.pace.pollMs);
      continue;
    }
    if (failure !== told) deps.log.line(failure);
    told = failure;
    failures += 1;
    await deps.wait(failureWait(failures, deps.pace));
  }
}

export async function runBridge(deps: BridgeDeps, start: BridgeState): Promise<BridgeState> {
  const store = storeOf(deps, start);
  const alone = deps.feed === undefined;
  const save = async (next: BridgeState): Promise<Outcome<void>> =>
    store.change(alone ? deskPart(next) : next);
  const desk = async (): Promise<string | undefined> =>
    (await passOnce({ ...deps, save }, store.now())).failure;
  const feeding = (deps.feeds ?? []).map((feed) => async (): Promise<string | undefined> => {
    const state = store.now();
    const pass = await feed(state);
    if (pass.state === state) return pass.failure;
    const kept = await store.change(feedPart(pass.state));
    return kept.kind === 'ok' ? pass.failure : `state: ${messageOf(kept)}`;
  });
  await Promise.all([
    loop(deps, desk, deps.rest ?? deps.wait),
    ...feeding.map(async (turn) => loop(deps, turn, deps.wait)),
  ]);
  return store.now();
}
