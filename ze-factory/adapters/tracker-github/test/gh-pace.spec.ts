import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import type { Clock, Op } from '@better-effect/kernel';
import type { TrackerError } from '@better-effect/zf-model';
import type { Exec, ExecInput, ExecOutput } from '@better-effect/zf-ports';
import { ghPace, restCall } from '../src/gh-pace.ts';
import { trackerPort } from '../src/tracker-port.ts';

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
    pace.observe(rate(700), START);
    expect(pace.budget(START)).toStrictEqual({
      limit: 5000,
      remaining: 700,
      resetAt: RESET,
      low: true,
    });
    expect(pace.refuses('may', ISSUE, START)).toBe(true);
    expect(pace.refuses('must', ISSUE, START)).toBe(false);
    expect(pace.refuses('may', ['api', 'graphql', '-f', 'query=q'], START)).toBe(false);
    expect(pace.refuses('may', ['issue', 'list'], START)).toBe(false);
  });

  it('[GHB-02] a spend that would empty the budget before the reset is low, and a slow spend is not (valid)', () => {
    const fast = ghPace(15);
    fast.observe(rate(5000), START);
    fast.observe(rate(4800), START + 120_000);
    expect(fast.budget(START + 120_000)?.low).toBe(true);
    const slow = ghPace(15);
    slow.observe(rate(5000), START);
    slow.observe(rate(4990), START + 120_000);
    expect(slow.budget(START + 120_000)?.low).toBe(false);
  });

  it('[GHB-03] once the reset time passes the budget is ok again and a may call goes (valid)', () => {
    const pace = ghPace(15);
    pace.observe(rate(10), START);
    expect(pace.refuses('may', ISSUE, START)).toBe(true);
    expect(pace.budget(RESET)).toStrictEqual({
      limit: 5000,
      remaining: 5000,
      resetAt: RESET,
      low: false,
    });
    expect(pace.refuses('may', ISSUE, RESET)).toBe(false);
  });

  it('[GHB-04] no sample, a graphql sample or a span under one minute gives no low budget (invalid)', () => {
    const pace = ghPace(15);
    expect(pace.budget(START)).toBeUndefined();
    pace.observe(rate(10, RESET, 'graphql'), START);
    expect(pace.budget(START)).toBeUndefined();
    pace.observe(rate(5000), START);
    pace.observe(rate(4000), START + 30_000);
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
