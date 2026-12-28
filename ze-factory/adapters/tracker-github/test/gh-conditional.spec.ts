import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { ok, run as runOp } from '@better-effect/kernel';
import type { Clock } from '@better-effect/kernel';
import type { Exec, ExecInput, ExecOutput } from '@better-effect/zf-ports';
import type { TrackerComment } from '@better-effect/zf-model';
import { steppedSince, updatedSince } from '../src/gh-tools.ts';
import type { GhRunOptions } from '../src/gh-tools.ts';
import { runnerOf } from '../src/tracker-run.ts';

const START = 1_800_000_000_000;
const ISSUE = ['api', 'repos/o/r/issues/12'];
const RESET_SECONDS = START / 1000 + 600;

function head(
  status: string,
  etag: string | undefined,
  remaining = 4000,
  more: readonly string[] = [],
): string {
  return [
    `HTTP/2.0 ${status}`,
    ...(etag === undefined ? [] : [`Etag: ${etag}\r`]),
    'X-Ratelimit-Limit: 5000\r',
    `X-Ratelimit-Remaining: ${String(remaining)}\r`,
    `X-Ratelimit-Reset: ${String(RESET_SECONDS)}\r`,
    ...more.map((line) => `${line}\r`),
    '\r',
    '',
  ].join('\n');
}

const GRAPH = ['api', 'graphql', '-f', 'query=q'];
const SECONDARY = 'gh: You have exceeded a secondary rate limit. (HTTP 403)';

function limited(retryAfter: string | undefined, remaining = 4000): ExecOutput {
  const more = retryAfter === undefined ? [] : [`Retry-After: ${retryAfter}`];
  const top = head('403 Forbidden', undefined, remaining, more);
  return { code: 1, stdout: `${top}{"message":"limit"}`, stderr: SECONDARY };
}

const fine = (etag: string, body: string): ExecOutput => ({
  code: 0,
  stdout: `${head('200 OK', etag)}${body}`,
  stderr: '',
});
const NOT_MODIFIED: ExecOutput = {
  code: 1,
  stdout: head('304 Not Modified', '"e1"'),
  stderr: 'unexpected end of JSON input',
};

interface Rig {
  readonly run: ReturnType<typeof runnerOf>;
  readonly spawned: ExecInput[];
  readonly answers: ExecOutput[];
}

function rigOf(folder: string, entries: number | undefined): Rig {
  const spawned: ExecInput[] = [];
  const answers: ExecOutput[] = [];
  const exec: Exec = (input) => {
    spawned.push(input);
    const next = answers.shift() ?? { code: 0, stdout: '', stderr: '' };
    return async () => Promise.resolve(ok(next));
  };
  const conditional = entries === undefined ? {} : { conditional: { entries } };
  const run = runnerOf({
    command: ['gh'],
    bodyFolder: folder,
    exec,
    timeout: 1000,
    ...conditional,
  });
  return { run, spawned, answers };
}

async function call(
  rig: Rig,
  args: readonly string[] = ISSUE,
  options: GhRunOptions = { write: false },
): Promise<string> {
  const time: Clock = { now: () => START, sleep: async () => Promise.resolve() };
  const result = await runOp(rig.run(args, options), {}, { clock: time });
  if (result.kind === 'ok') return `ok:${result.value}`;
  if (result.kind !== 'failure') return result.kind;
  return `${result.error.class}:${String(result.error.status)}:${String(result.error.retryAfterMs)}`;
}

function sentHeader(input: ExecInput | undefined): string | undefined {
  const args = input?.args ?? [];
  const at = args.indexOf('-H');
  return at === -1 ? undefined : args[at + 1];
}

function comment(id: number, updatedAt: string): TrackerComment {
  return { id, url: '', author: 'a', createdAt: updatedAt, updatedAt, body: '', trusted: true };
}

