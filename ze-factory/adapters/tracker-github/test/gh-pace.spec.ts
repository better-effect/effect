import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { ok, panic, run as runOp } from '@better-effect/kernel';
import type { Clock, Op } from '@better-effect/kernel';
import type { GhBudgetConfig, TrackerError } from '@better-effect/zf-model';
import type { Exec, ExecInput, ExecOutput } from '@better-effect/zf-ports';
import { ghPace, restCall } from '../src/gh-pace.ts';
import { trackerPort } from '../src/tracker-port.ts';
import { runnerOf } from '../src/tracker-run.ts';

const START = 1_800_000_000_000;
const HOUR = 3_600_000;
const RESET = START + HOUR;
const ISSUE = ['api', 'repos/o/r/issues/1'];

function rate(remaining: number, resetAt = RESET, resource = 'core') {
  return { limit: 5000, remaining, resetAt, resource };
}

function head(remaining: number): string {
  return [
    'HTTP/2.0 200 OK',
    'Etag: "e"\r',
    'X-Ratelimit-Limit: 5000\r',
    `X-Ratelimit-Remaining: ${String(remaining)}\r`,
    `X-Ratelimit-Reset: ${String(RESET / 1000)}\r`,
    'X-Ratelimit-Resource: core\r',
    '\r',
    '',
  ].join('\n');
}

const ISSUE_JSON = JSON.stringify({
  number: 1,
  id: 11,
  title: 't',
  body: 'b',
  state: 'open',
  labels: [],
  updated_at: '2026-12-01T00:00:00Z',
});

interface Rig {
  readonly port: ReturnType<typeof trackerPort>;
  readonly spawned: ExecInput[];
  readonly answers: ExecOutput[];
  readonly clock: { now: number };
}

function rigOf(folder: string, budget: Partial<GhBudgetConfig> = {}): Rig {
  const spawned: ExecInput[] = [];
  const answers: ExecOutput[] = [];
  const clock = { now: START };
  const exec: Exec = (input) => {
    spawned.push(input);
    const next = answers.shift() ?? { code: 0, stdout: `${head(4000)}${ISSUE_JSON}`, stderr: '' };
    return async () => Promise.resolve(ok(next));
  };
  const port = trackerPort({
    repository: 'o/r',
    command: ['gh'],
    remoteRefs: () => async () => Promise.resolve(ok([])),
    bodyFolder: folder,
    exec,
    trustedLogins: [],
    budget: { cacheEntries: 10, reservePercent: 15, ...budget },
    now: () => clock.now,
  });
  return { port, spawned, answers, clock };
}

async function outcome<A>(rig: Rig, made: Op<A, TrackerError>): Promise<string> {
  const time: Clock = { now: () => rig.clock.now, sleep: async () => Promise.resolve() };
  const result = await runOp(made, {}, { clock: time });
  if (result.kind === 'ok') return 'ok';
  if (result.kind !== 'failure') return result.kind;
  return `${result.error.class}:${result.error.refused ?? 'none'}`;
}

