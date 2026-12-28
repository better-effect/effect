import { describe, expect, it } from '@rstest/core';
import { answerOf, etagOf, rateOf } from '../src/gh-answer.ts';
import { etagMemory, mentions } from '../src/etag-memory.ts';

const HEAD = [
  'HTTP/2.0 200 OK',
  'Etag: W/"abc"\r',
  'X-Ratelimit-Limit: 5000\r',
  'X-Ratelimit-Remaining: 4490\r',
  'X-Ratelimit-Reset: 1798077812\r',
  'X-Ratelimit-Resource: core\r',
  '\r',
].join('\n');

describe('gh answers with headers and the ETag memory: unit tests generated from this BDD description: Given the output of gh api --include, When the adapter reads it, Then it splits the status, the headers and the body, reads the ETag and the rate limit of the answer, refuses a malformed head, and the memory keeps at most its size of entries, the newest used last, and drops the entries of one item', () => {
  it('[GHA-01] one answer gives its status, its ETag, its rate limit and its body (valid)', () => {
    const answer = answerOf(`${HEAD}\n{"a":1}\n`, false);
    expect(answer?.heads.map((head) => head.status)).toStrictEqual([200]);
    expect(answer?.body).toBe('{"a":1}\n');
    const [head] = answer?.heads ?? [];
    expect(head === undefined ? undefined : etagOf(head)).toBe('W/"abc"');
    expect(head === undefined ? undefined : rateOf(head)).toStrictEqual({
      limit: 5000,
      remaining: 4490,
      resetAt: 1_798_077_812_000,
      resource: 'core',
    });
  });

  it('[GHA-02] a paged answer joins the bodies of its pages and keeps one head per page (valid)', () => {
    const first = HEAD.replace(
      '\r\n\r',
      '\r\nLink: <https://x?page=2>; rel="next", <https://x?page=2>; rel="last"\r\n\r',
    );
    const answer = answerOf(`${first}\n{"id":1}\n${HEAD}\n{"id":2}\n`, true);
    expect(answer?.heads).toHaveLength(2);
    expect(answer?.body.split('\n').filter((line) => line !== '')).toStrictEqual([
      '{"id":1}',
      '{"id":2}',
    ]);
  });

  it('[GHA-03] a body line that looks like a status line stays body when no next page is named (invalid)', () => {
    const answer = answerOf(`${HEAD}\nHTTP/2.0 304 Not Modified\n`, true);
    expect(answer?.heads).toHaveLength(1);
    expect(answer?.body).toBe('HTTP/2.0 304 Not Modified\n');
  });

  it('[GHA-04] an output with no status line, a malformed status line or a broken header gives no answer (invalid)', () => {
    expect(answerOf('{"a":1}', false)).toBeUndefined();
    expect(answerOf('HTTP/2.0 OK\n\n{}', false)).toBeUndefined();
    expect(answerOf('HTTP/2.0 200 OK\nnot a header\n\n{}', false)).toBeUndefined();
    expect(answerOf('', false)).toBeUndefined();
  });

  it('[GHA-05] a missing or unsafe ETag and missing rate headers give nothing (exceptional)', () => {
    const answer = answerOf('HTTP/2.0 200 OK\nEtag: "a\\"b"x\n\n{}', false);
    const [head] = answer?.heads ?? [];
    expect(head === undefined ? 'none' : etagOf(head)).toBeUndefined();
    expect(head === undefined ? 'none' : rateOf(head)).toBeUndefined();
    const bare = answerOf('HTTP/2.0 304 Not Modified\n', false);
    expect(bare?.heads.map((each) => each.status)).toStrictEqual([304]);
    expect(bare?.body).toBe('');
  });

  it('[GHA-06] the memory keeps at most its size, drops the least used first, and keeps nothing at size 0 (valid)', () => {
    const memory = etagMemory(2);
    memory.keep('a', { etag: '"1"', body: 'A' });
    memory.keep('b', { etag: '"2"', body: 'B' });
    expect(memory.get('a')?.body).toBe('A');
    memory.keep('c', { etag: '"3"', body: 'C' });
    expect(memory.size()).toBe(2);
    expect(memory.get('b')).toBeUndefined();
    expect(memory.get('a')?.body).toBe('A');
    memory.forget('a');
    expect(memory.get('a')).toBeUndefined();
    const none = etagMemory(0);
    none.keep('a', { etag: '"1"', body: 'A' });
    expect(none.size()).toBe(0);
  });

  it('[GHA-07] a write to an item drops the entries of that item and of no other number (valid)', () => {
    const memory = etagMemory(10);
    memory.keep('api\nrepos/o/r/issues/12', { etag: '"1"', body: 'x' });
    memory.keep('api\n--paginate\nrepos/o/r/issues/12/comments?per_page=100', {
      etag: '"2"',
      body: 'y',
    });
    memory.keep('api\nrepos/o/r/issues/123', { etag: '"3"', body: 'z' });
    memory.keep('api\nrepos/o/r/pulls/12', { etag: '"4"', body: 'w' });
    expect(memory.dropItem(12)).toBe(3);
    expect(memory.size()).toBe(1);
    expect(mentions('api\nrepos/o/r/issues/123', 12)).toBe(false);
    expect(mentions('api\nrepos/o/r/issues/12?x', 12)).toBe(true);
  });
});

describe('gh answer rate resource: unit tests generated from this BDD description: Given the rate limit headers of one answer, When the adapter reads the rate, Then the resource is the value of X-RateLimit-Resource as GitHub sent it, and an answer with no resource header has no resource, so that the pace can tell the bucket by the call and never takes it for core by default', () => {
  it('[GHRA-01] a graphql resource header is kept as graphql (valid)', () => {
    const [head] =
      answerOf(`${HEAD.replace('Resource: core', 'Resource: graphql')}\n{}`, false)?.heads ?? [];
    expect(head === undefined ? undefined : rateOf(head)?.resource).toBe('graphql');
  });

  it('[GHRA-02] an answer with no resource header has no resource, not core (exceptional)', () => {
    const bare = HEAD.split('\n')
      .filter((line) => !line.startsWith('X-Ratelimit-Resource'))
      .join('\n');
    const [head] = answerOf(`${bare}\n{}`, false)?.heads ?? [];
    expect(head === undefined ? 'none' : rateOf(head)).toStrictEqual({
      limit: 5000,
      remaining: 4490,
      resetAt: 1_798_077_812_000,
      resource: undefined,
    });
  });
});
