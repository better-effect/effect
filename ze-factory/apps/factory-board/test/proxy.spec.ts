import { err, ok } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { STATIC_ROUTES, startProxy } from '../src/server/proxy.ts';
import type {
  ProxyReply,
  ProxyRequest,
  StaticFile,
  TokenSource,
  UpstreamFetch,
  UpstreamInit,
} from '../src/server/proxy.ts';

const PORT = 4180;
const HOST = `127.0.0.1:${String(PORT)}`;
const COMMENTS = '/api/repos/better-effect/effect/issues/comments';
const UPSTREAM_COMMENTS = 'https://api.github.com/repos/better-effect/effect/issues/comments';
const QUERY = '{ viewer { login } }';
const FULL_QUERY = 'query($owner: String!) { repository(owner: $owner) { id } }';
const INDEX: StaticFile = { body: '<main></main>', type: 'text/html; charset=utf-8' };
const SCRIPT: StaticFile = {
  body: new Uint8Array([1, 2, 3]),
  type: 'text/javascript; charset=utf-8',
};
const STYLE: StaticFile = { body: 'body{}', type: 'text/css; charset=utf-8' };
const UPSTREAM_HEADERS: Readonly<Record<string, string>> = {
  'content-type': 'application/json; charset=utf-8',
  etag: 'W/"e1"',
  'x-ratelimit-limit': '5000',
  'x-ratelimit-remaining': '4711',
  'x-ratelimit-reset': '1766343120',
  'x-ratelimit-used': '289',
  'x-ratelimit-resource': 'core',
  'retry-after': '30',
  'set-cookie': 'session=secret',
  'content-encoding': 'gzip',
  'x-github-request-id': 'ABCD',
};

interface Call {
  readonly url: string;
  readonly init: UpstreamInit;
}

interface Answer {
  readonly status?: number;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly failure?: Error;
  readonly textFailure?: Error;
}

interface Rig {
  readonly handle: (request: ProxyRequest) => Promise<ProxyReply>;
  readonly calls: Call[];
  readonly reads: () => number;
}

interface Setup {
  readonly answer?: (index: number, call: Call) => Answer;
  readonly tokens?: readonly Result<string, unknown>[];
  readonly port?: number;
}

function request(target: string, fields: Partial<ProxyRequest> = {}): ProxyRequest {
  return {
    method: 'GET',
    target,
    host: HOST,
    origin: undefined,
    fetchSite: undefined,
    ifNoneMatch: undefined,
    body: undefined,
    tooLarge: false,
    ...fields,
  };
}

function graphql(body: unknown, fields: Partial<ProxyRequest> = {}): ProxyRequest {
  return request('/api/graphql', { method: 'POST', body, ...fields });
}

function textOf(reply: ProxyReply): string {
  return typeof reply.body === 'string' ? reply.body : new TextDecoder().decode(reply.body);
}

function rigOf(setup: Setup = {}): {
  readonly fetch: UpstreamFetch;
  readonly token: TokenSource;
  readonly calls: Call[];
  readonly reads: () => number;
} {
  const calls: Call[] = [];
  let read = 0;
  const values = setup.tokens ?? [ok('gho_one')];
  const fetch: UpstreamFetch = async (url, init) => {
    const call = { url, init };
    const index = calls.length;
    calls.push(call);
    const answer = setup.answer?.(index, call) ?? {};
    if (answer.failure !== undefined) return await Promise.reject(answer.failure);
    const headers = answer.headers ?? UPSTREAM_HEADERS;
    return {
      status: answer.status ?? 200,
      headers: { get: (name) => headers[name.toLowerCase()] ?? null },
      text: async () =>
        answer.textFailure === undefined
          ? (answer.body ?? '[{"id":1}]')
          : await Promise.reject(answer.textFailure),
    };
  };
  const token: TokenSource = async () => {
    const found = values.at(Math.min(read, values.length - 1)) ?? err(new Error('no token'));
    read += 1;
    return await Promise.resolve(found);
  };
  return { fetch, token, calls, reads: () => read };
}