describe('REST budget pacing: unit tests generated from this BDD description: Given the rate limit headers of the REST answers, When the remaining budget falls under the reserve or the spend per minute would empty it before the reset, Then the budget is low, a may call to REST is refused at once as budget-low with no gh spawn, a must call and a may call to graphql still go, the budget is ok again once the reset time passes, and the rate limit pause still holds every call', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'ad-gh-pace-'));
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it('[GHB-01] a remaining budget under 15 % of the limit is low, refuses may REST calls and passes must calls (valid)', () => {
    const pace = ghPace(15);
    pace.observe(rate(700), START, ISSUE);
    expect(pace.budget(START)).toStrictEqual({
      limit: 5000,
      remaining: 700,
      resetAt: RESET,
      low: true,
      level: 'slow',
    });
    expect(pace.refuses('may', ISSUE, START)).toBe(true);
    expect(pace.refuses('must', ISSUE, START)).toBe(false);
    expect(pace.refuses('may', ['api', 'graphql', '-f', 'query=q'], START)).toBe(false);
    expect(pace.refuses('may', ['issue', 'list'], START)).toBe(false);
  });

  it('[GHB-20] with claimCreates the budget tells how long the write lane has no room for a claim, and with 0 it never does (valid, invalid)', async () => {
    for (const claimCreates of [3, 0]) {
      const rig = rigOf(folder, { claimCreates, createsPerHour: 3, writeGapMs: 0 });
      expect(await outcome(rig, rig.port.issue(1))).toBe('ok');
      expect(rig.port.budget?.()).not.toHaveProperty('writesShutMs');
      await outcome(rig, rig.port.postComment(1, 'x'));
      rig.clock.now += 1000;
      expect(rig.port.budget?.()?.writesShutMs).toBe(claimCreates === 0 ? undefined : HOUR - 1000);
    }
  });

  it('[GHB-02] a spend that would empty the budget before the reset is low, and a slow spend is not (valid)', () => {
    const fast = ghPace(15);
    fast.observe(rate(5000), START, ISSUE);
    fast.observe(rate(4800), START + 120_000, ISSUE);
    expect(fast.budget(START + 120_000)?.low).toBe(true);
    const slow = ghPace(15);
    slow.observe(rate(5000), START, ISSUE);
    slow.observe(rate(4990), START + 120_000, ISSUE);
    expect(slow.budget(START + 120_000)?.low).toBe(false);
  });

  it('[GHB-03] once the reset time passes the budget is ok again and a may call goes (valid)', () => {
    const pace = ghPace(15);
    pace.observe(rate(10), START, ISSUE);
    expect(pace.refuses('may', ISSUE, START)).toBe(true);
    expect(pace.budget(RESET)).toStrictEqual({
      limit: 5000,
      remaining: 5000,
      resetAt: RESET,
      low: false,
      level: 'ok',
    });
    expect(pace.refuses('may', ISSUE, RESET)).toBe(false);
  });

  it('[GHB-04] no sample, a graphql sample or a span under one minute gives no low budget (invalid)', () => {
    const pace = ghPace(15);
    expect(pace.budget(START)).toBeUndefined();
    pace.observe(rate(10, RESET, 'graphql'), START, ['api', 'graphql', '-f', 'query=q']);
    expect(pace.budget(START)).toBeUndefined();
    pace.observe(rate(5000), START, ISSUE);
    pace.observe(rate(4000), START + 30_000, ISSUE);
    expect(pace.budget(START + 30_000)?.low).toBe(false);
    expect(restCall(['run', 'view', '1'])).toBe(true);
    expect(restCall(['pr', 'view', '1'])).toBe(false);
  });

  it('[GHB-05] the may view of the port is refused as budget-low with no spawn while the must view still reads (valid)', async () => {
    const rig = rigOf(folder);
    const { may } = rig.port;
    rig.answers.push({ code: 0, stdout: `${head(300)}${ISSUE_JSON}`, stderr: '' });
    expect(await outcome(rig, rig.port.issue(1))).toBe('ok');
    expect(rig.port.budget?.()?.low).toBe(true);
    expect(may === undefined ? 'none' : await outcome(rig, may.issue(1))).toBe(
      'rate-limited:budget-low',
    );
    expect(rig.spawned).toHaveLength(1);
    expect(await outcome(rig, rig.port.issue(1))).toBe('ok');
    expect(rig.spawned).toHaveLength(2);
    rig.clock.now = RESET;
    expect(may === undefined ? 'none' : await outcome(rig, may.issue(1))).toBe('ok');
  });

  it('[GHB-06] a rate limit answer still pauses the must and the may views until the reset (exceptional)', async () => {
    const rig = rigOf(folder);
    rig.answers.push({
      code: 1,
      stdout: `${head(0)}{}`,
      stderr: 'gh: API rate limit exceeded for user ID 1. (HTTP 403)',
    });
    expect(await outcome(rig, rig.port.issue(1))).toBe('rate-limited:none');
    expect(await outcome(rig, rig.port.issue(1))).toBe('rate-limited:paused');
    expect(rig.port.may === undefined ? 'none' : await outcome(rig, rig.port.may.issue(1))).toBe(
      'rate-limited:paused',
    );
    expect(rig.spawned).toHaveLength(1);
  });

  it('[GHB-07] a port with no budget config has no may view and no budget (exceptional)', () => {
    const port = trackerPort({
      repository: 'o/r',
      command: ['gh'],
      remoteRefs: () => async () => Promise.resolve(ok([])),
      bodyFolder: folder,
      exec: () => async () => Promise.resolve(ok({ code: 0, stdout: '', stderr: '' })),
      trustedLogins: [],
    });
    expect('may' in port).toBe(false);
    expect(port.budget).toBeUndefined();
  });
});