describe('conditional reads of the tracker: unit tests generated from this BDD description: Given a gh runner with an ETag memory, When it reads an item twice, Then the first read asks with --include and keeps the ETag and the body, the second read sends If-None-Match and a 304 answer gives the kept body as a success, a new ETag replaces the kept one, a write keeps it because the server answers 200 when the write changed the answer, and answers with no head, a failure or a rate limit keep their old meaning, and the Retry-After or the exhausted reset in the head of a failed REST or GraphQL answer sets the wait', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'ad-gh-conditional-'));
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it('[GHE-01] a 304 answer gives the kept body as a success, though gh ends with code 1 (valid)', async () => {
    const rig = rigOf(folder, 10);
    rig.answers.push(fine('W/"e1"', '{"n":12}\n'), NOT_MODIFIED);
    expect(await call(rig)).toBe('ok:{"n":12}\n');
    expect(rig.spawned[0]?.args).toStrictEqual(['api', '-i', 'repos/o/r/issues/12']);
    expect(await call(rig)).toBe('ok:{"n":12}\n');
    expect(rig.spawned[1]?.args).toStrictEqual([
      'api',
      '-i',
      '-H',
      'If-None-Match: W/"e1"',
      'repos/o/r/issues/12',
    ]);
  });

  it('[GHE-02] a changed ETag replaces the kept body and the next read sends the new ETag (valid)', async () => {
    const rig = rigOf(folder, 10);
    rig.answers.push(fine('"e1"', 'old'), fine('"e2"', 'new'), NOT_MODIFIED);
    expect(await call(rig)).toBe('ok:old');
    expect(await call(rig)).toBe('ok:new');
    expect(await call(rig)).toBe('ok:new');
    expect(sentHeader(rig.spawned[2])).toBe('If-None-Match: "e2"');
  });

  it('[GHE-03] a write keeps the kept entries, so the next read still asks with If-None-Match, a write by a gh command and a paged graphql call never ask with --include, and a REST write and a graphql call that is not paged ask with --include only to read their rate headers (valid)', async () => {
    const rig = rigOf(folder, 10);
    rig.answers.push(fine('"e1"', 'old'), { code: 0, stdout: '', stderr: '' }, fine('"e2"', 'new'));
    await call(rig);
    await call(rig, ['issue', 'edit', '12', '-R', 'o/r', '--add-label', 'x'], { write: true });
    expect(rig.spawned[1]?.args).not.toContain('-i');
    expect(await call(rig)).toBe('ok:new');
    expect(sentHeader(rig.spawned[2])).toBe('If-None-Match: "e1"');
    await call(rig, ['api', 'graphql', '-f', 'query=q']);
    expect(rig.spawned[3]?.args).toStrictEqual(['api', '-i', 'graphql', '-f', 'query=q']);
    await call(rig, ['api', 'graphql', '--paginate', '-f', 'query=q']);
    expect(rig.spawned[4]?.args).toStrictEqual(['api', 'graphql', '--paginate', '-f', 'query=q']);
    await call(rig, ['api', '-X', 'POST', 'repos/o/r/git/refs'], { write: true });
    expect(rig.spawned[5]?.args).toStrictEqual(['api', '-i', '-X', 'POST', 'repos/o/r/git/refs']);
  });

  it('[GHE-04] an answer with no head or no ETag is given as it came and nothing is kept (invalid)', async () => {
    const rig = rigOf(folder, 10);
    rig.answers.push(
      { code: 0, stdout: '{"plain":true}', stderr: '' },
      { code: 0, stdout: `${head('200 OK', undefined)}{}`, stderr: '' },
    );
    expect(await call(rig)).toBe('ok:{"plain":true}');
    expect(await call(rig)).toBe('ok:{}');
    await call(rig);
    expect(sentHeader(rig.spawned[2])).toBeUndefined();
  });

  it('[GHE-05] a 404 with headers fails with its status, no wait and no kept entry (invalid)', async () => {
    const rig = rigOf(folder, 10);
    rig.answers.push(fine('"e1"', 'old'), {
      code: 1,
      stdout: `${head('404 Not Found', undefined)}{"message":"Not Found"}`,
      stderr: 'gh: Not Found (HTTP 404)',
    });
    const plain = rigOf(folder, undefined);
    plain.answers.push({
      code: 1,
      stdout: '{"message":"Not Found"}',
      stderr: 'gh: Not Found (HTTP 404)',
    });
    await call(rig);
    const failed = await call(rig);
    expect(failed).toBe(await call(plain));
    expect(failed).toMatch(/:404:undefined$/u);
    await call(rig);
    expect(sentHeader(rig.spawned[2])).toBeUndefined();
  });

  it('[GHE-06] a rate limit with headers pauses until the reset of the header and spawns no rate_limit read (exceptional)', async () => {
    const rig = rigOf(folder, 10);
    rig.answers.push({
      code: 1,
      stdout: `${head('403 Forbidden', undefined, 0)}{}`,
      stderr: 'gh: API rate limit exceeded for user ID 1. (HTTP 403)',
    });
    expect(await call(rig)).toBe('rate-limited:403:600000');
    expect(await call(rig)).toBe('rate-limited:undefined:600000');
    expect(rig.spawned).toHaveLength(1);
  });

  it('[GHE-07] a runner with no memory keeps the old arguments (valid)', async () => {
    const rig = rigOf(folder, undefined);
    rig.answers.push({ code: 0, stdout: 'x', stderr: '' });
    expect(await call(rig)).toBe('ok:x');
    expect(rig.spawned[0]?.args).toStrictEqual(ISSUE);
  });

  it('[GHE-08] a paged read is kept only when its page is not full, and a paged read with no page size is never asked with --include (valid)', async () => {
    const rig = rigOf(folder, 10);
    const paged = ['api', '--paginate', 'repos/o/r/issues/12/comments?per_page=2', '--jq', '.[]'];
    rig.answers.push(fine('"p1"', '{"id":1}\n{"id":2}\n'), fine('"p2"', '{"id":1}\n'));
    await call(rig, paged, { write: false, pageRows: 2 });
    await call(rig, paged, { write: false, pageRows: 2 });
    expect(sentHeader(rig.spawned[1])).toBeUndefined();
    await call(rig, paged, { write: false, pageRows: 2 });
    expect(sentHeader(rig.spawned[2])).toBe('If-None-Match: "p2"');
    await call(rig, paged);
    expect(rig.spawned[3]?.args).toStrictEqual(paged);
  });

  it('[GHE-09] the since of a comments read steps down to five minutes and the rows before the asked time are dropped (valid)', () => {
    expect(steppedSince('2026-12-18T10:07:31Z')).toBe('2026-12-18T10:05:00Z');
    expect(steppedSince('2026-12-18T10:05:00Z')).toBe('2026-12-18T10:05:00Z');
    expect(steppedSince(undefined)).toBeUndefined();
    const rows = [comment(1, '2026-12-18T10:06:00Z'), comment(2, '2026-12-18T10:08:00Z')];
    expect(updatedSince(rows, '2026-12-18T10:07:31Z').map((row) => row.id)).toStrictEqual([2]);
  });

  it('[GHE-10] a since that is no time is sent as it came and drops no row (exceptional)', () => {
    expect(steppedSince('yesterday')).toBe('yesterday');
    const rows = [comment(1, '2026-12-18T10:06:00Z')];
    expect(updatedSince(rows, 'yesterday')).toStrictEqual(rows);
  });

  it('[GHE-11] a secondary rate limit of a REST read with Retry-After 120 in its head waits 120 seconds and spawns no rate_limit read (exceptional)', async () => {
    const rig = rigOf(folder, 10);
    rig.answers.push(limited('120'));
    expect(await call(rig)).toBe('rate-limited:403:120000');
    expect(await call(rig)).toBe('rate-limited:undefined:120000');
    expect(rig.spawned).toHaveLength(1);
  });

  it('[GHE-12] a secondary rate limit of a GraphQL call asked with --include keeps the Retry-After of its head, and an exhausted GraphQL budget waits until the reset of its head (exceptional)', async () => {
    const rig = rigOf(folder, 10);
    rig.answers.push(limited('90'));
    expect(await call(rig, GRAPH)).toBe('rate-limited:403:90000');
    const primary = rigOf(folder, 10);
    primary.answers.push({
      code: 1,
      stdout: `${head('200 OK', undefined, 0)}{"errors":[{"type":"RATE_LIMITED"}]}`,
      stderr: 'GraphQL: API rate limit exceeded for user ID 1.',
    });
    expect(await call(primary, GRAPH)).toBe('rate-limited:undefined:600000');
    expect(primary.spawned).toHaveLength(1);
  });

  it('[GHE-13] a Retry-After that is no positive whole number is not a wait, so the secondary limit waits its default time (invalid)', async () => {
    for (const given of ['soon', '0', '-5', '1.5', undefined]) {
      const rig = rigOf(folder, 10);
      rig.answers.push(limited(given));
      expect(await call(rig)).toBe('rate-limited:403:60000');
    }
  });

  it('[GHE-14] a Retry-After in the head of a 503 is kept on the outage, and a 404 with no Retry-After names no wait (valid)', async () => {
    const rig = rigOf(folder, 10);
    rig.answers.push(
      {
        code: 1,
        stdout: `${head('503 Service Unavailable', undefined, 4000, ['Retry-After: 30'])}{}`,
        stderr: 'gh: Service Unavailable (HTTP 503)',
      },
      {
        code: 1,
        stdout: `${head('404 Not Found', undefined)}{}`,
        stderr: 'gh: Not Found (HTTP 404)',
      },
    );
    expect(await call(rig)).toBe('outage:503:30000');
    expect(await call(rig)).toBe('unrecognized:404:undefined');
  });
});
