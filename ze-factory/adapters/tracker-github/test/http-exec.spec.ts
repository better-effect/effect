import { describe, expect, it } from '@rstest/core';
import { err, fakeClock, ok, panic, run } from '@better-effect/kernel';
import { ExecError, TrackerError } from '@better-effect/zf-model';
import type { Exec, ExecInput, ExecOutput } from '@better-effect/zf-ports';
import type { HTTPAnswer, HTTPRequest } from '../src/airlocks/http-call.ts';
import { answerOf } from '../src/gh-answer.ts';
import { ghCounter } from '../src/gh-count.ts';
import { httpExec } from '../src/http-exec.ts';
import { classOf } from '../src/index.ts';
import { trackerPort } from '../src/tracker-port.ts';

const TOKEN = 'secret-token-value';
const ISSUE = 'repos/o/r/issues/1';
const FROM_GH: ExecOutput = { code: 0, stdout: 'from gh', stderr: '' };

type Reply = HTTPAnswer | 'down' | 'never';

function answer(
  status: number,
  body: unknown,
  headers: readonly (readonly [string, string])[] = [],
): HTTPAnswer {
  return {
    status,
    statusText: 'Text',
    headers,
    text: typeof body === 'string' ? body : JSON.stringify(body),
  };
}

interface Rig {
  readonly exec: Exec;
  readonly requests: HTTPRequest[];
  readonly spawned: ExecInput[];
  readonly tokens: { reads: number };
}

function rigOf(
  replies: readonly Reply[],
  options: { on?: boolean; token?: boolean; rotates?: boolean } = {},
): Rig {
  const left = [...replies];
  const requests: HTTPRequest[] = [];
  const spawned: ExecInput[] = [];
  const tokens = { reads: 0 };
  const down = new TrackerError({ message: 'x', class: 'outage', status: undefined, write: false });
  const inner: Exec = (input) => {
    spawned.push(input);
    return async () => Promise.resolve(ok(FROM_GH));
  };
  const exec = httpExec(inner, {
    enabled: () => options.on ?? true,
    rotates: () => options.rotates ?? false,
    token: () => {
      tokens.reads += 1;
      return async () => Promise.resolve(options.token === false ? err(down) : ok(TOKEN));
    },
    call: (request) => {
      requests.push(request);
      const reply = left.shift() ?? 'down';
      if (reply === 'never') return async () => Promise.withResolvers<never>().promise;
      return async () => Promise.resolve(reply === 'down' ? err(down) : ok(reply));
    },
  });
  return { exec, requests, spawned, tokens };
}

async function gh(rig: Rig, args: readonly string[], timeout = 5000): Promise<ExecOutput> {
  const done = await run(rig.exec({ command: 'gh', args, timeout }));
  if (done.kind === 'ok') return done.value;
  return panic(done);
}

