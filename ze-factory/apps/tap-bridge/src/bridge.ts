import { FAILURE_WAIT_MS, MAX_PAGES, POLL_MS, POST_MAX } from './config.ts';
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
  readonly feed?: ((state: BridgeState) => Promise<Pass>) | undefined;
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

export async function passOnce(deps: BridgeDeps, state: BridgeState): Promise<Pass> {
  const out = await outbound(deps, state);
  const saved = out.state === state ? done(undefined) : await deps.save(out.state);
  if (saved.kind !== 'ok') return { state: out.state, failure: `state: ${messageOf(saved)}` };
  if (out.failure !== undefined) return out;
  const incoming = await inbound(deps, out.state);
  if (incoming.state !== out.state) {
    const kept = await deps.save(incoming.state);
    if (kept.kind !== 'ok') return { state: incoming.state, failure: `state: ${messageOf(kept)}` };
  }
  if (incoming.failure !== undefined || deps.feed === undefined) return incoming;
  const fed = await deps.feed(incoming.state);
  if (fed.state !== incoming.state) {
    const kept = await deps.save(fed.state);
    if (kept.kind !== 'ok') return { state: fed.state, failure: `state: ${messageOf(kept)}` };
  }
  return fed;
}

export async function runBridge(deps: BridgeDeps, start: BridgeState): Promise<BridgeState> {
  let state = start;
  while (deps.running()) {
    const pass = await passOnce(deps, state);
    state = pass.state;
    if (pass.failure !== undefined) deps.log.line(pass.failure);
    await deps.wait(pass.failure === undefined ? POLL_MS : FAILURE_WAIT_MS);
  }
  return state;
}
