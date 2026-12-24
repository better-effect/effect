import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import type { Clock, Op } from '@better-effect/kernel';
import type { TrackerError } from '@better-effect/zf-model';
import type { Exec, ExecInput, ExecOutput } from '@better-effect/zf-ports';
import { ghCounter } from '../src/gh-count.ts';
import { GH_PURPOSES } from '../src/gh-kind.ts';
import { DROP_FIRST, DROP_NEVER, dropsAt, ghPace, restCall } from '../src/gh-pace.ts';
import type { PaceCall } from '../src/gh-pace.ts';
import { trackerPort } from '../src/tracker-port.ts';
import { runnerOf } from '../src/tracker-run.ts';

const START = 1_800_000_000_000;
const HOUR = 3_600_000;
const RESET = START + HOUR;
const ISSUE = ['api', 'repos/o/r/issues/1'];
const MAY: PaceCall = { priority: 'may', purpose: 'snapshot', write: false };
const MUST: PaceCall = { priority: 'must', purpose: 'snapshot', write: false };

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

function rigOf(folder: string): Rig {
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
    budget: { cacheEntries: 10, reservePercent: 15 },
    now: () => clock.now,
  });
  return { port, spawned, answers, clock };
}

async function outcome<A>(rig: Rig, made: Op<A, TrackerError>): Promise<string> {
  const time: Clock = { now: () => rig.clock.now, sleep: async () => Promise.resolve() };
  const result = await made({}, { clock: time });
  if (result.kind === 'ok') return 'ok';
  if (result.kind !== 'failure') return result.kind;
  return `${result.error.class}:${result.error.refused ?? 'none'}`;
}

describe('REST budget pacing: unit tests generated from this BDD description: Given the rate limit headers of the REST answers, When the remaining budget falls under the reserve or the spend per minute would empty it before the reset, Then the budget is low, a may call to REST is refused at once as budget-low with no gh spawn, a must call and a may call to graphql with a fine graphql budget still go, the budget is ok again once the reset time passes, and the rate limit pause still holds every call', () => {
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
    });
    expect(pace.refuses(MAY, ISSUE, START)).toBe(true);
    expect(pace.refuses(MUST, ISSUE, START)).toBe(false);
    expect(pace.refuses(MAY, ['api', 'graphql', '-f', 'query=q'], START)).toBe(false);
    expect(pace.refuses(MAY, ['issue', 'list'], START)).toBe(false);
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
    expect(pace.refuses(MAY, ISSUE, START)).toBe(true);
    expect(pace.budget(RESET)).toStrictEqual({
      limit: 5000,
      remaining: 5000,
      resetAt: RESET,
      low: false,
    });
    expect(pace.refuses(MAY, ISSUE, RESET)).toBe(false);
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
    expect(await outcome(rig, rig.port.issue(1))).toBe('rate-limited:none');
    expect(rig.port.may === undefined ? 'none' : await outcome(rig, rig.port.may.issue(1))).toBe(
      'rate-limited:none',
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
      graphqlRemaining: 3742,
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
    expect(pace.refuses(MAY, ISSUE, START)).toBe(false);
    pace.observe(rate(4000), START, ISSUE);
    expect(pace.budget(START)?.low).toBe(false);
    expect(pace.refuses(MAY, ISSUE, START)).toBe(false);
    expect(pace.budget(RESET)?.graphqlRemaining).toBe(5000);
  });

  it('[GHRB-04] the runner reads the graphql headers of a graphql call that is not paged, gives back only the body, and a paged graphql call keeps its plain arguments (valid, exceptional)', async () => {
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
    const issue = await run(ISSUE, { write: false })({}, { clock: time });
    expect(issue.kind).toBe('ok');
    const graph = await run(GRAPH, { write: false })({}, { clock: time });
    expect(graph.kind === 'ok' ? graph.value : graph.kind).toBe('{"data":{}}');
    expect(spawned[1]?.args.slice(0, 3)).toStrictEqual(['api', '-i', 'graphql']);
    expect(pace.budget(START)).toStrictEqual({
      limit: 5000,
      remaining: 448,
      resetAt: RESET,
      low: true,
      graphqlRemaining: 3742,
    });
    const paged = [...GRAPH, '--paginate'];
    const pages = await run(paged, { write: false })({}, { clock: time });
    expect(pages.kind === 'ok' ? pages.value : pages.kind).toBe('{"data":{"page":1}}');
    expect(spawned[2]?.args).toStrictEqual(paged);
  });
});

function graphRate(remaining: number) {
  return rate(remaining, RESET, 'graphql');
}

function mayOf(purpose: PaceCall['purpose']): PaceCall {
  return { priority: 'may', purpose, write: false };
}