describe('the GitHub client in the process: unit tests generated from this BDD description: Given the calls that the adapter makes to gh and a fake HTTP layer, When the client is on, Then a read goes over HTTP and gives the output that gh would give, with its head, its rows, its pages, a 304 and its refusals, the token is read once and is only in a header, and a write, a call that the client does not know, a lost answer, a redirect, a refused token or a client that is off goes to gh', () => {
  it('[GHC-01] a read with a head gives the status line, the headers and the body, with no gh (valid)', async () => {
    const rig = rigOf([answer(200, { id: 7 }, [['etag', '"e1"']])]);
    const done = await gh(rig, ['api', '-i', ISSUE]);
    expect(done).toStrictEqual({
      code: 0,
      stdout: 'HTTP/2.0 200 Text\netag: "e1"\n\n{"id":7}',
      stderr: '',
    });
    expect(answerOf(done.stdout, false)?.body).toBe('{"id":7}');
    expect(rig.requests[0]?.url).toBe(`https://api.github.com/${ISSUE}`);
    expect(rig.spawned).toHaveLength(0);
  });

  it('[GHC-02] the token is read once and is in no address, body or output (valid)', async () => {
    const rig = rigOf([answer(200, {}), answer(404, { message: `no ${TOKEN}` })]);
    const first = await gh(rig, ['api', ISSUE]);
    const second = await gh(rig, ['api', ISSUE]);
    expect(rig.tokens.reads).toBe(1);
    const [request] = rig.requests;
    expect(request?.headers['Authorization']).toBe(`token ${TOKEN}`);
    expect(`${String(request?.url)}${String(request?.body)}`).not.toContain(TOKEN);
    expect(`${first.stdout}${first.stderr}${second.stdout}${second.stderr}`).not.toContain(TOKEN);
  });

  it('[GHC-03] a 304 answer to a known tag is told as gh tells it, and the counter sees it (valid)', async () => {
    const rig = rigOf([answer(304, '')]);
    const counter = ghCounter();
    const done = await run(
      counter.wrap(rig.exec)({
        command: 'gh',
        args: ['api', '-i', '-H', 'If-None-Match: W/"e1"', ISSUE],
        timeout: 5000,
      }),
    );
    expect(done).toMatchObject({ kind: 'ok', value: { code: 1, stderr: 'gh: HTTP 304' } });
    expect(rig.requests[0]?.headers['If-None-Match']).toBe('W/"e1"');
    expect(counter.tally().notModifiedKinds).toStrictEqual({ 'issues.get': 1 });
  });

  it('[GHC-04] the pages of a list are read to the end, each with its head (valid)', async () => {
    const next = `<https://api.github.com/${ISSUE}/x?page=2>; rel="next"`;
    const rig = rigOf([answer(200, [{ a: 1 }, 'two'], [['link', next]]), answer(200, [{ a: 3 }])]);
    const done = await gh(rig, ['api', '-i', '--paginate', `${ISSUE}/x`, '--jq', '.[]']);
    const read = answerOf(done.stdout, true);
    expect(read?.heads).toHaveLength(2);
    expect(read?.body.trim().split('\n')).toStrictEqual(['{"a":1}', 'two', '{"a":3}']);
    expect(rig.requests[1]?.url).toBe(`https://api.github.com/${ISSUE}/x?page=2`);
  });

  it('[GHC-05] a next page on another host never gets the token, and gh reads the list (invalid)', async () => {
    const next = '<https://evil.test/x?page=2>; rel="next"';
    const rig = rigOf([answer(200, [1], [['link', next]])]);
    expect(await gh(rig, ['api', '--paginate', `${ISSUE}/x`, '--jq', '.[]'])).toBe(FROM_GH);
    expect(rig.requests).toHaveLength(1);
  });

  it('[GHC-06] a query is posted with typed variables, and its errors give code 1 and the body (valid, invalid)', async () => {
    const body = { data: { repository: null }, errors: [{ message: 'Could not resolve' }] };
    const rig = rigOf([answer(200, body)]);
    const args = ['api', '-i', 'graphql', '-f', 'query=query($n:Int!){x}', '-F', 'n=12'];
    const done = await gh(rig, [...args, '-f', 'o=12']);
    expect(rig.requests[0]?.method).toBe('POST');
    expect(JSON.parse(rig.requests[0]?.body ?? '')).toStrictEqual({
      query: 'query($n:Int!){x}',
      variables: { n: 12, o: '12' },
    });
    expect([done.code, done.stderr]).toStrictEqual([1, 'gh: Could not resolve']);
    expect(answerOf(done.stdout, false)?.body).toBe(JSON.stringify(body));
  });

  it('[GHC-07] both rate limits keep their class and their headers (exceptional)', async () => {
    const primary = answer(403, { message: 'API rate limit exceeded for user ID 1.' }, [
      ['x-ratelimit-remaining', '0'],
    ]);
    const second = answer(429, { message: 'You have exceeded a secondary rate limit' }, [
      ['retry-after', '120'],
    ]);
    const rig = rigOf([primary, second]);
    const one = await gh(rig, ['api', '-i', ISSUE]);
    const two = await gh(rig, ['api', '-i', ISSUE]);
    expect([classOf(one, false), classOf(two, false)]).toStrictEqual([
      'rate-limited',
      'rate-limited',
    ]);
    expect(answerOf(two.stdout, false)?.heads[0]?.headers.get('retry-after')).toBe('120');
    expect(rig.spawned).toHaveLength(0);
  });

  it('[GHC-08] a write, a mutation, an unknown filter, another command and a client that is off go to gh with no request (invalid)', async () => {
    const calls: readonly (readonly string[])[] = [
      ['api', '-X', 'DELETE', ISSUE],
      ['api', `${ISSUE}/comments`, '-F', 'body=@/tmp/x'],
      ['api', 'graphql', '-f', 'query=mutation($id:ID!){x}', '-f', 'id=1'],
      ['api', 'graphql', '-f', 'query=# note\nmutation{x}'],
      ['api', ISSUE, '--jq', '.[] | select(.a)'],
      ['api', '--paginate', ISSUE],
      ['api', 'https://evil.test/x'],
      ['issue', 'list'],
    ];
    const rig = rigOf([]);
    for (const args of calls) expect(await gh(rig, args)).toBe(FROM_GH);
    expect([rig.requests.length, rig.tokens.reads]).toStrictEqual([0, 0]);
    const off = rigOf([answer(200, {})], { on: false });
    expect(await gh(off, ['api', ISSUE])).toBe(FROM_GH);
    expect(off.requests).toHaveLength(0);
  });

  it('[GHC-09] a lost answer, a redirect, an odd body and a missing token fall back to gh (exceptional)', async () => {
    const rig = rigOf(['down', answer(301, ''), answer(200, 'not json')]);
    expect(await gh(rig, ['api', ISSUE])).toBe(FROM_GH);
    expect(await gh(rig, ['api', ISSUE])).toBe(FROM_GH);
    expect(await gh(rig, ['api', ISSUE, '--jq', '.id'])).toBe(FROM_GH);
    const bare = rigOf([answer(200, {})], { token: false });
    expect(await gh(bare, ['api', ISSUE])).toBe(FROM_GH);
    expect(bare.requests).toHaveLength(0);
  });

  it('[GHC-10] a refused token goes to gh once and is read again for the next call (exceptional)', async () => {
    const rig = rigOf([answer(401, { message: 'Bad credentials' }), answer(200, {})]);
    expect(await gh(rig, ['api', ISSUE])).toBe(FROM_GH);
    expect((await gh(rig, ['api', ISSUE])).stdout).toBe('{}');
    expect(rig.tokens.reads).toBe(2);
  });

  it('[GHC-11] an answer that never comes ends as a timeout and starts no gh (exceptional)', async () => {
    const rig = rigOf(['never']);
    const done = await run(rig.exec({ command: 'gh', args: ['api', ISSUE], timeout: 20 }));
    expect(done.kind === 'failure' ? done.error : undefined).toBeInstanceOf(ExecError);
    expect(done.kind === 'failure' ? done.error.reason : '').toBe('timeout');
    expect(rig.spawned).toHaveLength(0);
  });

  it('[GHC-12] the tracker port reads an issue and its blockers over HTTP and uses the kept body on a 304 (valid)', async () => {
    const issue = {
      number: 1,
      id: 11,
      title: 't',
      body: 'b',
      state: 'open',
      labels: [],
      updated_at: '2026-12-01T00:00:00Z',
    };
    const blocker = { number: 5, state: 'open', labels: [{ name: 'stage:red' }], extra: 1 };
    const rig = rigOf([
      answer(200, issue, [['etag', '"e"']]),
      answer(304, ''),
      answer(200, [blocker]),
    ]);
    const port = trackerPort({
      repository: 'o/r',
      command: ['gh'],
      remoteRefs: () => async () => Promise.resolve(ok([])),
      bodyFolder: '/nonexistent-body-folder',
      exec: rig.exec,
      trustedLogins: [],
      budget: { cacheEntries: 10, reservePercent: 15 },
    });
    const first = await run(port.issue(1));
    const again = await run(port.issue(1));
    expect(first.kind === 'ok' ? first.value.title : first.kind).toBe('t');
    expect(again).toStrictEqual(first);
    const blockers = await run(port.dependencies(1));
    expect(blockers).toStrictEqual(ok([{ number: 5, open: true, labels: ['stage:red'] }]));
    expect(rig.requests).toHaveLength(3);
    expect(rig.spawned).toHaveLength(0);
  });

  it('[GHC-13] with the client on, the writes of the port make no request, go to gh and keep the gap of the write lane (valid)', async () => {
    const rig = rigOf([]);
    const clock = fakeClock();
    const port = trackerPort({
      repository: 'o/r',
      command: ['gh'],
      remoteRefs: () => async () => Promise.resolve(ok([])),
      bodyFolder: '/nonexistent-body-folder',
      exec: rig.exec,
      trustedLogins: [],
      budget: { cacheEntries: 5, reservePercent: 15, writeGapMs: 1000, createsPerHour: 400 },
      now: () => clock.now(),
    });
    const both = Promise.all([
      run(port.closeIssue(1, 'completed'), {}, { clock }),
      run(port.deleteComment(9), {}, { clock }),
    ]);
    await clock.advance(999);
    expect(rig.spawned).toHaveLength(1);
    await clock.advance(1);
    expect((await both).map((each) => each.kind)).toStrictEqual(['ok', 'ok']);
    expect(rig.spawned).toHaveLength(2);
    expect(rig.requests).toStrictEqual([]);
  });

  it('[GHC-20] a login whose token changes is asked for its token at each call (valid)', async () => {
    const rig = rigOf([answer(200, {}), answer(200, {})], { rotates: true });
    await gh(rig, ['api', ISSUE]);
    await gh(rig, ['api', ISSUE]);
    expect(rig.tokens.reads).toBe(2);
  });
});

it('[GHC-14] HTTP dependencies include closed times without invoking a process', async () => {
  const at = '2026-12-29T04:05:06Z';
  const rig = rigOf([answer(200, [{ number: 5, state: 'closed', labels: [], closed_at: at }])]);
  const port = trackerPort({
    repository: 'o/r',
    command: ['gh'],
    remoteRefs: () => async () => Promise.resolve(ok([])),
    bodyFolder: '/nonexistent-body-folder',
    exec: rig.exec,
    trustedLogins: [],
    budget: { cacheEntries: 10, reservePercent: 15 },
  });
  expect(await run(port.dependencies(1))).toEqual(
    ok([{ number: 5, open: false, labels: [], closedAt: at }]),
  );
  expect(rig.spawned).toHaveLength(0);
});
