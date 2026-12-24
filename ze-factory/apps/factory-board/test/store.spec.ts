import { describe, expect, it } from '@rstest/core';
import { NO_STORE, runPolling, storedComments } from '../src/index.ts';
import type {
  BoardComment,
  CommentStore,
  FetchInit,
  FetchLike,
  PollDeps,
  ReaderMemory,
  StoredBoard,
} from '../src/index.ts';
import { BOARD_CONFIG, DAY_MS, FULL_READ_MS, POLL_MS } from '../src/config.ts';

const NOW = Date.parse('2026-12-21T18:52:00Z');
const SECOND_MS = 1000;
const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const RESET_MS = NOW + 3_000_000;
const API = 'http://127.0.0.1:4180/api';
const CLAIM_BODY =
  'CLAIM stage=red worker=valorkin/mac/hd-worker-1 model=gpt-6-luna lease-until=2026-12-21T19:21:48Z step=in-red head=none run=valorkin/mac/hd-worker-1@20261221T173253Z';

interface Call {
  readonly url: string;
  readonly init: FetchInit;
}

type Handler = (call: Call) => Response | Error;
type CallKind = 'repo' | 'sweep' | 'graphql';

function kindOf(url: string): CallKind {
  const path = new URL(url).pathname;
  if (path.endsWith('/graphql')) return 'graphql';
  return path.endsWith('/issues/comments') ? 'repo' : 'sweep';
}

function limits(): Record<string, string> {
  return {
    'x-ratelimit-remaining': '4711',
    'x-ratelimit-limit': '5000',
    'x-ratelimit-reset': String(RESET_MS / SECOND_MS),
  };
}

function json(
  body: unknown,
  headers: Readonly<Record<string, string>> = limits(),
  status = 200,
): Response {
  return new Response(JSON.stringify(body), { status, headers });
}

function restOf(comment: BoardComment): Record<string, unknown> {
  return {
    id: comment.id,
    body: comment.body,
    created_at: comment.createdAt,
    updated_at: comment.updatedAt,
    user: { login: comment.author },
    issue_url: `https://api.github.com/repos/better-effect/effect/issues/${String(comment.issue)}`,
    html_url: comment.url,
  };
}

function make(id: number, issue: number, body: string, updatedAt: string): BoardComment {
  return {
    id,
    issue,
    author: 'valorkin',
    createdAt: updatedAt,
    updatedAt,
    url: `https://github.com/better-effect/effect/issues/${String(issue)}#issuecomment-${String(id)}`,
    body,
  };
}

function ago(offset: number): string {
  return new Date(NOW - offset).toISOString();
}

const C1 = make(1, 384, 'a first comment', ago(HOUR_MS));
const C2 = make(2, 385, CLAIM_BODY, ago(20 * 60 * SECOND_MS));
const C3 = make(3, 384, 'a third comment', ago(5 * 60 * SECOND_MS));
const OLD = make(4, 384, 'a comment of two days ago', ago(2 * DAY_MS));
const START = make(
  9001,
  3050,
  'CONTRIBUTE START 2026-12-19T10:00:00Z start=valorkin/mac@20261219T100000Z login=valorkin machine=mac prefix=hd slots=hd-worker-1:codex:gpt-6-luna',
  '2026-12-19T10:00:00Z',
);
const EDGE = make(5, 386, 'one day and a second old', ago(DAY_MS + SECOND_MS));

function gql(): unknown {
  return {
    data: {
      repository: {
        pullRequests: { nodes: [] },
        sweepLog: { nodes: [{ number: 3050 }] },
      },
    },
  };
}

interface Route {
  readonly repo?: (call: Call, index: number) => Response | Error;
}

interface Rig {
  readonly fetch: FetchLike;
  readonly calls: Call[];
  readonly log: string[];
}

