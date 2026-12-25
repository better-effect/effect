import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { httpCallOf } from '../src/http-exec.ts';
import type { Fetch } from '../src/airlocks/http-call.ts';

const REQUEST = {
  url: 'https://api.github.com/user',
  method: 'GET',
  headers: { Authorization: 'token secret-value' },
  body: undefined,
} as const;

describe('one HTTP call to GitHub: unit tests generated from this BDD description: Given the fetch of the process, When the client sends a request, Then the status, the headers and the text come back, a redirect is not followed so the token stays with its host, a call that fails gives an outage whose text holds nothing of the request, and a connection that was never made is told apart from a lost answer', () => {
  it('[HTC-01] an answer comes back with its status, its headers and its text (valid)', async () => {
    const seen: RequestInit[] = [];
    const send: Fetch = async (_url, init) => {
      seen.push(init);
      return Promise.resolve(
        new Response('{"a":1}', { status: 200, statusText: 'OK', headers: { ETag: '"e"' } }),
      );
    };
    const done = await run(httpCallOf(send)(REQUEST));
    expect(done.kind === 'ok' ? done.value : done.kind).toMatchObject({
      status: 200,
      statusText: 'OK',
      text: '{"a":1}',
    });
    expect(done.kind === 'ok' ? done.value.headers : []).toContainEqual(['etag', '"e"']);
    expect(seen[0]?.redirect).toBe('manual');
    expect('body' in (seen[0] ?? {})).toBe(false);
  });

  it('[HTC-02] a refusal is an answer, not a failure, and a body is sent as it is (invalid)', async () => {
    const seen: RequestInit[] = [];
    const send: Fetch = async (_url, init) => {
      seen.push(init);
      return Promise.resolve(new Response('no', { status: 404 }));
    };
    const done = await run(httpCallOf(send)({ ...REQUEST, method: 'POST', body: '{}' }));
    expect(done.kind === 'ok' ? done.value.status : done.kind).toBe(404);
    expect([seen[0]?.method, seen[0]?.body]).toStrictEqual(['POST', '{}']);
  });

  it('[HTC-03] a call that fails gives an outage with no part of the request in its text (exceptional)', async () => {
    const send: Fetch = async () => Promise.reject(new Error('bad header token secret-value'));
    const done = await run(httpCallOf(send)(REQUEST));
    expect(done.kind === 'failure' ? done.error.class : done.kind).toBe('outage');
    expect(done.kind === 'failure' ? done.error.message : '').not.toContain('secret-value');
  });

  it('[HTC-04] a connection that was never made says so, and any other failure does not (exceptional)', async () => {
    const textOf = async (cause: unknown): Promise<string> => {
      const send: Fetch = async () => Promise.reject(new TypeError('fetch failed', { cause }));
      const done = await run(httpCallOf(send)(REQUEST));
      return done.kind === 'failure' ? done.error.message : done.kind;
    };
    for (const code of ['ENOTFOUND', 'ECONNREFUSED', 'UND_ERR_CONNECT_TIMEOUT']) {
      expect(await textOf({ code })).toContain('connection refused');
    }
    for (const cause of [{ code: 'ECONNRESET' }, { code: 'UND_ERR_SOCKET' }, undefined, 'x']) {
      expect(await textOf(cause)).toBe('the GitHub API gave no answer');
    }
  });
});