describe('purpose, drop order and the graphql reserve: unit tests generated from this BDD description: Given a call with a priority, a purpose and a write flag, and the budgets of the core and the graphql buckets, When a budget is low, Then a write, a must call and a beat, claim walk or finish call always go, a look-ahead and a sweep log read are dropped first when the spend would use the reserve, every other may read is dropped next when the remaining calls are under the reserve or the spend would empty the budget, each call is judged by the budget of its own bucket, and the counter of the runner files each spawned and each refused call under its purpose', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'ad-gh-purpose-'));
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it('[GHB-08] [regression] a write through the may view goes while the REST budget is low: the lease PATCH of the start beat is spawned and not refused as budget-low (valid)', async () => {
    const rig = rigOf(folder);
    const { may } = rig.port;
    rig.answers.push({ code: 0, stdout: `${head(300)}${ISSUE_JSON}`, stderr: '' });
    expect(await outcome(rig, rig.port.issue(1))).toBe('ok');
    expect(rig.port.budget?.()?.low).toBe(true);
    rig.answers.push({ code: 0, stdout: '{}', stderr: '' });
    expect(may === undefined ? 'none' : await outcome(rig, may.editComment(5, 'beat'))).toBe('ok');
    expect(rig.spawned).toHaveLength(2);
    expect(rig.spawned[1]?.args).toContain('repos/o/r/issues/comments/5');
    rig.answers.push({ code: 0, stdout: '{}', stderr: '' });
    expect(may === undefined ? 'none' : await outcome(rig, may.addLabel(1, 'stage:plan'))).toBe(
      'ok',
    );
    expect(rig.spawned).toHaveLength(3);
    expect(may === undefined ? 'none' : await outcome(rig, may.issue(1))).toBe(
      'rate-limited:budget-low',
    );
    expect(rig.spawned).toHaveLength(3);
  });

  it('[GHB-09] the drop order: look-ahead and sweep-log go first at a soft low budget, stage-rebuild and the other may reads next at a hard low budget, and a beat, a claim walk, a finish, a write and a must call never (valid, invalid)', () => {
    const first = GH_PURPOSES.filter((purpose) => dropsAt(mayOf(purpose), 'soft'));
    expect(first).toStrictEqual(['look-ahead', 'sweep-log']);
    expect([...DROP_FIRST]).toStrictEqual(first);
    const next = GH_PURPOSES.filter(
      (purpose) => dropsAt(mayOf(purpose), 'hard') && !first.includes(purpose),
    );
    expect(next).toStrictEqual(['snapshot', 'stage-rebuild', 'probe', 'other']);
    const never = GH_PURPOSES.filter((purpose) => !dropsAt(mayOf(purpose), 'hard'));
    expect(never).toStrictEqual(['beat', 'claim-walk', 'finish']);
    expect([...DROP_NEVER]).toStrictEqual(never);
    for (const purpose of GH_PURPOSES) {
      expect(dropsAt(mayOf(purpose), 'ok')).toBe(false);
      expect(dropsAt({ priority: 'may', purpose, write: true }, 'hard')).toBe(false);
      expect(dropsAt({ priority: 'must', purpose, write: false }, 'hard')).toBe(false);
    }
  });

  it('[GHB-10] a spend that would use the reserve but not the whole budget is soft: it refuses a sweep log read and passes a stage rebuild read, and under the reserve both are refused (valid)', () => {
    const pace = ghPace(15);
    pace.observe(rate(5000), START, ISSUE);
    pace.observe(rate(2600), START + HOUR / 2, ISSUE);
    const now = START + HOUR / 2;
    expect(pace.level(ISSUE, now)).toBe('soft');
    expect(pace.budget(now)?.low).toBe(true);
    expect(pace.refuses(mayOf('sweep-log'), ISSUE, now)).toBe(true);
    expect(pace.refuses(mayOf('look-ahead'), ISSUE, now)).toBe(true);
    expect(pace.refuses(mayOf('stage-rebuild'), ISSUE, now)).toBe(false);
    expect(pace.refuses(MAY, ISSUE, now)).toBe(false);
    pace.observe(rate(700), now + 1000, ISSUE);
    expect(pace.level(ISSUE, now + 1000)).toBe('hard');
    expect(pace.refuses(mayOf('stage-rebuild'), ISSUE, now + 1000)).toBe(true);
    expect(pace.refuses(mayOf('beat'), ISSUE, now + 1000)).toBe(false);
    expect(pace.refuses({ ...MAY, write: true }, ISSUE, now + 1000)).toBe(false);
  });

  it('[GHB-11] the graphql budget has the same reserve: under 15 % of its limit a may graphql read and a may gh subcommand are refused, a REST read, a must call and a mutation still go, and the budget names graphqlLow (valid, invalid)', () => {
    const pace = ghPace(15);
    pace.observe(rate(4000), START, ISSUE);
    pace.observe(graphRate(700), START, GRAPH);
    expect(pace.budget(START)).toStrictEqual({
      limit: 5000,
      remaining: 4000,
      resetAt: RESET,
      low: false,
      graphqlRemaining: 700,
      graphqlLow: true,
    });
    expect(pace.refuses(MAY, GRAPH, START)).toBe(true);
    expect(pace.refuses(mayOf('sweep-log'), ['issue', 'list'], START)).toBe(true);
    expect(pace.refuses(MAY, ISSUE, START)).toBe(false);
    expect(pace.refuses(MUST, GRAPH, START)).toBe(false);
    expect(pace.refuses(mayOf('beat'), GRAPH, START)).toBe(false);
    expect(pace.refuses({ ...MAY, write: true }, GRAPH, START)).toBe(false);
    expect(pace.budget(RESET)?.graphqlLow).toBeUndefined();
    expect(pace.refuses(MAY, GRAPH, RESET)).toBe(false);
  });

  it('[GHB-12] a graphql spend that would empty its budget before the reset is hard with points left, and a new window starts the spend again (valid, exceptional)', () => {
    const pace = ghPace(15);
    pace.observe(graphRate(5000), START, GRAPH);
    pace.observe(graphRate(4700), START + 120_000, GRAPH);
    expect(pace.level(GRAPH, START + 120_000)).toBe('hard');
    expect(pace.level(ISSUE, START + 120_000)).toBe('ok');
    expect(pace.budget(START + 120_000)).toBeUndefined();
    pace.observe(rate(4990, RESET + HOUR, 'graphql'), RESET + 1000, GRAPH);
    expect(pace.level(GRAPH, RESET + 1000)).toBe('ok');
  });

  it('[GHB-13] the runner files each spawned call and each refused call under its purpose, an explicit purpose wins over the shape, and the probe of the reset is filed as probe (valid, exceptional)', async () => {
    const answers: ExecOutput[] = [
      { code: 0, stdout: `${head(300)}${ISSUE_JSON}`, stderr: '' },
      { code: 0, stdout: '{}', stderr: '' },
      { code: 0, stdout: '{}', stderr: '' },
      { code: 1, stdout: '', stderr: 'gh: API rate limit exceeded for user ID 1. (HTTP 403)' },
      { code: 0, stdout: String(RESET / 1000), stderr: '' },
    ];
    const counter = ghCounter();
    const exec = counter.wrap(() => async () => {
      const next = answers.shift() ?? { code: 0, stdout: '', stderr: '' };
      return Promise.resolve(ok(next));
    });
    const run = runnerOf({
      command: ['gh'],
      bodyFolder: folder,
      exec,
      timeout: 1000,
      conditional: { entries: 10 },
      pace: ghPace(15),
    });
    const time: Clock = { now: () => START, sleep: async () => Promise.resolve() };
    await run(ISSUE, { write: false })({}, { clock: time });
    await run(ISSUE, { write: false, priority: 'may' })({}, { clock: time });
    await run(ISSUE, { write: false, priority: 'may', purpose: 'sweep-log' })({}, { clock: time });
    await run(['api', '-X', 'PATCH', 'repos/o/r/issues/comments/5', '-F', 'body=x'], {
      write: true,
      priority: 'may',
    })({}, { clock: time });
    await run(['api', 'repos/o/r/git/refs', '-f', 'ref=r', '-f', 'sha=s'], { write: true })(
      {},
      { clock: time },
    );
    await run(['issue', 'list'], { write: false, purpose: 'stage-rebuild' })({}, { clock: time });
    expect(counter.calls()).toBe(5);
    expect(counter.tally()).toStrictEqual({
      kinds: {
        'issues.get': 1,
        'issues.comments.patch': 1,
        'git.refs.post': 1,
        'issue.list': 1,
        rate_limit: 1,
      },
      notModified: 0,
      purposes: { snapshot: 1, beat: 1, 'claim-walk': 1, 'stage-rebuild': 1, probe: 1 },
      refused: { snapshot: 1, 'sweep-log': 1 },
    });
  });

  it('[GHB-14] the port gives its own calls a purpose: the sweep log list is sweep-log, a ref write is claim-walk, a pull read is snapshot and a comment edit is beat (valid)', async () => {
    const counter = ghCounter();
    const exec = counter.wrap(
      () => async () => Promise.resolve(ok({ code: 0, stdout: '', stderr: '' })),
    );
    const port = trackerPort({
      repository: 'o/r',
      command: ['gh'],
      remoteRefs: () => async () => Promise.resolve(ok([])),
      bodyFolder: folder,
      exec,
      trustedLogins: [],
      budget: { cacheEntries: 0, reservePercent: 15 },
      now: () => START,
    });
    const time: Clock = { now: () => START, sleep: async () => Promise.resolve() };
    await port.sweepLog()({}, { clock: time });
    await port.createRef('claim/x', 'abc')({}, { clock: time });
    await port.pullLabels(7)({}, { clock: time });
    await port.editComment(5, 'beat')({}, { clock: time });
    expect(counter.tally().purposes).toStrictEqual({
      'sweep-log': 1,
      'claim-walk': 1,
      snapshot: 1,
      beat: 1,
    });
  });
});