async function started(setup: Setup = {}): Promise<Rig> {
  const rig = rigOf(setup);
  const files = new Map<string, StaticFile>([
    ['/', INDEX],
    ['/index.html', INDEX],
    ['/board.js', SCRIPT],
    ['/board.css', STYLE],
  ]);
  const proxy = await startProxy({
    fetch: rig.fetch,
    token: rig.token,
    files,
    port: () => setup.port ?? PORT,
  });
  expect(proxy.kind).toBe('ok');
  const handle =
    proxy.kind === 'ok'
      ? proxy.handle
      : async (): Promise<ProxyReply> =>
          await Promise.resolve({ status: 0, headers: {}, body: '' });
  return { handle, calls: rig.calls, reads: rig.reads };
}

async function expectRefused(rig: Rig, asked: ProxyRequest, status = 403): Promise<void> {
  const reply = await rig.handle(asked);
  expect(reply.status, asked.target).toBe(status);
  expect(rig.calls, asked.target).toHaveLength(0);
  expect(rig.reads(), asked.target).toBe(1);
}

describe('factory board gh proxy: unit tests generated from this BDD description: Given a fake gh that gives a token, a fake upstream fetch that records its calls, a map of the static files and the port 4180, When the proxy starts and handles requests that come from the page or from another page, Then a GET of the comments of the repository is sent on to GitHub with the token of gh, the headers of the answer on the list are given back and the others are dropped (PRX-01); the comments of one issue, an Origin of the board and a dot segment that stays inside the allowed path are accepted (PRX-02); a GraphQL query is sent on with a rebuilt body and no query string (PRX-03); the Link header is rewritten to the own address of the board and a link to another host is dropped (PRX-04); the static files are served with their type and the security headers and an unknown path is 404 (PRX-05); every other method, path and shape is 403 with no call upstream (PRX-06); every GraphQL body that is not a plain read is 403 and a body over the cap is 413 (PRX-07); a Host or an Origin or a fetch site of another origin is 403 (PRX-08); a gh that is missing, logged out or empty stops the start with the cause and gh auth login (PRX-09); a 401 reads gh again once and retries once, with no loop (PRX-10); an upstream that cannot be reached is 502 with the header x-factory-board unreachable and the token is never in a reply (PRX-11); the token is read only at the start (PRX-12); a timeout of the upstream fetch is a 502 with the mark of the own server (PRX-13); a 502 of GitHub itself has no mark (PRX-14)', () => {
  it('[PRX-01] a GET of the repository comments is sent to api.github.com with the token of gh, Accept, User-Agent, If-None-Match and redirect error, the status and the body come back, only the listed headers come back, a 304 comes back with its etag and the token is in no reply (valid)', async () => {
    const rig = await started();
    const asked = request(`${COMMENTS}?sort=updated&since=2026-12-21T18:52:00Z`, {
      ifNoneMatch: 'W/"old"',
    });
    const reply = await rig.handle(asked);
    expect(rig.calls).toStrictEqual([
      {
        url: `${UPSTREAM_COMMENTS}?sort=updated&since=2026-12-21T18:52:00Z`,
        init: {
          method: 'GET',
          headers: {
            Authorization: 'Bearer gho_one',
            Accept: 'application/vnd.github+json',
            'User-Agent': 'factory-board',
            'If-None-Match': 'W/"old"',
          },
          redirect: 'error',
        },
      },
    ]);
    expect(reply.status).toBe(200);
    expect(textOf(reply)).toBe('[{"id":1}]');
    expect(reply.headers).toStrictEqual({
      'content-type': 'application/json; charset=utf-8',
      etag: 'W/"e1"',
      'x-ratelimit-limit': '5000',
      'x-ratelimit-remaining': '4711',
      'x-ratelimit-reset': '1766343120',
      'x-ratelimit-used': '289',
      'x-ratelimit-resource': 'core',
      'retry-after': '30',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    });
    expect(JSON.stringify(reply)).not.toContain('gho_one');
    const plain = await rig.handle(request(COMMENTS));
    expect(plain.status).toBe(200);
    expect(rig.calls.at(1)?.init.headers).toStrictEqual({
      Authorization: 'Bearer gho_one',
      Accept: 'application/vnd.github+json',
      'User-Agent': 'factory-board',
    });
    const notModified = await started({
      answer: () => ({ status: 304, headers: { etag: 'W/"e9"' }, body: '' }),
    });
    const cached = await notModified.handle(request(COMMENTS, { ifNoneMatch: 'W/"e9"' }));
    expect(cached.status).toBe(304);
    expect(cached.headers['etag']).toBe('W/"e9"');
    expect(textOf(cached)).toBe('');
  });

  it('[PRX-02] the comments of one issue are sent on, an Origin of the board is accepted under 127.0.0.1 and under localhost, a same-origin fetch site is accepted, and a dot segment that stays inside the allowed path is sent on as a clean path (valid)', async () => {
    const rig = await started();
    const issue = '/api/repos/better-effect/effect/issues/3050/comments?per_page=100';
    expect((await rig.handle(request(issue))).status).toBe(200);
    expect(rig.calls.at(0)?.url).toBe(
      'https://api.github.com/repos/better-effect/effect/issues/3050/comments?per_page=100',
    );
    const withOrigin = request(COMMENTS, { origin: `http://${HOST}` });
    expect((await rig.handle(withOrigin)).status).toBe(200);
    const local = request(COMMENTS, {
      host: `localhost:${String(PORT)}`,
      origin: `http://localhost:${String(PORT)}`,
    });
    expect((await rig.handle(local)).status).toBe(200);
    expect((await rig.handle(request(COMMENTS, { fetchSite: 'same-origin' }))).status).toBe(200);
    const dotted = '/api/repos/better-effect/effect/issues/1/comments/../comments';
    expect((await rig.handle(request(dotted))).status).toBe(200);
    expect(rig.calls.at(-1)?.url).toBe(
      'https://api.github.com/repos/better-effect/effect/issues/1/comments',
    );
    expect(rig.calls).toHaveLength(5);
  });

  it('[PRX-03] a GraphQL POST is sent to https://api.github.com/graphql with no query string, a body rebuilt from the checked query and variables, and a plain query, a shorthand query and a query behind spaces, commas and comment lines are each sent on (valid)', async () => {
    const rig = await started();
    const variables = { owner: 'better-effect' };
    const reply = await rig.handle(
      graphql({ query: FULL_QUERY, variables }, { target: '/api/graphql?x=1' }),
    );
    expect(reply.status).toBe(200);
    expect(rig.calls).toStrictEqual([
      {
        url: 'https://api.github.com/graphql',
        init: {
          method: 'POST',
          headers: {
            Authorization: 'Bearer gho_one',
            Accept: 'application/vnd.github+json',
            'User-Agent': 'factory-board',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ query: FULL_QUERY, variables }),
          redirect: 'error',
        },
      },
    ]);
    const shorthand = await rig.handle(graphql({ query: QUERY }));
    expect(shorthand.status).toBe(200);
    expect(rig.calls.at(1)?.init.body).toBe(JSON.stringify({ query: QUERY }));
    const padded = `  ,, \n# a comment about the query\n\t query Page { a }`;
    expect((await rig.handle(graphql({ query: padded, variables: {} }))).status).toBe(200);
    expect(rig.calls.at(2)?.init.body).toBe(JSON.stringify({ query: padded, variables: {} }));
    const named = await rig.handle(graphql({ query: 'query{ a }' }));
    expect(named.status).toBe(200);
    expect(rig.calls).toHaveLength(4);
  });

  it('[PRX-04] a next link in the form /repositories/<id>/ and a last link in the form /repos/<repo>/ are both rewritten to the own address of the board under /api, the Host of the request is used, and a link to another host is dropped (valid and exceptional)', async () => {
    const link =
      '<https://api.github.com/repositories/123/issues/comments?page=2>; rel="next", <https://api.github.com/repos/better-effect/effect/issues/comments?page=5>; rel="last", <https://evil.example/steal?page=9>; rel="prev"';
    const rig = await started({ answer: () => ({ headers: { ...UPSTREAM_HEADERS, link } }) });
    const reply = await rig.handle(request(COMMENTS));
    expect(reply.headers['link']).toBe(
      `<http://${HOST}/api/repos/better-effect/effect/issues/comments?page=2>; rel="next", <http://${HOST}/api/repos/better-effect/effect/issues/comments?page=5>; rel="last"`,
    );
    const local = await rig.handle(request(COMMENTS, { host: `localhost:${String(PORT)}` }));
    expect(local.headers['link']).toContain(
      `<http://localhost:${String(PORT)}/api/repos/better-effect/effect/issues/comments?page=2>; rel="next"`,
    );
    expect(local.headers['link']).not.toContain('evil.example');
    const foreign = await started({
      answer: () => ({
        headers: { ...UPSTREAM_HEADERS, link: '<https://evil.example/x?page=2>; rel="next"' },
      }),
    });
    const dropped = await foreign.handle(request(COMMENTS));
    expect(dropped.status).toBe(200);
    expect(dropped.headers).not.toHaveProperty('link');
    const broken = await started({
      answer: () => ({ headers: { ...UPSTREAM_HEADERS, link: 'not a link header' } }),
    });
    expect((await broken.handle(request(COMMENTS))).headers).not.toHaveProperty('link');
  });

  it('[PRX-05] the board files are served with their type, no-store, nosniff and frame deny, a query string does not change the file, an unknown path is 404, and no call goes upstream (valid and invalid)', async () => {
    const rig = await started();
    for (const path of ['/', '/index.html']) {
      const page = await rig.handle(request(path));
      expect(page.status).toBe(200);
      expect(textOf(page)).toBe('<main></main>');
      expect(page.headers).toStrictEqual({
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'x-frame-options': 'DENY',
      });
    }
    const script = await rig.handle(request('/board.js?v=2'));
    expect(script.status).toBe(200);
    expect(script.body).toStrictEqual(new Uint8Array([1, 2, 3]));
    expect(script.headers['content-type']).toBe('text/javascript; charset=utf-8');
    const style = await rig.handle(request('/board.css'));
    expect(style.headers['content-type']).toBe('text/css; charset=utf-8');
    const missing = await rig.handle(request('/missing'));
    expect(missing.status).toBe(404);
    expect(missing.headers['x-frame-options']).toBe('DENY');
    expect(rig.calls).toHaveLength(0);
    expect(STATIC_ROUTES.map((route) => route.paths)).toStrictEqual([
      ['/', '/index.html'],
      ['/board.js'],
      ['/board.css'],
    ]);
    expect(STATIC_ROUTES.map((route) => route.file)).toStrictEqual([
      'index.html',
      'board.js',
      'board.css',
    ]);
  });

  it('[PRX-06] a POST of the comments, a GET of GraphQL, a DELETE, a PUT, another repository, an issue number that is zero, negative or not a number, a comment by id, the pulls, the user, a dot segment that leaves the path, an encoded dot segment, an encoded slash, the bare /api, /apix and an absolute target are each 403 with no call upstream and no new gh read (invalid)', async () => {
    const rig = await started();
    const refused: readonly ProxyRequest[] = [
      request(COMMENTS, { method: 'POST', body: { query: QUERY } }),
      request('/api/graphql'),
      request(COMMENTS, { method: 'DELETE' }),
      request(COMMENTS, { method: 'PUT' }),
      request(COMMENTS, { method: 'HEAD' }),
      request('/api/repos/other/repo/issues/comments'),
      request('/api/repos/better-effect/effect/issues/0/comments'),
      request('/api/repos/better-effect/effect/issues/-1/comments'),
      request('/api/repos/better-effect/effect/issues/12a/comments'),
      request('/api/repos/better-effect/effect/issues/012/comments'),
      request('/api/repos/better-effect/effect/issues//comments'),
      request('/api/repos/better-effect/effect/issues/comments/123'),
      request('/api/repos/better-effect/effect/pulls'),
      request('/api/user'),
      request('/api/repos/better-effect/effect/issues/1/comments/../../../../../user'),
      request('/api/repos/better-effect/effect/issues/1/comments/%2e%2e/%2e%2e/%2e%2e/user'),
      request('/api/repos/better-effect%2Feffect/issues/comments'),
      request('/api'),
      request('/api/'),
      request('/apix/repos/better-effect/effect/issues/comments'),
      request(`http://evil.example${COMMENTS}`),
      request(`//evil.example${COMMENTS}`),
      request('api/repos/better-effect/effect/issues/comments'),
      graphql(undefined, { method: 'GET' }),
      request('/', { method: 'POST' }),
    ];
    for (const asked of refused) {
      await expectRefused(rig, asked);
    }
  });

  it('[PRX-07] a GraphQL mutation, a mutation behind a comment, a document with a query and a mutation, a subscription, a name that only starts with query, an extra operationName or extensions key, a batch array, a body that is not JSON, a query that is a number, variables that are an array or null and an empty query are each 403 with no call upstream, and a body over the cap is 413 (invalid and exceptional)', async () => {
    const rig = await started();
    const refused: readonly unknown[] = [
      { query: 'mutation { addComment(input: {}) { clientMutationId } }' },
      { query: '# c\n mutation { addComment(input: {}) { clientMutationId } }' },
      { query: 'query A { a } mutation B { b }' },
      { query: 'subscription { a }' },
      { query: 'queryX { a }' },
      { query: 'fragment F on Query { a }' },
      { query: QUERY, operationName: 'A' },
      { query: QUERY, extensions: {} },
      { query: QUERY, other: 1 },
      [{ query: QUERY }],
      undefined,
      null,
      'a string',
      { query: 5 },
      { query: QUERY, variables: [] },
      { query: QUERY, variables: null },
      { query: QUERY, variables: 'x' },
      { variables: {} },
      { query: '' },
    ];
    for (const body of refused) {
      await expectRefused(rig, graphql(body));
    }
    await expectRefused(rig, graphql({ query: QUERY }, { tooLarge: true }), 413);
    await expectRefused(rig, graphql(undefined, { tooLarge: true }), 413);
  });

  it('[PRX-08] a Host of another name, of another port, with no port, missing or that only starts with localhost, an Origin of another site, null, https, or of localhost under a 127.0.0.1 Host, and a cross-site or same-site fetch of /api/ are each 403 with no call upstream, for /api/ and for /, and a cross-site fetch of / is served (invalid)', async () => {
    const rig = await started();
    const hosts: readonly (string | undefined)[] = [
      'evil.example',
      '127.0.0.1:4181',
      '127.0.0.1',
      undefined,
      'localhost.evil:4180',
      'localhost:4180.evil',
      '0.0.0.0:4180',
      '',
    ];
    for (const host of hosts) {
      await expectRefused(rig, request(COMMENTS, { host }));
      await expectRefused(rig, request('/', { host }));
      await expectRefused(rig, graphql({ query: QUERY }, { host }));
    }
    const origins = [
      'http://evil.example',
      'null',
      `https://${HOST}`,
      `http://localhost:${String(PORT)}`,
      `http://${HOST}/`,
      '',
    ];
    for (const origin of origins) {
      await expectRefused(rig, request(COMMENTS, { origin }));
      await expectRefused(rig, request('/', { origin }));
      await expectRefused(rig, graphql({ query: QUERY }, { origin }));
    }
    for (const fetchSite of ['cross-site', 'same-site', 'none', '']) {
      await expectRefused(rig, request(COMMENTS, { fetchSite }));
      await expectRefused(rig, graphql({ query: QUERY }, { fetchSite }));
    }
    expect((await rig.handle(request('/', { fetchSite: 'cross-site' }))).status).toBe(200);
    const bound = await started({ port: 4999 });
    expect((await bound.handle(request(COMMENTS, { host: '127.0.0.1:4999' }))).status).toBe(200);
    expect((await bound.handle(request(COMMENTS))).status).toBe(403);
  });

  it('[PRX-09] a gh that is missing, a gh that is not logged in, a gh that gives a blank token, an empty token and a gh that crashes each stop the start with a failure that holds the cause and gh auth login, and no call goes upstream (exceptional)', async () => {
    const cases: readonly (readonly [Result<string, unknown>, string])[] = [
      [err(new Error('spawn gh ENOENT')), 'spawn gh ENOENT'],
      [err(new Error('You are not logged into any GitHub hosts')), 'not logged into'],
      [{ kind: 'defect', defect: new TypeError('gh crashed') }, 'gh crashed'],
      [ok('   '), 'empty'],
      [ok(''), 'empty'],
      [ok('\n'), 'empty'],
    ];
    for (const [result, cause] of cases) {
      const rig = rigOf({ tokens: [result] });
      const proxy = await startProxy({
        fetch: rig.fetch,
        token: rig.token,
        files: new Map<string, StaticFile>(),
        port: () => PORT,
      });
      expect(proxy.kind).toBe('failure');
      const message = proxy.kind === 'failure' ? proxy.message : '';
      expect(message).toContain(cause);
      expect(message).toContain('gh auth login');
      expect(message.startsWith('gh gave no token (')).toBe(true);
      expect(rig.calls).toHaveLength(0);
      expect(rig.reads()).toBe(1);
    }
  });

  it('[PRX-10] a 401 reads gh again and retries once with the new token and returns the 200, which then stays the token of later requests, a 401 twice is returned after exactly two reads of gh, and a 401 when the new read fails is returned after one call upstream (exceptional)', async () => {
    const recovering = await started({
      tokens: [ok('gho_one'), ok('gho_two')],
      answer: (index) =>
        index === 0 ? { status: 401, body: '{"message":"Bad credentials"}' } : {},
    });
    const reply = await recovering.handle(request(COMMENTS));
    expect(reply.status).toBe(200);
    expect(recovering.calls.map((call) => call.init.headers['Authorization'])).toStrictEqual([
      'Bearer gho_one',
      'Bearer gho_two',
    ]);
    expect(recovering.reads()).toBe(2);
    await recovering.handle(request(COMMENTS));
    expect(recovering.calls.at(2)?.init.headers['Authorization']).toBe('Bearer gho_two');
    expect(recovering.reads()).toBe(2);
    const posted = await started({
      tokens: [ok('gho_one'), ok('gho_two')],
      answer: (index) => (index === 0 ? { status: 401 } : {}),
    });
    expect((await posted.handle(graphql({ query: QUERY }))).status).toBe(200);
    expect(posted.calls.map((call) => call.init.body)).toStrictEqual([
      JSON.stringify({ query: QUERY }),
      JSON.stringify({ query: QUERY }),
    ]);
    const refused = await started({
      tokens: [ok('gho_one'), ok('gho_two')],
      answer: () => ({ status: 401, body: '{"message":"Bad credentials"}' }),
    });
    const twice = await refused.handle(request(COMMENTS));
    expect(twice.status).toBe(401);
    expect(textOf(twice)).toBe('{"message":"Bad credentials"}');
    expect(refused.calls).toHaveLength(2);
    expect(refused.reads()).toBe(2);
    const lost = await started({
      tokens: [ok('gho_one'), err(new Error('gh is gone'))],
      answer: () => ({ status: 401 }),
    });
    expect((await lost.handle(request(COMMENTS))).status).toBe(401);
    expect(lost.calls).toHaveLength(1);
    expect(lost.reads()).toBe(2);
    const blank = await started({
      tokens: [ok('gho_one'), ok(' ')],
      answer: () => ({ status: 401 }),
    });
    expect((await blank.handle(request(COMMENTS))).status).toBe(401);
    expect(blank.calls).toHaveLength(1);
  });

  it('[PRX-11] an upstream fetch that rejects and an answer whose body cannot be read are each 502 with the text github not reachable, and no reply holds the token or the message of the failure (exceptional)', async () => {
    const down = await started({
      answer: () => ({ failure: new Error('connect ECONNRESET gho_one') }),
    });
    const reply = await down.handle(request(COMMENTS));
    expect(reply.status).toBe(502);
    expect(reply.headers['x-factory-board']).toBe('unreachable');
    expect(textOf(reply)).toBe('github not reachable');
    expect(JSON.stringify(reply)).not.toContain('gho_one');
    const cut = await started({ answer: () => ({ textFailure: new Error('socket hang up') }) });
    const cutReply = await cut.handle(graphql({ query: QUERY }));
    expect(cutReply.status).toBe(502);
    expect(cutReply.headers['x-factory-board']).toBe('unreachable');
    expect(textOf(cutReply)).toBe('github not reachable');
    expect(JSON.stringify(cutReply)).not.toContain('socket');
  });

  it('[PRX-12] gh is read once at the start and three requests of different kinds read it no more (valid)', async () => {
    const rig = await started();
    expect(rig.reads()).toBe(1);
    await rig.handle(request(COMMENTS));
    await rig.handle(graphql({ query: QUERY }));
    await rig.handle(request('/'));
    expect(rig.reads()).toBe(1);
    expect(rig.calls).toHaveLength(2);
  });

  it('[PRX-13] an upstream fetch that ends by the timeout answers 502 with the mark of the own server like an unreachable GitHub (exceptional)', async () => {
    const slow = await started({
      answer: () => ({ failure: new DOMException('the operation timed out', 'TimeoutError') }),
    });
    const reply = await slow.handle(request(COMMENTS));
    expect(reply.status).toBe(502);
    expect(reply.headers['x-factory-board']).toBe('unreachable');
    expect(textOf(reply)).toBe('github not reachable');
    expect(JSON.stringify(reply)).not.toContain('timed out');
  });

  it('[PRX-14] a 502 that GitHub itself sends keeps its status and body with no mark of the own server, also when GitHub sends a header of that name (exceptional)', async () => {
    const rig = await started({
      answer: () => ({
        status: 502,
        body: '{"message":"Server Error"}',
        headers: { ...UPSTREAM_HEADERS, 'x-factory-board': 'unreachable' },
      }),
    });
    const reply = await rig.handle(request(COMMENTS));
    expect(reply.status).toBe(502);
    expect(textOf(reply)).toBe('{"message":"Server Error"}');
    expect(reply.headers['x-factory-board']).toBeUndefined();
    expect(JSON.stringify(Object.keys(reply.headers))).not.toContain('factory');
  });
});

