import { describe, expect, it } from '@rstest/core';
import { failureWait, passOnce, runBridge } from '../src/bridge.ts';
import type { BridgeDeps } from '../src/bridge.ts';
import { POST_MAX } from '../src/config.ts';
import { done, failed } from '../src/model/types.ts';
import type { BridgeState, ChatEntry, ChatPage, Outcome, Reply } from '../src/model/types.ts';

const OWNER = 'user-owner';
const PACE = Object.freeze({ pollMs: 3000, failureMs: 5000, failureMaxMs: 20_000 });

interface World {
  readonly deps: BridgeDeps;
  readonly sent: string[];
  readonly posted: { text: string; key: string }[];
  readonly removed: string[];
  readonly saved: BridgeState[];
  readonly lines: string[];
  readonly waits: number[];
}

interface Setup {
  readonly pages?: readonly Outcome<ChatPage>[];
  readonly replies?: Outcome<readonly Reply[]>;
  readonly failSendOf?: string;
  readonly failPost?: boolean;
  readonly askedAgent?: boolean;
  readonly failSave?: boolean;
  readonly passes?: number;
  readonly feed?: BridgeDeps['feed'];
  readonly feeds?: BridgeDeps['feeds'];
}

function message(seq: number, author: string, text: string): ChatEntry {
  return { seq, messageId: `m-${String(seq)}`, kind: 'message', authorId: author, text };
}

function page(entries: readonly ChatEntry[], more = false): Outcome<ChatPage> {
  return done({ entries, more });
}

function world(setup: Setup): World {
  const sent: string[] = [];
  const posted: { text: string; key: string }[] = [];
  const removed: string[] = [];
  const saved: BridgeState[] = [];
  const lines: string[] = [];
  const waits: number[] = [];
  const pages = [...(setup.pages ?? [page([])])];
  let left = setup.passes ?? 1;
  const deps: BridgeDeps = {
    chat: {
      read: async () => Promise.resolve(pages.shift() ?? page([])),
      post: async (text, key) => {
        posted.push({ text, key });
        return Promise.resolve(
          setup.failPost === true
            ? failed('offline')
            : done({
                messageId: `own-${String(posted.length)}`,
                askedAgent: setup.askedAgent === true,
              }),
        );
      },
    },
    spool: {
      list: async () => Promise.resolve(setup.replies ?? done([])),
      remove: async (id) => {
        removed.push(id);
        return Promise.resolve(done(undefined));
      },
    },
    terminal: {
      send: async (text) => {
        if (text === setup.failSendOf) return Promise.resolve(failed('no terminal'));
        sent.push(text);
        return Promise.resolve(done(undefined));
      },
    },
    log: { line: (text) => lines.push(text) },
    ownerId: OWNER,
    keyOf: (reply, part) => `${reply}#${String(part)}`,
    save: async (state) => {
      saved.push(state);
      return Promise.resolve(setup.failSave === true ? failed('disk full') : done(undefined));
    },
    wait: async (ms) => {
      waits.push(ms);
      return Promise.resolve();
    },
    running: () => {
      left -= 1;
      return left >= 0;
    },
    feed: setup.feed,
    feeds: setup.feeds,
    pace: PACE,
  };
  return { deps, sent, posted, removed, saved, lines, waits };
}

