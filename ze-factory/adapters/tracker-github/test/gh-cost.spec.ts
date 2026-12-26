import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { all } from '@better-effect/core';
import { ok, op, panic, run, yieldNow } from '@better-effect/kernel';
import type { Clock, Op } from '@better-effect/kernel';
import { DEFAULT_GH_BUDGET } from '@better-effect/zf-model';
import type { TrackerError } from '@better-effect/zf-model';
import type { Exec, TrackerPort } from '@better-effect/zf-ports';
import { boardAccess } from '../src/board-source.ts';
import { ghCounter } from '../src/gh-count.ts';
import { trackerPort } from '../src/tracker-port.ts';

const SLOTS = 38;
const FIRST_PULL = 1000;
const ALIAS: Readonly<RegExp> = Object.freeze(/\bi(\d+):issueOrPullRequest/gu);
const CLOCK: Clock = { now: () => 0, sleep: async () => yieldNow() };

function row(n: number): Record<string, unknown> {
  const comment = {
    id: `IC_${String(n)}`,
    fullDatabaseId: String(n),
    url: '',
    author: { login: 'octo', __typename: 'User' },
    authorAssociation: 'OWNER',
    createdAt: '2026-12-18T09:00:00Z',
    updatedAt: '2026-12-18T09:00:00Z',
    body: 'note',
  };
  return {
    number: n,
    fullDatabaseId: String(n),
    url: '',
    title: '',
    body: '',
    createdAt: '2026-12-18T09:00:00Z',
    ...(n >= FIRST_PULL ? { pullState: 'OPEN' } : { state: 'OPEN' }),
    labels: { totalCount: 0, nodes: [] },
    assignees: { totalCount: 0, nodes: [] },
    comments: { totalCount: 1, nodes: [comment] },
    blockedBy: { totalCount: 0, nodes: [] },
  };
}

function answerOf(args: readonly string[], pullsKnown: boolean): string {
  const query = args.find((arg) => arg.startsWith('query=')) ?? '';
  const numbers = [...query.matchAll(ALIAS)].map((found) => Number(found[1]));
  if (numbers.length > 0) {
    const rows = new Map(
      numbers.map((n) => [`i${String(n)}`, n >= FIRST_PULL && !pullsKnown ? null : row(n)]),
    );
    return JSON.stringify({ data: { repository: Object.fromEntries(rows) } });
  }
  if (args.includes('--input')) {
    const edits = new Map(
      Array.from({ length: SLOTS }, (_, at) => [`e${String(at)}`, { issueComment: { id: 'x' } }]),
    );
    return JSON.stringify({ data: Object.fromEntries(edits) });
  }
  if (query.includes('updateIssueComment')) {
    return JSON.stringify({ data: { updateIssueComment: { issueComment: { id: 'x' } } } });
  }
  const at = '2026-12-18T09:00:00Z';
  return args.some((arg) => arg.includes('/comments'))
    ? ''
    : JSON.stringify({ number: 1, id: 1, title: '', state: 'open', labels: [], created_at: at });
}

interface Cost {
  readonly port: TrackerPort;
  readonly spent: (work: readonly Op<unknown, TrackerError>[]) => Promise<Record<string, number>>;
}

function costOf(
  folder: string,
  input: { readonly batchMs: number; readonly pullsKnown: boolean },
): Cost {
  const counter = ghCounter();
  const exec: Exec = (call) => async () =>
    Promise.resolve(ok({ code: 0, stdout: answerOf(call.args, input.pullsKnown), stderr: '' }));
  const port = trackerPort({
    repository: 'o/r',
    command: ['gh'],
    remoteRefs: () => async () => Promise.resolve(ok([])),
    bodyFolder: folder,
    exec: counter.wrap(exec),
    trustedLogins: [],
    budget: { ...DEFAULT_GH_BUDGET, writeGapMs: 0, batchMs: input.batchMs },
    now: () => 0,
  });
  return {
    port,
    spent: async (work) => {
      counter.tally();
      const done = await run(all(work), {}, { clock: CLOCK });
      expect(done.kind).toBe('ok');
      return { ...counter.tally().kinds };
    },
  };
}