describe('workspace proxy', () => {
  it('exposes read-only same-origin views and checks worker inputs before doing any work', async () => {
    const rig = rigOf();
    const seen: string[] = [];
    const proxy = await startProxy({
      ...rig,
      files: new Map(),
      port: () => PORT,
      workspace: {
        timer: async () =>
          Promise.resolve({ startId: 'id', minutes: 60, startedAt: '2026-12-22T02:55:00Z' }),
        history: async (n) => {
          seen.push(String(n));
          return Promise.resolve(undefined);
        },
        catalog: async () => {
          await Promise.resolve();
          return undefined;
        },
        queue: async (worker, model) => {
          seen.push(worker);
          return await Promise.resolve({ worker, model, items: [], at: 1 });
        },
      },
    });
    expect(proxy.kind).toBe('ok');
    if (proxy.kind !== 'ok') return;
    const target = '/api/queue?worker=user%2Fmachine%2Fslot&model=gpt-6';
    for (const req of [
      request(target, { fetchSite: 'cross-site' }),
      request(target, { method: 'POST' }),
      request('/api/timer?home=other'),
      request('/api/timer', { fetchSite: 'cross-site' }),
      request('/api/history?number=0'),
      request('/api/history?number=7&repo=elsewhere'),
      request('/api/history?number=7', { fetchSite: 'cross-site' }),
      request('/api/history?number=7', { method: 'POST' }),
      request('/api/queue?worker=x'),
      request('/api/queue?worker=x%0A&model=y'),
    ]) {
      expect((await proxy.handle(req)).status).toBe(403);
    }
    expect(seen).toEqual([]);
    expect((await proxy.handle(request(target))).status).toBe(200);
    expect(seen).toEqual(['user/machine/slot']);
    expect((await proxy.handle(request('/api/history?number=7'))).status).toBe(503);
    expect(seen).toEqual(['user/machine/slot', '7']);
    expect((await proxy.handle(request('/api/timer'))).status).toBe(200);
    expect((await proxy.handle(request('/api/catalog'))).status).toBe(503);
    expect(rig.calls).toEqual([]);
  });

  it('[PRX-15] a workspace reader that rejects rejects the request, and is answered neither as unavailable nor as an empty timer (exceptional)', async () => {
    const bug = new TypeError('a bug in the reader');
    const broken = async (): Promise<undefined> => Promise.reject(bug);
    const proxy = await startProxy({
      ...rigOf(),
      files: new Map(),
      port: () => PORT,
      workspace: { timer: broken, history: broken, catalog: broken, queue: broken },
    });
    expect(proxy.kind).toBe('ok');
    if (proxy.kind !== 'ok') return;
    await expect(proxy.handle(request('/api/timer'))).rejects.toBe(bug);
    await expect(proxy.handle(request('/api/catalog'))).rejects.toBe(bug);
    await expect(proxy.handle(request('/api/history?number=7'))).rejects.toBe(bug);
    await expect(proxy.handle(request('/api/queue?worker=x&model=y'))).rejects.toBe(bug);
  });
});