function rigOf(route: Route = {}): Rig {
  const calls: Call[] = [];
  const log: string[] = [];
  let repos = 0;
  const handler: Handler = (call) => {
    const kind = kindOf(call.url);
    if (kind === 'graphql') return json(gql());
    if (kind === 'sweep') return json([]);
    const index = repos;
    repos += 1;
    return route.repo === undefined ? json([]) : route.repo(call, index);
  };
  const fetch: FetchLike = async (url, init) => {
    const call = { url, init };
    calls.push(call);
    log.push(`fetch ${kindOf(url)}`);
    const answer = handler(call);
    return answer instanceof Error ? await Promise.reject(answer) : answer;
  };
  return { fetch, calls, log };
}

interface FakeStore {
  readonly commentStore: CommentStore;
  readonly saves: (readonly BoardComment[])[];
  readonly stored: StoredBoard[];
  readonly loads: () => number;
}

function storeOf(
  loaded: readonly BoardComment[],
  log: string[] = [],
  times: Pick<StoredBoard, 'lastFullAt' | 'lastOkAt'> = { lastFullAt: NOW, lastOkAt: NOW },
): FakeStore {
  const saves: (readonly BoardComment[])[] = [];
  const stored: StoredBoard[] = [];
  let loads = 0;
  return {
    saves,
    stored,
    loads: () => loads,
    commentStore: {
      load: async () => {
        loads += 1;
        return await Promise.resolve({ comments: loaded, ...times });
      },
      save: async (board) => {
        log.push('save');
        saves.push(board.comments);
        stored.push(board);
        await Promise.resolve();
      },
    },
  };
}

interface Run {
  readonly iterations: number;
  readonly rig: Rig;
  readonly store: CommentStore;
  readonly step?: number;
  readonly published?: ReaderMemory[];
}

async function polled(run: Run): Promise<void> {
  let now = NOW;
  let left = run.iterations;
  const deps: PollDeps = {
    fetch: run.rig.fetch,
    now: () => now,
    wait: async (ms) => {
      run.rig.log.push(`wait ${String(ms)}`);
      now += run.step ?? ms;
      await Promise.resolve();
    },
    visible: () => true,
    running: () => {
      if (left === 0) return false;
      left -= 1;
      return true;
    },
    publish: (memory) => {
      run.published?.push(memory);
      run.rig.log.push(`publish ${memory.comments.map((item) => item.id).join(',')}`);
    },
    apiRoot: API,
    store: run.store,
  };
  await runPolling(deps);
}

function sinceOf(call: Call | undefined): string | null {
  return new URL(call?.url ?? 'http://none').searchParams.get('since');
}