const GRAPH = ['api', 'graphql', '-f', 'query=q'];

function graphHead(remaining: number, resource: string | undefined): string {
  return [
    'HTTP/2.0 200 OK',
    'X-Ratelimit-Limit: 5000\r',
    `X-Ratelimit-Remaining: ${String(remaining)}\r`,
    `X-Ratelimit-Reset: ${String(RESET / 1000)}\r`,
    ...(resource === undefined ? [] : [`X-Ratelimit-Resource: ${resource}\r`]),
    '\r',
    '',
  ].join('\n');
}

describe('core and graphql budgets apart: unit tests generated from this BDD description: Given answers of the REST core bucket and of the graphql bucket, each named by X-RateLimit-Resource or by the call when the header is missing, When the pace observes them, Then only core answers move the core budget and its low flag, a graphql answer or a header-less graphql call only sets graphqlRemaining, a header-less REST answer counts as core, another bucket such as search changes nothing, and the port reads the graphql headers of a graphql call that is not paged and gives back only its body', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'ad-gh-pace-graph-'));
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it('[GHRB-01] a graphql answer does not move the core budget and shows as graphqlRemaining, and a core answer does move it (valid)', () => {
    const pace = ghPace(15);
    pace.observe(rate(448), START, ISSUE);
    pace.observe(rate(3742, RESET, 'graphql'), START + 1000, GRAPH);
    expect(pace.budget(START + 1000)).toStrictEqual({
      limit: 5000,
      remaining: 448,
      resetAt: RESET,
      low: true,
      level: 'slow',
      graphqlRemaining: 3742,
      graphqlResetAt: RESET,
    });
    pace.observe(rate(261), START + 2000, ISSUE);
    expect(pace.budget(START + 2000)?.remaining).toBe(261);
    expect(pace.budget(START + 2000)?.graphqlRemaining).toBe(3742);
  });

  it('[GHRB-02] with no resource header a graphql call is graphql and a REST call is core, and a search answer changes nothing (invalid)', () => {
    const pace = ghPace(15);
    pace.observe(rate(4000), START, ISSUE);
    pace.observe({ ...rate(3000), resource: undefined }, START + 1000, GRAPH);
    expect(pace.budget(START + 1000)?.remaining).toBe(4000);
    expect(pace.budget(START + 1000)?.graphqlRemaining).toBe(3000);
    pace.observe({ ...rate(3900), resource: undefined }, START + 2000, ISSUE);
    expect(pace.budget(START + 2000)?.remaining).toBe(3900);
    pace.observe(rate(9, RESET, 'search'), START + 3000, ['api', 'search/issues?q=x']);
    expect(pace.budget(START + 3000)?.remaining).toBe(3900);
    expect(pace.budget(START + 3000)?.graphqlRemaining).toBe(3000);
  });

  it('[GHRB-03] a low graphql budget never refuses a may REST call, and a graphql sample alone gives no core budget (invalid, exceptional)', () => {
    const pace = ghPace(15);
    pace.observe(rate(10, RESET, 'graphql'), START, GRAPH);
    expect(pace.budget(START)).toBeUndefined();
    expect(pace.refuses('may', ISSUE, START)).toBe(false);
    pace.observe(rate(4000), START, ISSUE);
    expect(pace.budget(START)?.low).toBe(false);
    expect(pace.refuses('may', ISSUE, START)).toBe(false);
    expect(pace.budget(RESET)?.graphqlRemaining).toBe(5000);
  });

  it('[GHRB-04] [regression] the runner reads the graphql headers of a graphql call that is not paged, gives back only the body, and a paged graphql call keeps its plain arguments (valid, exceptional)', async () => {
    const spawned: ExecInput[] = [];
    const answers: ExecOutput[] = [
      { code: 0, stdout: `${head(448)}${ISSUE_JSON}`, stderr: '' },
      { code: 0, stdout: `${graphHead(3742, 'graphql')}{"data":{}}`, stderr: '' },
      { code: 0, stdout: '{"data":{"page":1}}', stderr: '' },
    ];
    const exec: Exec = (input) => {
      spawned.push(input);
      const next = answers.shift() ?? { code: 0, stdout: '', stderr: '' };
      return async () => Promise.resolve(ok(next));
    };
    const pace = ghPace(15);
    const run = runnerOf({
      command: ['gh'],
      bodyFolder: folder,
      exec,
      timeout: 1000,
      conditional: { entries: 10 },
      pace,
    });
    const time: Clock = { now: () => START, sleep: async () => Promise.resolve() };
    const issue = await runOp(run(ISSUE, { write: false }), {}, { clock: time });
    expect(issue.kind).toBe('ok');
    const graph = await runOp(run(GRAPH, { write: false }), {}, { clock: time });
    expect(graph.kind === 'ok' ? graph.value : graph.kind).toBe('{"data":{}}');
    expect(spawned[1]?.args.slice(0, 3)).toStrictEqual(['api', '-i', 'graphql']);
    expect(pace.budget(START)).toStrictEqual({
      limit: 5000,
      remaining: 448,
      resetAt: RESET,
      low: true,
      level: 'slow',
      graphqlRemaining: 3742,
      graphqlResetAt: RESET,
    });
    const paged = [...GRAPH, '--paginate'];
    const pages = await runOp(run(paged, { write: false }), {}, { clock: time });
    expect(pages.kind === 'ok' ? pages.value : pages.kind).toBe('{"data":{"page":1}}');
    expect(spawned[2]?.args).toStrictEqual(paged);
  });
});

