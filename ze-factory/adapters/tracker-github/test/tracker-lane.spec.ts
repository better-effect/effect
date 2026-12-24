import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { err, fakeClock, ok, run } from '@better-effect/kernel';
import type { FakeClock } from '@better-effect/kernel';
import { ExecError, isUnsent } from '@better-effect/zf-model';
import type { Exec, ExecOutput } from '@better-effect/zf-ports';
import { githubClaimRefs } from '../src/github-claim-refs.ts';
import { githubIssues } from '../src/github-issues.ts';
import { githubMergeQueue } from '../src/github-merge-queue.ts';
import type { GhRun, GhRunOptions } from '../src/gh-tools.ts';
import {
  MAY_WRITE_WAIT_MAX_MS,
  WRITE_TRIES,
  WRITE_WAIT_MAX_MS,
  runnerOf,
} from '../src/tracker-run.ts';
import { HOUR_MS, writeLane } from '../src/write-lane.ts';

const POST = ['api', '-X', 'POST', 'repos/o/r/issues/7/comments', '-f', 'body=x'];
const READ = ['api', 'repos/o/r/issues/7'];
const QUICK = 'gh: was submitted too quickly (HTTP 403)';
const PRIMARY = 'gh: API rate limit exceeded for user ID 1. (HTTP 403)';

function refusedAs(status: number, text: string, head: string): ExecOutput {
  const stderr = `gh: ${text} (HTTP ${String(status)})`;
  return { code: 1, stdout: `HTTP/2.0 ${String(status)} Refused\r\n${head}\r\n{}`, stderr };
}

function rateHead(remaining: number): string {
  return `X-Ratelimit-Limit: 5000\r\nX-Ratelimit-Remaining: ${String(remaining)}\r\nX-Ratelimit-Reset: 600\r\n`;
}

function blocked(retryAfter?: number, budget?: Budget): ExecOutput {
  const rate =
    budget === undefined
      ? ''
      : `X-Ratelimit-Limit: 5000\r\nX-Ratelimit-Remaining: ${String(budget.remaining)}\r\nX-Ratelimit-Reset: ${String(budget.reset)}\r\n`;
  const after = retryAfter === undefined ? '' : `Retry-After: ${String(retryAfter)}\r\n`;
  const named = `${rate}${after}`;
  return { code: 1, stdout: `HTTP/2.0 403 Forbidden\r\n${named}\r\n{}`, stderr: QUICK };
}

interface Budget {
  readonly remaining: number;
  readonly reset: number;
}

interface Spawn {
  readonly at: number;
  readonly write: boolean;
}

interface Rig {
  readonly clock: FakeClock;
  readonly run: GhRun;
  readonly answers: ExecOutput[];
  readonly fails: ExecError[];
  readonly spawns: Spawn[];
  readonly args: (readonly string[])[];
  readonly call: (args: readonly string[], options: GhRunOptions) => Promise<string>;
}

function rigOf(folder: string, createsPerHour = 0): Rig {
  const clock = fakeClock();
  const answers: ExecOutput[] = [];
  const fails: ExecError[] = [];
  const spawns: Spawn[] = [];
  const seen: (readonly string[])[] = [];
  const exec: Exec = (input) => async () => {
    seen.push(input.args);
    spawns.push({ at: clock.now(), write: input.args.includes('POST') });
    const failed = fails.shift();
    if (failed !== undefined) return Promise.resolve(err(failed));
    return Promise.resolve(ok(answers.shift() ?? { code: 0, stdout: 'fine', stderr: '' }));
  };
  const gh = runnerOf({
    command: ['gh'],
    bodyFolder: folder,
    exec,
    timeout: 1000,
    conditional: { entries: 10 },
    lane: writeLane({ gapMs: 1000, createsPerHour }),
  });
  const call: Rig['call'] = async (args, options) => {
    const got = await gh(args, options)({}, { clock });
    if (got.kind === 'ok') return `ok:${got.value}`;
    if (got.kind !== 'failure') return got.kind;
    return `${got.error.class}:${String(got.error.retryAfterMs)}`;
  };
  return { clock, run: gh, answers, fails, spawns, args: seen, call };
}