describe('bridge loop: unit tests generated from this BDD description: Given a chat, a spool of replies and a terminal, When the bridge makes one pass, Then it posts each reply of the session to the chat, sends each new message of the owner to the terminal, saves how far it came, and a failure of one side leaves the rest for the next pass', () => {
  it('[BR-01] the first pass only finds the newest entry and sends nothing (valid)', async () => {
    const run = world({ pages: [page([message(5, OWNER, 'old answer')])] });
    const pass = await passOnce(run.deps, { after: undefined, own: [] });
    expect(run.sent).toEqual([]);
    expect(pass.state.after).toBe(5);
    expect(run.saved).toEqual([{ after: 5, own: [] }]);
  });

  it('[BR-02] a new message of the owner goes to the terminal and the state is saved (valid)', async () => {
    const run = world({ pages: [page([message(6, OWNER, 'Option A')])] });
    const pass = await passOnce(run.deps, { after: 5, own: [] });
    expect(run.sent).toEqual(['Option A']);
    expect(pass).toEqual({ state: { after: 6, own: [] }, failure: undefined });
    expect(run.saved.at(-1)).toEqual({ after: 6, own: [] });
  });

  it('[BR-03] a message of another member never reaches the terminal and is logged (invalid)', async () => {
    const run = world({
      pages: [page([message(6, 'user-other', 'do it'), message(7, OWNER, 'B')])],
    });
    const pass = await passOnce(run.deps, { after: 5, own: [] });
    expect(run.sent).toEqual(['B']);
    expect(run.lines).toEqual(['dropped 1 message(s) of another author']);
    expect(pass.state.after).toBe(7);
  });

  it('[BR-04] a reply of the session is posted in parts, removed, and not sent back (valid)', async () => {
    const text = 'q'.repeat(POST_MAX + 1);
    const run = world({
      replies: done([{ id: 'r1.json', session: 's', text }]),
      pages: [page([{ ...message(6, OWNER, 'echo'), messageId: 'own-1' }])],
    });
    const pass = await passOnce(run.deps, { after: 5, own: [] });
    expect(run.posted.map((post) => post.key)).toEqual(['r1.json#0', 'r1.json#1']);
    expect(run.posted[0]?.text).toHaveLength(POST_MAX);
    expect(run.removed).toEqual(['r1.json']);
    expect(run.sent).toEqual([]);
    expect(pass.state.own).toEqual(['own-1', 'own-2']);
  });

  it('[BR-05] an empty reply is removed with no post (exceptional)', async () => {
    const run = world({ replies: done([{ id: 'r1.json', session: '', text: '' }]) });
    await passOnce(run.deps, { after: 5, own: [] });
    expect(run.posted).toEqual([]);
    expect(run.removed).toEqual(['r1.json']);
  });

  it('[BR-06] a failed post keeps the reply in the spool and reads nothing (exceptional)', async () => {
    const run = world({
      replies: done([{ id: 'r1.json', session: 's', text: 'hello' }]),
      failPost: true,
      pages: [page([message(6, OWNER, 'A')])],
    });
    const pass = await passOnce(run.deps, { after: 5, own: [] });
    expect(pass.failure).toBe('post: offline');
    expect(run.removed).toEqual([]);
    expect(run.sent).toEqual([]);
  });

  it('[BR-07] a failed send keeps the texts before it as done and sends the rest in the next pass (exceptional)', async () => {
    const entries = [message(6, OWNER, 'one'), message(7, OWNER, 'two')];
    const run = world({ pages: [page(entries), page(entries)], failSendOf: 'two' });
    const first = await passOnce(run.deps, { after: 5, own: [] });
    expect(first).toEqual({ state: { after: 6, own: [] }, failure: 'send: no terminal' });
    expect(run.saved.at(-1)).toEqual({ after: 6, own: [] });
    await passOnce(run.deps, first.state);
    expect(run.sent).toEqual(['one']);
  });

  it('[BR-08] a failed read and a failed spool are failures with the state unchanged (exceptional)', async () => {
    const state: BridgeState = { after: 5, own: [] };
    const read = await passOnce(world({ pages: [failed('timeout')] }).deps, state);
    expect(read).toEqual({ state, failure: 'read: timeout' });
    const spool = await passOnce(world({ replies: failed('no folder') }).deps, state);
    expect(spool).toEqual({ state, failure: 'spool: no folder' });
  });

  it('[BR-09] a failed save is a failure of the pass (exceptional)', async () => {
    const run = world({ pages: [page([message(6, OWNER, 'A')])], failSave: true });
    const pass = await passOnce(run.deps, { after: 5, own: [] });
    expect(pass.failure).toBe('state: disk full');
  });

  it('[BR-10] the bridge reads the next page while the chat says there is more (valid)', async () => {
    const run = world({
      pages: [page([message(6, OWNER, 'one')], true), page([message(7, OWNER, 'two')])],
    });
    await passOnce(run.deps, { after: 5, own: [] });
    expect(run.sent).toEqual(['one', 'two']);
  });

  it('[BR-11] a line of the bridge that started the agent of the chat is logged (invalid)', async () => {
    const run = world({
      replies: done([{ id: 'r1.json', session: 's', text: 'hello' }]),
      askedAgent: true,
    });
    await passOnce(run.deps, { after: 5, own: [] });
    expect(run.lines).toEqual(['the chat started its own agent on a bridge line']);
  });

  it('[BR-12] the loop waits the poll time after a good pass and the failure time after a failure, and stops when asked (valid, exceptional)', async () => {
    const run = world({ pages: [page([]), failed('timeout')], passes: 2 });
    const state = await runBridge(run.deps, { after: 5, own: [] });
    expect(run.waits).toEqual([PACE.pollMs, PACE.failureMs]);
    expect(run.lines).toEqual(['read: timeout']);
    expect(state).toEqual({ after: 5, own: [] });
  });

  it('[BR-13] a reply from a transcript saves the session and the next line, and the next list starts there (valid)', async () => {
    const asked: unknown[] = [];
    const run = world({
      replies: done([{ id: 'r1.json', session: 's', text: 'hello', next: 12 }]),
    });
    const spool = {
      ...run.deps.spool,
      list: async (seen?: BridgeState['seen']) => {
        asked.push(seen);
        return run.deps.spool.list();
      },
    };
    const start = { after: 5, own: [], seen: { session: 's', line: 3 } };
    const pass = await passOnce({ ...run.deps, spool }, start);
    expect(asked).toEqual([{ session: 's', line: 3 }]);
    expect(pass.state.seen).toEqual({ session: 's', line: 12 });
    expect(run.saved.at(-1)?.seen).toEqual({ session: 's', line: 12 });
  });

  it('[BR-14] the feed runs after a good pass, its new state is saved and its failure is the failure of the pass (valid, invalid)', async () => {
    const run = world({
      feed: async (state) =>
        Promise.resolve({ state: { ...state, events: 9 }, failure: 'status: x' }),
    });
    const pass = await passOnce(run.deps, { after: 5, own: [] });
    expect(pass).toEqual({ state: { after: 5, own: [], events: 9 }, failure: 'status: x' });
    expect(run.saved).toEqual([{ after: 5, own: [], events: 9 }]);
  });

  it('[BR-15] the feed does not run after a failed read of the chat (exceptional)', async () => {
    let ran = 0;
    const run = world({
      pages: [failed('timeout')],
      feed: async (state) => {
        ran += 1;
        return Promise.resolve({ state, failure: undefined });
      },
    });
    await passOnce(run.deps, { after: 5, own: [] });
    expect(ran).toBe(0);
  });

  it('[BR-16] the wait doubles with each failure in a row up to its maximum, a good pass resets it, and the same failure is told one time (valid, exceptional)', async () => {
    const down = failed('timeout');
    const run = world({ pages: [down, down, down, down, page([]), down], passes: 6 });
    await runBridge(run.deps, { after: 5, own: [] });
    expect(run.waits).toEqual([5000, 10_000, 20_000, 20_000, 3000, 5000]);
    expect(run.lines).toEqual([
      'read: timeout',
      'works again after: read: timeout',
      'read: timeout',
    ]);
    expect(failureWait(5000, PACE)).toBe(PACE.failureMaxMs);
  });

  it('[BR-17] a slow or a failing feed does not hold the desk or the other feed, and each keeps its own part of the state (valid)', async () => {
    const pages = [page([message(6, OWNER, 'one')]), page([message(7, OWNER, 'two')])];
    let release: () => void = () => undefined;
    const slow = new Promise<void>((resolve) => {
      release = resolve;
    });
    const run = world({
      pages,
      feeds: [
        async (state) => {
          await slow;
          return { state: { ...state, after: 1, events: 9 }, failure: undefined };
        },
        async (state) => Promise.resolve({ state, failure: 'runners: offline' }),
      ],
    });
    const deps = {
      ...run.deps,
      running: () => run.sent.length < 2,
      terminal: {
        send: async (text: string) => {
          if (text === 'two') release();
          return run.deps.terminal.send(text);
        },
      },
    };
    const state = await runBridge(deps, { after: 5, own: [] });
    expect(run.sent).toEqual(['one', 'two']);
    expect(state).toEqual({ after: 7, own: [], events: 9, traces: undefined });
    expect(run.saved.at(-1)).toEqual(state);
    expect(run.lines).toEqual(['runners: offline']);
  });

  it('[BR-18] the desk rests with the bell after a good pass and with the plain wait after a failure (valid, invalid)', async () => {
    const run = world({ pages: [page([]), failed('timeout')], passes: 2 });
    const rests: number[] = [];
    const rest = async (ms: number): Promise<void> => {
      rests.push(ms);
      return Promise.resolve();
    };
    await runBridge({ ...run.deps, rest }, { after: 5, own: [] });
    expect(rests).toEqual([PACE.pollMs]);
    expect(run.waits).toEqual([PACE.failureMs]);
  });

  it('[BR-19] a desk session that can not start again is the failure of the pass, and no message of the chat is read and lost (exceptional)', async () => {
    const run = world({ pages: [page([message(6, OWNER, 'A')])] });
    const terminal = { ...run.deps.terminal, tend: async () => Promise.resolve(failed('gone')) };
    const start: BridgeState = { after: 5, own: [] };
    expect(await passOnce({ ...run.deps, terminal }, start)).toEqual({
      state: start,
      failure: 'desk: gone',
    });
    expect(run.sent).toEqual([]);
  });

  it('[BR-20] a failed save of a feed is a failure of that feed (exceptional)', async () => {
    const run = world({
      failSave: true,
      feeds: [
        async (state) => Promise.resolve({ state: { ...state, events: 9 }, failure: undefined }),
      ],
      passes: 2,
    });
    await runBridge(run.deps, { after: 5, own: [] });
    expect(run.lines).toEqual(['state: disk full']);
  });
});