describe('the last calls of a budget: unit tests generated from this BDD description: Given a budget with less than 2 % of its limit left, When calls of the three priorities ask to go, Then the beats, the held items and the writes still go, a normal and a low-value read wait until the reset with the time left and start no gh, the two budgets are judged apart, and every call goes again after the reset', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'ad-gh-first-'));
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it('[GHF-01] under the floor only a first call goes, and the wait is the time to the reset (valid)', () => {
    const pace = ghPace(15);
    pace.observe(rate(99), START, ISSUE);
    expect(pace.keptFor('first', ISSUE, START)).toBeUndefined();
    expect(pace.keptFor('must', ISSUE, START)).toBe(HOUR);
    expect(pace.keptFor('may', ISSUE, START + 1000)).toBe(HOUR - 1000);
    expect(pace.keptFor('must', GRAPH, START)).toBeUndefined();
  });

  it('[GHF-02] at the floor, with no sample or after the reset every call goes (invalid)', () => {
    const pace = ghPace(15);
    expect(pace.keptFor('must', ISSUE, START)).toBeUndefined();
    pace.observe(rate(100), START, ISSUE);
    expect(pace.keptFor('must', ISSUE, START)).toBeUndefined();
    pace.observe(rate(1), START, ISSUE);
    expect(pace.keptFor('must', ISSUE, RESET)).toBeUndefined();
  });

  it('[GHF-03] a low graphql budget keeps back a normal graphql read and no REST read (valid)', () => {
    const pace = ghPace(15);
    pace.observe(rate(5, RESET, 'graphql'), START, GRAPH);
    expect(pace.keptFor('must', GRAPH, START)).toBe(HOUR);
    expect(pace.keptFor('first', GRAPH, START)).toBeUndefined();
    expect(pace.keptFor('must', ISSUE, START)).toBeUndefined();
  });

  it('[GHF-04] the port sends the first view, the held items and a write, and holds a normal read until the reset (exceptional)', async () => {
    const rig = rigOf(folder);
    const { first, heldItems } = rig.port;
    if (first === undefined || heldItems === undefined) return panic('no first view');
    const low = { code: 0, stdout: `${head(40)}${ISSUE_JSON}`, stderr: '' };
    rig.answers.push(low, low, { code: 0, stdout: '', stderr: '' });
    expect(await outcome(rig, rig.port.issue(1))).toBe('ok');
    expect(await outcome(rig, rig.port.issue(1))).toBe('rate-limited:budget-low');
    expect(rig.spawned).toHaveLength(1);
    expect(await outcome(rig, first.issue(1))).toBe('ok');
    expect(await outcome(rig, rig.port.deleteRef('claim/red-1'))).toBe('ok');
    await outcome(rig, heldItems([1]));
    expect(rig.spawned).toHaveLength(4);
    rig.clock.now = RESET;
    expect(await outcome(rig, rig.port.issue(1))).toBe('ok');
  });
});