describe('gh runner with a write lane: unit tests generated from this BDD description: Given a gh runner that holds a write lane, When writes and reads run, Then writes go a gap apart and reads do not wait, a secondary limit on a write holds the writes only and the write is sent again after the named time, a write that is refused each time or may not wait fails as rate-limited with its wait, a refusal with status 429 and a plain text counts as such a limit on the writes, a primary limit, also one that only the headers of a secondary limit show, pauses the reads too and uses no create of the hour, a wait is cut to one hour and the limit is then read again, and all sends of one write share one longest wait', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'ad-write-lane-'));
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it('[TLN-01] two writes at once go one gap apart and a read passes them (valid)', async () => {
    const rig = rigOf(folder);
    const writes = Promise.all([rig.call(POST, { write: true }), rig.call(POST, { write: true })]);
    expect(await rig.call(READ, { write: false })).toBe('ok:fine');
    await rig.clock.advance(1000);
    expect(await writes).toStrictEqual(['ok:fine', 'ok:fine']);
    expect(rig.spawns.filter((each) => each.write).map((each) => each.at)).toStrictEqual([0, 1000]);
    expect(rig.spawns.find((each) => !each.write)?.at).toBe(0);
  });

  it('[TLN-02] a secondary limit with Retry-After on a REST write holds the writes for that time, reads go on, and the write is sent again (exceptional)', async () => {
    const rig = rigOf(folder);
    rig.answers.push(blocked(90));
    const write = rig.call(POST, { write: true });
    await rig.clock.advance(0);
    expect(await rig.call(READ, { write: false })).toBe('ok:fine');
    await rig.clock.advance(90_000);
    expect(await write).toBe('ok:fine');
    expect(rig.args[0]?.slice(0, 2)).toStrictEqual(['api', '-i']);
    expect(rig.spawns.filter((each) => each.write).map((each) => each.at)).toStrictEqual([
      0, 90_000,
    ]);
  });

  it('[TLN-03] a write that is refused each time stops after its tries with the wait of the last hold (invalid)', async () => {
    const rig = rigOf(folder);
    for (let each = 0; each < WRITE_TRIES; each += 1) rig.answers.push(blocked(20));
    const write = rig.call(POST, { write: true });
    await rig.clock.advance(0);
    await rig.clock.advance(60_000);
    expect(await write).toBe('rate-limited:20000');
    expect(rig.spawns).toHaveLength(WRITE_TRIES);
  });

  it('[TLN-04] a low-value write does not wait for a long hold and fails with no spawn (invalid)', async () => {
    const rig = rigOf(folder);
    rig.answers.push(blocked(100));
    const first = rig.call(POST, { write: true, priority: 'may' });
    expect(await first).toBe('rate-limited:100000');
    expect(await rig.call(POST, { write: true, priority: 'may' })).toBe('rate-limited:100000');
    expect(rig.spawns).toHaveLength(1);
    expect(MAY_WRITE_WAIT_MAX_MS).toBeLessThan(100_000);
  });

  it('[TLN-05] a primary limit on a write is not sent again and stops the reads as well (exceptional)', async () => {
    const rig = rigOf(folder);
    rig.answers.push({ code: 1, stdout: '', stderr: `${PRIMARY}\nRetry-After: 30` });
    expect(await rig.call(POST, { write: true })).toBe('rate-limited:30000');
    expect(await rig.call(READ, { write: false })).toBe('rate-limited:30000');
    expect(rig.spawns).toHaveLength(1);
  });

  it('[TLN-06] a comment that a primary pause refuses, or that has no gh to send it, takes no create of the hour (invalid)', async () => {
    const rig = rigOf(folder, 1);
    rig.answers.push({ code: 1, stdout: '', stderr: `${PRIMARY}\nRetry-After: 30` });
    expect(await rig.call(READ, { write: false })).toBe('rate-limited:30000');
    expect(await rig.call(POST, { write: true })).toBe('rate-limited:30000');
    expect(rig.spawns).toHaveLength(1);
    await rig.clock.advance(30_000);
    rig.fails.push(new ExecError({ message: 'no gh', command: ['gh'], reason: 'not-installed' }));
    expect(await rig.call(POST, { write: true })).not.toContain('ok');
    await rig.clock.advance(1000);
    expect(await rig.call(POST, { write: true })).toBe('ok:fine');
    await rig.clock.advance(1000);
    expect(await rig.call(POST, { write: true })).toContain('rate-limited');
  });

  it('[TLN-09] an enqueue is no create of content, so it runs whole when the hour has no place for a create (valid)', async () => {
    const rig = rigOf(folder, 1);
    const queue = githubMergeQueue({
      run: rig.run,
      repository: 'o/r',
      trust: { trustedLogins: [] },
    });
    expect(await rig.call(POST, { write: true })).toBe('ok:fine');
    rig.answers.push(
      { code: 0, stdout: '', stderr: '' },
      { code: 0, stdout: '{"id":"PR_7","headRefOid":"b"}', stderr: '' },
    );
    const made = run(queue.enqueuePull(7, 'a'.repeat(40)), {}, { clock: rig.clock });
    for (let each = 0; each < 3; each += 1) await rig.clock.advance(1000);
    expect((await made).kind).toBe('ok');
    expect(rig.args.slice(1).map((args) => args.slice(0, 2).join(' '))).toStrictEqual([
      'pr merge',
      'pr view',
      'api -i',
    ]);
  });

  it('[TLN-10] a secondary limit whose headers show an empty primary budget pauses every call for its Retry-After and sends the write no second time, and the next call asks GitHub again (exceptional)', async () => {
    const rig = rigOf(folder);
    rig.answers.push(blocked(20, { remaining: 0, reset: 600 }));
    expect(await rig.call(POST, { write: true })).toBe('rate-limited:20000');
    expect(await rig.call(READ, { write: false })).toBe('rate-limited:20000');
    await rig.clock.advance(19_000);
    expect(await rig.call(POST, { write: true })).toBe('rate-limited:1000');
    expect(rig.spawns).toHaveLength(1);
    await rig.clock.advance(1000);
    rig.answers.push(refusedAs(403, 'API rate limit exceeded', rateHead(0)));
    expect(await rig.call(READ, { write: false })).toBe('rate-limited:580000');
    expect(rig.spawns).toHaveLength(2);
  });

  it('[TLN-11] a wait of over one hour is cut to one hour for the pause and for the hold of the writes, and the next call reads the limit again, so a limit that goes on waits again (exceptional)', async () => {
    const rig = rigOf(folder);
    const long = refusedAs(403, 'API rate limit exceeded', `${rateHead(0)}Retry-After: 7200\r\n`);
    rig.answers.push(long, long);
    expect(await rig.call(READ, { write: false })).toBe(`rate-limited:${String(HOUR_MS)}`);
    await rig.clock.advance(HOUR_MS);
    expect(await rig.call(READ, { write: false })).toBe(`rate-limited:${String(HOUR_MS)}`);
    expect(rig.spawns).toHaveLength(2);
    expect(await rig.call(READ, { write: false })).toBe(`rate-limited:${String(HOUR_MS)}`);
    expect(rig.spawns).toHaveLength(2);
    const held = rigOf(folder);
    held.answers.push(blocked(7200), blocked(7200));
    expect(await held.call(POST, { write: true })).toBe(`rate-limited:${String(HOUR_MS)}`);
    await held.clock.advance(HOUR_MS);
    expect(await held.call(POST, { write: true })).toBe(`rate-limited:${String(HOUR_MS)}`);
    expect(held.spawns).toHaveLength(2);
  });

  it('[TLN-12] a secondary limit with primary calls left holds the writes only (valid)', async () => {
    const rig = rigOf(folder);
    rig.answers.push(blocked(20, { remaining: 4000, reset: 600 }));
    const write = rig.call(POST, { write: true });
    await rig.clock.advance(0);
    expect(await rig.call(READ, { write: false })).toBe('ok:fine');
    await rig.clock.advance(20_000);
    expect(await write).toBe('ok:fine');
  });

  it('[TLN-13] a 429 with a plain text and primary calls left holds the writes only, for its Retry-After, and the write is sent again (exceptional)', async () => {
    const rig = rigOf(folder);
    rig.answers.push(refusedAs(429, 'Too Many Requests', `${rateHead(4000)}Retry-After: 20\r\n`));
    const write = rig.call(POST, { write: true });
    await rig.clock.advance(0);
    expect(await rig.call(READ, { write: false })).toBe('ok:fine');
    await rig.clock.advance(20_000);
    expect(await write).toBe('ok:fine');
    expect(rig.spawns.filter((each) => each.write).map((each) => each.at)).toStrictEqual([
      0, 20_000,
    ]);
  });

  it('[TLN-14] a 429 of a gh command that shows no headers holds the writes only (exceptional)', async () => {
    const rig = rigOf(folder);
    rig.answers.push({ code: 1, stdout: '', stderr: 'HTTP 429: Too Many Requests' });
    const write = rig.call(['issue', 'close', '7'], { write: true });
    await rig.clock.advance(0);
    expect(await rig.call(READ, { write: false })).toBe('ok:fine');
    await rig.clock.advance(60_000);
    expect(await write).toBe('ok:fine');
  });

  it('[TLN-15] a 429 with a plain text and an empty primary budget pauses the reads too (exceptional)', async () => {
    const rig = rigOf(folder);
    rig.answers.push(refusedAs(429, 'Too Many Requests', `${rateHead(0)}Retry-After: 20\r\n`));
    expect(await rig.call(POST, { write: true })).toBe('rate-limited:20000');
    expect(await rig.call(READ, { write: false })).toBe('rate-limited:20000');
    expect(rig.spawns).toHaveLength(1);
  });

  it('[TLN-17] a 403 with a Retry-After header and a plain text is a limit and no refusal: it holds the writes only and the write is sent again, and a 403 with no such header stays a refusal (exceptional, invalid)', async () => {
    const rig = rigOf(folder);
    rig.answers.push(refusedAs(403, 'Forbidden', `${rateHead(4000)}Retry-After: 20\r\n`));
    const write = rig.call(POST, { write: true });
    await rig.clock.advance(0);
    expect(await rig.call(READ, { write: false })).toBe('ok:fine');
    await rig.clock.advance(20_000);
    expect(await write).toBe('ok:fine');
    rig.answers.push(refusedAs(403, 'Forbidden', rateHead(4000)));
    const refused = rig.call(POST, { write: true });
    await rig.clock.advance(60_000);
    expect(await refused).toMatch(/^permission-denied/);
  });

  it('[TLN-18] a primary limit on a REST write pauses the REST calls until the reset and lets the graphql writes go (exceptional)', async () => {
    const rig = rigOf(folder);
    rig.answers.push(refusedAs(403, 'API rate limit exceeded', rateHead(0)));
    expect(await rig.call(POST, { write: true })).toBe('rate-limited:600000');
    expect(await rig.call(READ, { write: false })).toBe('rate-limited:600000');
    expect(rig.spawns).toHaveLength(1);
    const graph = rig.call(['api', 'graphql', '-f', 'query=mutation{x}'], { write: true });
    await rig.clock.advance(1000);
    expect(await graph).toBe('ok:fine');
  });

  it('[TLN-19] a 403 with only a Retry-After header, with no headers of the primary budget or with a part of them, holds the writes only and the write is sent again (exceptional)', async () => {
    for (const part of ['', 'X-Ratelimit-Remaining: 9\r\n', 'X-Ratelimit-Limit: 5000\r\n']) {
      const rig = rigOf(folder);
      rig.answers.push(refusedAs(403, 'Forbidden', `${part}Retry-After: 20\r\n`));
      const write = rig.call(POST, { write: true });
      await rig.clock.advance(0);
      expect(await rig.call(READ, { write: false })).toBe('ok:fine');
      await rig.clock.advance(20_000);
      expect(await write).toBe('ok:fine');
    }
  });

  it('[TLN-20] a 403 whose partial headers show an empty budget, or whose text names the primary limit, stops the reads too (exceptional, invalid)', async () => {
    const empty = 'X-Ratelimit-Remaining: 0\r\nRetry-After: 20\r\n';
    for (const [text, head] of [
      ['Forbidden', empty],
      ['was submitted too quickly', empty],
      ['API rate limit exceeded', 'Retry-After: 20\r\n'],
    ] as const) {
      const rig = rigOf(folder);
      rig.answers.push(refusedAs(403, text, head));
      expect(await rig.call(POST, { write: true })).toBe('rate-limited:20000');
      expect(await rig.call(READ, { write: false })).toBe('rate-limited:20000');
      expect(rig.spawns).toHaveLength(1);
    }
  });

  it('[TLN-16] a limit on the close after its comment sends only the close again (exceptional)', async () => {
    const rig = rigOf(folder);
    const context = { run: rig.run, repository: 'o/r', trust: { trustedLogins: [] } };
    const issues = githubIssues(context);
    rig.answers.push({ code: 0, stdout: '{"id":1,"url":"u"}', stderr: '' }, blocked(20));
    const posted = await run(issues.postComment(7, 'Verified'), {}, { clock: rig.clock });
    expect(posted.kind).toBe('ok');
    const closing = run(issues.closeIssue(7, 'completed'), {}, { clock: rig.clock });
    await rig.clock.advance(0);
    await rig.clock.advance(1000);
    await rig.clock.advance(20_000);
    expect((await closing).kind).toBe('ok');
    const close = ['issue', 'close', '7', '-R', 'o/r', '--reason', 'completed'];
    expect(rig.args.slice(1)).toStrictEqual([close, close]);
  });

  it('[TLN-07] the sends of one write share one longest wait, so a second long hold fails at once (exceptional)', async () => {
    const rig = rigOf(folder);
    rig.answers.push(blocked(150), blocked(150));
    const write = rig.call(POST, { write: true });
    await rig.clock.advance(0);
    await rig.clock.advance(150_000);
    expect(await write).toBe('rate-limited:150000');
    expect(rig.clock.now()).toBeLessThan(WRITE_WAIT_MAX_MS);
    expect(rig.spawns).toHaveLength(2);
  });

  it('[TLN-08] a low-value write that waits 3 seconds and then meets a 4 second hold stops, for its 5 seconds count once (invalid)', async () => {
    const rig = rigOf(folder);
    rig.answers.push(blocked(3), blocked(4));
    const write = rig.call(POST, { write: true, priority: 'may' });
    await rig.clock.advance(0);
    await rig.clock.advance(3000);
    expect(await write).toBe('rate-limited:4000');
    expect(rig.spawns).toHaveLength(2);
  });

  it('[TLN-21] the status line of the answer decides the class when the text of gh names no status: a 403 with a Retry-After and a plain 429 are limits that hold the writes and are sent again, and a 403 with no header stays a refusal (exceptional, invalid)', async () => {
    for (const [line, waitMs] of [
      ['403 Forbidden\r\nRetry-After: 20', 20_000],
      ['429 Too Many Requests', 60_000],
    ] as const) {
      const rig = rigOf(folder);
      rig.answers.push({ code: 1, stdout: `HTTP/2.0 ${line}\r\n\r\n{}`, stderr: 'gh: refused' });
      const write = rig.call(POST, { write: true });
      await rig.clock.advance(0);
      expect(await rig.call(READ, { write: false })).toBe('ok:fine');
      await rig.clock.advance(waitMs);
      expect(await write).toBe('ok:fine');
      expect(rig.spawns.map((spawn) => spawn.at)).toStrictEqual([0, 0, waitMs]);
    }
    const plain = rigOf(folder);
    plain.answers.push({ code: 1, stdout: 'HTTP/2.0 403 Forbidden\r\n\r\n{}', stderr: 'gh: no' });
    expect(await plain.call(POST, { write: true })).toMatch(/^permission-denied/);
  });

  it('[TLN-24] a 403 with a plain text and an empty primary budget stops reads and writes until the reset, with no Retry-After, for a write and for a read (exceptional)', async () => {
    for (const [args, write] of [
      [POST, true],
      [READ, false],
    ] as const) {
      const rig = rigOf(folder);
      rig.answers.push(refusedAs(403, 'Forbidden', rateHead(0)));
      expect(await rig.call(args, { write })).toBe('rate-limited:600000');
      expect(await rig.call(READ, { write: false })).toBe('rate-limited:600000');
      expect(await rig.call(POST, { write: true })).toBe('rate-limited:600000');
      expect(rig.spawns).toHaveLength(1);
    }
  });

  it('[TLN-25] a call that a pause stops says that it was not sent, and a limit from GitHub does not (valid, invalid)', async () => {
    const rig = rigOf(folder);
    rig.answers.push(refusedAs(403, 'Forbidden', rateHead(0)));
    const sent = await run(rig.run(READ, { write: false }), {}, { clock: rig.clock });
    const held = await run(rig.run(READ, { write: false }), {}, { clock: rig.clock });
    expect(sent.kind === 'failure' ? sent.error.refused : 'none').toBeUndefined();
    expect(held).toMatchObject({ kind: 'failure', error: { refused: 'paused' } });
  });

  it('[TLN-26] a write that GitHub refused once and the lane then refuses is part sent, and so is the last step of an enqueue (exceptional)', async () => {
    const rig = rigOf(folder);
    rig.answers.push(refusedAs(429, 'Too Many Requests', 'Retry-After: 3600\r\n'));
    const again = await run(rig.run(POST, { write: true }), {}, { clock: rig.clock });
    expect(again).toMatchObject({ kind: 'failure', error: { refused: 'lane', partSent: true } });
    const full = rigOf(folder);
    const queue = githubMergeQueue({
      run: full.run,
      repository: 'o/r',
      trust: { trustedLogins: [] },
    });
    const view = { code: 0, stdout: '{"id":"PR_7","headRefOid":"b"}', stderr: '' };
    full.answers.push(view, refusedAs(429, 'Too Many Requests', 'Retry-After: 3600\r\n'), view);
    const made = run(queue.enqueuePull(7, 'a'.repeat(40)), {}, { clock: full.clock });
    const other = full.call(POST, { write: true });
    for (let each = 0; each < 3; each += 1) await full.clock.advance(1000);
    expect(await other).toMatch(/^rate-limited/);
    expect(full.args.flat().filter((arg) => arg.includes('enqueuePullRequest'))).toStrictEqual([]);
    expect(await made).toMatchObject({
      kind: 'failure',
      error: { refused: 'lane', partSent: true },
    });
  });

  it('[TLN-27] a call that this machine cannot start is unsent and no rate limit, for a missing gh and for a body file that cannot be written, and a gh that fails to run is not (valid, invalid, exceptional)', async () => {
    const lost = (reason: ExecError['reason']): ExecError =>
      new ExecError({ message: 'spawn gh', command: ['gh'], reason });
    const errorOf = async (rig: Rig, options: GhRunOptions): Promise<unknown> => {
      const made = await run(rig.run(POST, options), {}, { clock: rig.clock });
      return made.kind === 'failure' ? made.error : undefined;
    };
    const local = { class: 'unrecognized', refused: 'local' };
    const rig = rigOf(folder);
    rig.fails.push(lost('not-installed'));
    const missing = await errorOf(rig, { write: true });
    expect(missing).toMatchObject(local);
    expect(isUnsent(missing)).toBe(true);
    const file = path.join(folder, 'plain');
    writeFileSync(file, '');
    const blockedRig = rigOf(file);
    const unwritten = await errorOf(blockedRig, { write: true, body: 'x' });
    expect(unwritten).toMatchObject(local);
    expect(isUnsent(unwritten)).toBe(true);
    expect(blockedRig.spawns).toHaveLength(0);
    const broken = rigOf(folder);
    broken.fails.push(lost('failed'));
    const unclear = await errorOf(broken, { write: true });
    expect(unclear).toMatchObject({ class: 'ambiguous-write' });
    expect(isUnsent(unclear)).toBe(false);
  });

  it('[TLN-28] a gh that is gone at the second send of one write is part sent (exceptional)', async () => {
    const rig = rigOf(folder);
    rig.answers.push(blocked(1));
    const made = run(rig.run(POST, { write: true }), {}, { clock: rig.clock });
    await rig.clock.advance(0);
    rig.fails.push(new ExecError({ message: 'no gh', command: ['gh'], reason: 'not-installed' }));
    await rig.clock.advance(1000);
    expect(await made).toMatchObject({
      kind: 'failure',
      error: { refused: 'local', partSent: true },
    });
  });

  it('[TLN-22] a 200 answer that carries an error is still classed by its text (invalid)', async () => {
    const rig = rigOf(folder);
    const body = '{"errors":[{"type":"FORBIDDEN"}]}';
    rig.answers.push({ code: 1, stdout: `HTTP/2.0 200 OK\r\n\r\n${body}`, stderr: 'gh: no' });
    expect(await rig.call(POST, { write: true })).toMatch(/^permission-denied/);
  });

  it('[TLN-23] the ref delete of a release and the ref create of a claim do not start while the hour has no place for their comment, and other ref writes go (invalid, valid)', async () => {
    const rig = rigOf(folder, 1);
    const refs = githubClaimRefs({
      run: rig.run,
      repository: 'o/r',
      trust: { trustedLogins: [] },
      remoteRefs: () => async () => Promise.resolve(ok([])),
    });
    expect(await rig.call(POST, { write: true })).toBe('ok:fine');
    await rig.clock.advance(1000);
    const held = await run(refs.deleteRef('claim/red-7', 1), {}, { clock: rig.clock });
    expect(held).toMatchObject({
      kind: 'failure',
      error: { class: 'rate-limited', retryAfterMs: HOUR_MS - 1000, refused: 'lane' },
    });
    const claim = await run(refs.createRef('claim/red-7', 'abc', 1), {}, { clock: rig.clock });
    expect(claim).toMatchObject({ kind: 'failure', error: { class: 'rate-limited' } });
    expect(rig.spawns).toHaveLength(1);
    const other = await run(refs.deleteRef('claim/red-8'), {}, { clock: rig.clock });
    expect(other.kind).toBe('ok');
    await rig.clock.advance(1000);
    const back = await run(refs.createRef('claim/red-8', 'abc'), {}, { clock: rig.clock });
    expect(back.kind).toBe('ok');
  });
});