function items(port: TrackerPort, numbers: readonly number[]): Op<unknown, TrackerError> {
  return port.heldItems?.(numbers) ?? port.issue(0);
}

function linked(port: TrackerPort, numbers: readonly number[]): Op<unknown, TrackerError> {
  return op<{ errors: TrackerError }>('linked')(async (ctx) => {
    const read = port.heldItems;
    if (read === undefined) return panic('no item read');
    const found = await ctx.use(read(numbers));
    const missing = numbers.filter((n) => !found.has(n));
    return ctx.use(all(missing.flatMap((n) => [port.issue(n), port.comments(n)])));
  });
}

const SLOT_NUMBERS = Object.freeze(Array.from({ length: SLOTS }, (_, at) => at + 1));
const LINKED = Object.freeze(
  Array.from({ length: 20 }, (_, at) => (at < 11 ? at + 100 : FIRST_PULL + at)),
);
const OLD = Object.freeze({ batchMs: 0, pullsKnown: false });
const NEW = Object.freeze({ batchMs: DEFAULT_GH_BUDGET.batchMs, pullsKnown: true });

describe('the calls that 38 slots cost: unit tests generated from this BDD description: Given a gh that counts its calls, When 38 slots pass their ownership gate, beat, read 20 linked numbers of which 9 are pull requests, and the board reads its lines, Then the batched port needs a small part of the calls of the plain one, and a batch time of 0 keeps the old count', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'ad-gh-cost-'));
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it('[GHX-01] 38 ownership reads at one moment cost 2 queries in place of 38 (valid)', async () => {
    const reads = (port: TrackerPort) => SLOT_NUMBERS.map((n) => items(port, [n]));
    const old = costOf(folder, OLD);
    const now = costOf(folder, NEW);
    expect(await old.spent(reads(old.port))).toStrictEqual({ 'graphql.items': SLOTS });
    expect(await now.spent(reads(now.port))).toStrictEqual({ 'graphql.items': 2 });
  });

  it('[GHX-02] 38 beats on one mark cost 2 mutations in place of 38 (valid)', async () => {
    const beats = (port: TrackerPort) => SLOT_NUMBERS.map((n) => port.editComment(n, 'lease'));
    const old = costOf(folder, OLD);
    const now = costOf(folder, NEW);
    for (const each of [old, now]) await each.spent([items(each.port, SLOT_NUMBERS)]);
    expect(await old.spent(beats(old.port))).toStrictEqual({ 'graphql.edit': SLOTS });
    expect(await now.spent(beats(now.port))).toStrictEqual({ 'graphql.edit': 2 });
  });

  it('[GHX-03] 20 linked numbers with 9 pull requests cost no REST read in place of 18 (valid)', async () => {
    const old = costOf(folder, OLD);
    const now = costOf(folder, NEW);
    expect(await old.spent([linked(old.port, LINKED)])).toStrictEqual({
      'graphql.items': 1,
      'issues.get': 9,
      'issues.comments': 9,
    });
    expect(await now.spent([linked(now.port, LINKED)])).toStrictEqual({ 'graphql.items': 1 });
  });

  it('[GHX-04] the comments of 8 board lines cost one query, and a plain board sends no call through the tracker (invalid, exceptional)', async () => {
    const now = costOf(folder, NEW);
    const access = boardAccess(now.port);
    const held = typeof access === 'object' ? access.held : undefined;
    const reads = SLOT_NUMBERS.slice(0, 8).map((n) => held?.(n, 'comments') ?? items(now.port, []));
    expect(await now.spent(reads)).toStrictEqual({ 'graphql.items': 1 });
    expect(boardAccess(costOf(folder, OLD).port)).toBeUndefined();
  });
});