describe('two rate windows of one login: unit tests generated from this BDD description: Given answers that name two resets of the same budget in turn, When the pace observes them, Then it keeps a sample for each open window and reports the lowest, a window that is over is dropped, and the steps slow, no-claims and first-only follow the percent of the lowest window of the REST or the graphql budget', () => {
  const OTHER = RESET + 102_000;

  it('[GHW-01] the lowest open window decides, whichever answer came last (valid)', () => {
    const pace = ghPace(15);
    pace.observe(rate(300), START, ISSUE);
    pace.observe(rate(4800, OTHER), START + 1000, ISSUE);
    expect(pace.budget(START + 1000)).toMatchObject({ remaining: 300, resetAt: RESET, low: true });
    expect(pace.budget(RESET)).toMatchObject({ remaining: 4800, resetAt: OTHER, low: false });
  });

  it('[GHW-02] the spend is measured inside each window, also when the answers alternate (valid)', () => {
    const pace = ghPace(15);
    for (let minute = 0; minute <= 4; minute += 1) {
      const at = START + minute * 60_000;
      pace.observe(rate(5000 - minute * 130), at, ISSUE);
      pace.observe(rate(4900, OTHER), at + 1000, ISSUE);
    }
    expect(pace.budget(START + 241_000)).toMatchObject({ low: true, level: 'slow' });
  });

  it('[GHW-03] the steps follow the percents, and the graphql budget counts too (valid)', () => {
    const steps = { claimPercent: 10, firstPercent: 4 };
    const levelAt = (remaining: number, resource: string): string | undefined => {
      const pace = ghPace(15, steps);
      pace.observe(rate(5000), START, ISSUE);
      pace.observe(rate(remaining, RESET, resource), START, ISSUE);
      return pace.budget(START)?.level;
    };
    expect([750, 749, 499, 199].map((left) => levelAt(left, 'core'))).toStrictEqual([
      'ok',
      'slow',
      'no-claims',
      'first-only',
    ]);
    expect(levelAt(499, 'graphql')).toBe('no-claims');
  });

  it('[GHW-04] a low graphql budget refuses a may graphql read and no must read (invalid)', () => {
    const pace = ghPace(15);
    pace.observe(rate(700, RESET, 'graphql'), START, GRAPH);
    expect(pace.refuses('may', GRAPH, START)).toBe(true);
    expect(pace.refuses('must', GRAPH, START)).toBe(false);
    expect(pace.refuses('may', ISSUE, START)).toBe(false);
  });

  it('[GHW-05] at 8,000 calls an hour the kept part still carries 1,050 writes an hour to the reset (exceptional)', () => {
    const pace = ghPace(15, { claimPercent: 10, firstPercent: 4 });
    let left = 5000;
    let refusedWrites = 0;
    for (let second = 0; second < 3600; second += 1) {
      const now = START + second * 1000;
      const level = pace.budget(now)?.level ?? 'ok';
      const writes = 1050 / 3600;
      const reads = { ok: 4950, slow: 3950, 'no-claims': 0, 'first-only': 0 }[level] / 3600;
      if (pace.keptFor('first', ISSUE, now) !== undefined || left < 1) refusedWrites += 1;
      left -= writes + reads;
      pace.observe(rate(Math.floor(left)), now, ISSUE);
    }
    expect(refusedWrites).toBe(0);
    expect(left).toBeGreaterThan(0);
  });
});