describe('factory board comment store: unit tests generated from this BDD description: Given a fake comment store that holds comments, a fake fetch of the own server of the board and an input clock, When the polling loop starts and reads, Then the stored comments are published before any fetch, the first read is a delta from the newest stored update with no sweep log read, and the store is saved after the read with the merged comments (FBS-01); ten minutes after the load a full read runs and a comment that is missing from the full answer is gone from the memory and from the next save (FBS-02); the window drops a stored repository comment older than one day and keeps a sweep log comment up to seven days, and when nothing remains there is no early publish and the first read is full (FBS-03); a read that fails with a 401, a limit or a network failure saves nothing (FBS-04); the stored records are checked one by one, a store with nothing gives a full first read, and the no-op store loads nothing (FBS-05); a reload keeps the time of the last full read and of the last good read, so a ghost comment is gone at most ten minutes after the last real full read and the restored head shows the time of the last good read (FBS-06); a missing, future or invalid time, and a store whose newest comment is older than the window, give a full first read (FBS-07); the store is saved only when the comments or the time of the last full read changed, so a read that changed nothing or a failed read writes nothing (FBS-08, FBS-09)', () => {
  it('[FBS-01] stored comments are published before any fetch, the first read is a delta with since of the newest stored update and no sweep log read, and the save after it holds the stored and the fresh comments in order after the publish (valid)', async () => {
    const rig = rigOf({ repo: () => json([restOf(C3)]) });
    const fake = storeOf([C1, C2], rig.log);
    await polled({ iterations: 1, rig, store: fake.commentStore });
    expect(rig.log).toStrictEqual([
      'publish 1,2',
      'fetch repo',
      'fetch graphql',
      'publish 1,2,3',
      'save',
      `wait ${String(POLL_MS)}`,
    ]);
    expect(rig.calls.map((call) => kindOf(call.url))).toStrictEqual(['repo', 'graphql']);
    expect(sinceOf(rig.calls.at(0))).toBe(C2.updatedAt);
    expect(fake.saves).toStrictEqual([[C1, C2, C3]]);
    expect(fake.stored.at(0)).toStrictEqual({
      comments: [C1, C2, C3],
      lastFullAt: NOW,
      lastOkAt: NOW,
    });
    expect(fake.loads()).toBe(1);
  });

  it('[FBS-02] ten minutes after the load a full read runs, and a comment that the full answer lacks is gone from the memory and from the next save (valid)', async () => {
    const rig = rigOf({
      repo: (_call, index) => (index === 0 ? json([restOf(C3)]) : json([restOf(C2)])),
    });
    const fake = storeOf([C1, C2], rig.log);
    await polled({ iterations: 2, rig, store: fake.commentStore, step: FULL_READ_MS });
    expect(rig.calls.map((call) => kindOf(call.url))).toStrictEqual([
      'repo',
      'graphql',
      'repo',
      'graphql',
      'sweep',
    ]);
    expect(sinceOf(rig.calls.at(2))).toBe(new Date(NOW + FULL_READ_MS - DAY_MS).toISOString());
    expect(fake.saves.map((saved) => saved.map((item) => item.id))).toStrictEqual([[1, 2, 3], [2]]);
    expect(rig.log.filter((line) => line.startsWith('publish')).at(-1)).toBe('publish 2');
  });

  it('[FBS-03] a stored repository comment older than the window is dropped, a sweep log comment of three days is kept, an empty rest gives no early publish and a full first read, and the window is the day of the config (valid and invalid)', async () => {
    expect(BOARD_CONFIG.storeWindowMs).toBe(DAY_MS);
    const mixed = rigOf();
    await polled({
      iterations: 1,
      rig: mixed,
      store: storeOf([OLD, EDGE, START, C1]).commentStore,
    });
    expect(mixed.log.at(0)).toBe('publish 9001,1');
    expect(sinceOf(mixed.calls.at(0))).toBe(C1.updatedAt);
    expect(mixed.calls.map((call) => kindOf(call.url))).toStrictEqual(['repo', 'graphql']);
    const onlyOld = rigOf();
    await polled({ iterations: 1, rig: onlyOld, store: storeOf([OLD, EDGE]).commentStore });
    expect(onlyOld.log.at(0)).toBe('fetch repo');
    expect(onlyOld.calls.map((call) => kindOf(call.url))).toStrictEqual([
      'repo',
      'graphql',
      'sweep',
    ]);
    expect(sinceOf(onlyOld.calls.at(0))).toBe(new Date(NOW - DAY_MS).toISOString());
    const sweepOnly = rigOf();
    await polled({ iterations: 1, rig: sweepOnly, store: storeOf([OLD, START]).commentStore });
    expect(sweepOnly.log.at(0)).toBe('publish 9001');
    expect(sweepOnly.calls.map((call) => kindOf(call.url))).toStrictEqual([
      'repo',
      'graphql',
      'sweep',
    ]);
  });

  it('[FBS-04] a read that fails with a 401, a limit or a network failure saves nothing, and a failure after a good read leaves the one save of the good read (invalid)', async () => {
    const failing: readonly (readonly [string, Response | Error])[] = [
      ['401', json({ message: 'Bad credentials' }, limits(), 401)],
      [
        '403',
        json(
          {},
          { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(RESET_MS / SECOND_MS) },
          403,
        ),
      ],
      ['502', json({}, limits(), 502)],
      ['network', new Error('connect ECONNRESET')],
    ];
    for (const [name, answer] of failing) {
      const rig = rigOf({ repo: () => answer });
      const fake = storeOf([C1, C2], rig.log);
      await polled({ iterations: 1, rig, store: fake.commentStore });
      expect(fake.saves, name).toStrictEqual([]);
      expect(
        rig.log.filter((line) => line === 'save'),
        name,
      ).toStrictEqual([]);
      expect(
        rig.log.filter((line) => line.startsWith('publish')),
        name,
      ).toStrictEqual(['publish 1,2', 'publish 1,2']);
    }
    const rig = rigOf({
      repo: (_call, index) => (index === 0 ? json([restOf(C3)]) : new Error('down')),
    });
    const fake = storeOf([C1], rig.log);
    await polled({ iterations: 2, rig, store: fake.commentStore });
    expect(fake.saves).toStrictEqual([[C1, C3]]);
  });

  it('[FBS-05] the stored records are checked one by one and only the valid ones stay, a value that is no list gives nothing, a store that loads nothing gives a full first read, and the no-op store loads nothing and saves without a failure (exceptional)', async () => {
    const good = C1;
    const records: readonly unknown[] = [
      good,
      null,
      'text',
      7,
      [good],
      { ...good, id: '5' },
      { ...good, id: 6, url: undefined },
      { ...good, id: 7, issue: '384' },
      { ...good, id: 8, body: 5 },
      { ...good, id: 9, author: undefined },
      { id: 10 },
      { ...good, id: 11, updatedAt: 12 },
      { ...good, id: 12, createdAt: null },
      { ...good, id: 13 },
    ];
    expect(storedComments(records).map((item) => item.id)).toStrictEqual([1, 13]);
    expect(storedComments(records).at(0)).toStrictEqual(good);
    for (const value of [undefined, null, 'x', 5, {}, { length: 1 }]) {
      expect(storedComments(value)).toStrictEqual([]);
    }
    expect(storedComments([])).toStrictEqual([]);
    const nothing = { comments: [], lastFullAt: undefined, lastOkAt: undefined };
    expect(await NO_STORE.load()).toStrictEqual(nothing);
    await NO_STORE.save({ comments: [C1], lastFullAt: NOW, lastOkAt: NOW });
    expect(await NO_STORE.load()).toStrictEqual(nothing);
    expect(Object.isFrozen(NO_STORE)).toBe(true);
    const rig = rigOf();
    await polled({ iterations: 1, rig, store: NO_STORE });
    expect(rig.calls.map((call) => kindOf(call.url))).toStrictEqual(['repo', 'graphql', 'sweep']);
    expect(rig.log.at(0)).toBe('fetch repo');
  });

  it('[FBS-06] a reload keeps the time of the last full read: with a full read 9 minutes old the first read is a delta and a ghost comment is gone with the full read one minute later and not before, the restored head has the time of the last good read with no failure, and a delta that changed nothing saves nothing while the full read saves its own time (valid)', async () => {
    const rig = rigOf({ repo: () => json([]) });
    const published: ReaderMemory[] = [];
    const fake = storeOf([C1, C2], rig.log, {
      lastFullAt: NOW - FULL_READ_MS + MINUTE_MS,
      lastOkAt: NOW - 2 * MINUTE_MS,
    });
    await polled({ iterations: 3, rig, store: fake.commentStore, step: 31 * SECOND_MS, published });
    expect(rig.calls.map((call) => kindOf(call.url))).toStrictEqual([
      'repo',
      'graphql',
      'repo',
      'graphql',
      'repo',
      'graphql',
      'sweep',
    ]);
    const [restored] = published;
    expect(restored?.status.lastOkAt).toBe(NOW - 2 * MINUTE_MS);
    expect(restored?.status.failure).toBeUndefined();
    expect(restored?.lastFullAt).toBe(NOW - FULL_READ_MS + MINUTE_MS);
    expect(restored?.pullsTotal).toBeUndefined();
    expect(fake.stored.map((board) => board.lastFullAt)).toStrictEqual([NOW + 62 * SECOND_MS]);
    expect(fake.stored.map((board) => board.lastOkAt)).toStrictEqual([NOW + 62 * SECOND_MS]);
    expect(fake.saves.map((saved) => saved.map((item) => item.id))).toStrictEqual([[]]);
  });

  it('[FBS-07] a stored time of the last full read that is missing, is in the future or is no number gives a full first read, and an old store whose newest comment is older than the window is published and then read in full (invalid and exceptional)', async () => {
    const bad: readonly (readonly [string, number | undefined])[] = [
      ['missing', undefined],
      ['future', NOW + HOUR_MS],
      ['not a number', Number.NaN],
    ];
    for (const [name, lastFullAt] of bad) {
      const rig = rigOf();
      const published: ReaderMemory[] = [];
      const fake = storeOf([C1, C2], rig.log, { lastFullAt, lastOkAt: NOW });
      await polled({ iterations: 1, rig, store: fake.commentStore, published });
      expect(rig.log.at(0), name).toBe('publish 1,2');
      expect(
        rig.calls.map((call) => kindOf(call.url)),
        name,
      ).toStrictEqual(['repo', 'graphql', 'sweep']);
      expect(published.at(0)?.lastFullAt, name).toBeUndefined();
    }
    const rig = rigOf();
    const fake = storeOf([START], rig.log, { lastFullAt: NOW - MINUTE_MS, lastOkAt: NOW });
    await polled({ iterations: 1, rig, store: fake.commentStore });
    expect(rig.log.at(0)).toBe('publish 9001');
    expect(rig.calls.map((call) => kindOf(call.url))).toStrictEqual(['repo', 'graphql', 'sweep']);
    expect(sinceOf(rig.calls.at(0))).toBe(new Date(NOW - DAY_MS).toISOString());
  });

  it('[FBS-08] a read that changed nothing saves nothing, a read with a new comment saves once with it, and the same answer again saves nothing more (valid)', async () => {
    const idle = rigOf({ repo: () => json([]) });
    const quiet = storeOf([C1, C2], idle.log);
    await polled({ iterations: 3, rig: idle, store: quiet.commentStore });
    expect(quiet.saves).toStrictEqual([]);
    const rig = rigOf({
      repo: (_call, index) => (index === 1 ? json([]) : json([restOf(C3)])),
    });
    const fake = storeOf([C1, C2], rig.log);
    await polled({ iterations: 3, rig, store: fake.commentStore });
    expect(fake.saves).toStrictEqual([[C1, C2, C3]]);
    expect(rig.log.filter((line) => line === 'save')).toHaveLength(1);
  });

  it('[FBS-09] a failed read saves nothing and the next good read saves its new comments, an edit of the newest comment saves again, and a full read saves its own time even with the same comments (invalid and exceptional)', async () => {
    const failing = rigOf({
      repo: (_call, index) =>
        index === 0 ? json({ message: 'no' }, limits(), 401) : json([restOf(C3)]),
    });
    const afterFailure = storeOf([C1, C2], failing.log);
    await polled({ iterations: 2, rig: failing, store: afterFailure.commentStore });
    expect(afterFailure.saves).toStrictEqual([[C1, C2, C3]]);
    const edited = { ...C2, body: 'an edited claim', updatedAt: ago(MINUTE_MS) };
    const editing = rigOf({ repo: () => json([restOf(edited)]) });
    const afterEdit = storeOf([C1, C2], editing.log);
    await polled({ iterations: 2, rig: editing, store: afterEdit.commentStore });
    expect(afterEdit.saves).toStrictEqual([[C1, edited]]);
    const full = rigOf({ repo: () => json([restOf(C1), restOf(C2)]) });
    const afterFull = storeOf([C1, C2], full.log, {
      lastFullAt: NOW - FULL_READ_MS,
      lastOkAt: NOW,
    });
    await polled({ iterations: 2, rig: full, store: afterFull.commentStore });
    expect(afterFull.stored.map((board) => board.lastFullAt)).toStrictEqual([NOW]);
  });
});
