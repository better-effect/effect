import { describe, expect, it } from '@rstest/core';
import { BLOCKER_ROWS, DEPENDENCY_ROWS, EVENT_ROWS, projectOf } from '../src/gh-project.ts';
import { requestOf } from '../src/gh-request.ts';

function shown(filter: string | undefined, value: unknown): string | undefined {
  return projectOf(filter)?.(typeof value === 'string' ? value : JSON.stringify(value));
}

describe('the filters and the requests of the client in the process: unit tests generated from this BDD description: Given the jq filters and the arguments that the adapter gives to gh, When the client reads them, Then a path, a row filter, the blocker filter and the event filter give the lines of gh, no filter keeps the body, a filter or an argument that the client does not know gives nothing so that gh does the call, and an odd body gives nothing', () => {
  it('[GHJ-01] a path gives the raw text, the number or the object on one line (valid)', () => {
    expect(shown('.login', { login: 'octo' })).toBe('octo\n');
    expect(shown('.permissions.push', { permissions: { push: true } })).toBe('true\n');
    expect(shown('.head', { head: { a: 'x' } })).toBe('{"a":"x"}\n');
    expect(shown(undefined, '{"a": 1}')).toBe('{"a": 1}');
  });

  it('[GHJ-02] a row filter gives one line for each row, also below a key (valid)', () => {
    expect(shown('.[]', [{ a: 1 }, 2])).toBe('{"a":1}\n2\n');
    expect(shown('.[]', [])).toBe('');
    expect(shown('.check_runs[]', { check_runs: ['x'] })).toBe('x\n');
  });

  it('[GHJ-03] the blocker filter keeps the number, the state and the label names (valid)', () => {
    const row = { number: 5, state: 'open', labels: [{ name: 'a', color: 'x' }], title: 't' };
    expect(JSON.parse(shown(DEPENDENCY_ROWS, [row]) ?? '')).toStrictEqual({
      number: 5,
      state: 'open',
      labels: ['a'],
    });
    expect(shown(DEPENDENCY_ROWS, [{ number: 5, labels: [{}] }])).toBeUndefined();
    expect(shown(DEPENDENCY_ROWS, [7])).toBeUndefined();
  });

  it('[GHJ-04] a missing key gives an empty line as gh does, and a path through a text gives nothing (invalid)', () => {
    expect(shown('.a.b', {})).toBe('\n');
    expect(shown('.a.b', { a: 'text' })).toBeUndefined();
    expect(shown('.[]', { a: 1 })).toBeUndefined();
    expect(shown('.a', 'not json')).toBeUndefined();
    expect(projectOf('.[] | select(.a)')).toBeUndefined();
  });

  it('[GHJ-06] the event filter keeps the id, the kind and the number, an event with no issue has the number null, and an odd row gives nothing (valid, invalid, exceptional)', () => {
    const row = { id: 1, event: 'labeled', issue: { number: 5, body: 'long' }, actor: {} };
    expect(shown(EVENT_ROWS, [row, { id: 2, event: 'x', issue: null }])).toBe(
      '{"event":"labeled","id":1,"number":5}\n{"event":"x","id":2,"number":null}\n',
    );
    expect(shown(EVENT_ROWS, [7])).toBeUndefined();
    expect(shown(EVENT_ROWS, { message: 'no list' })).toBeUndefined();
  });

  it('[GHJ-07] the comment filter keeps the id and the address, and a list or an odd body gives nothing (valid, invalid)', () => {
    const project = projectOf('{id, url: .html_url}');
    expect(project?.('{"id":9,"html_url":"https://x.test/9","body":"b"}')).toBe(
      '{"id":9,"url":"https://x.test/9"}\n',
    );
    expect(project?.('[1]')).toBeUndefined();
    expect(project?.('not json')).toBeUndefined();
  });

  it('[GHJ-05] an argument that the client does not know gives no request (exceptional)', () => {
    const refused: readonly (readonly string[])[] = [
      [],
      ['issue', 'list'],
      ['api'],
      ['api', 'a', 'b'],
      ['api', '--cache', '1h', 'a'],
      ['api', '-H', 'Accept: x', 'a'],
      ['api', 'a', '--jq'],
      ['api', 'graphql'],
      ['api', 'graphql', '-F', 'query=@file'],
      ['api', 'graphql', '-f', 'a[]=1', '-f', 'query=q'],
      ['api', 'repos/{owner}/{repo}'],
    ];
    for (const args of refused) expect(requestOf(args)).toBeUndefined();
    expect(requestOf(['api', 'user'])?.url).toBe('https://api.github.com/user');
  });
});

it('[GHJ-08] blocker projection preserves a close time and accepts an open dependency', () => {
  const closed_at = '2026-12-29T04:05:06Z';
  const blocker = { number: 5, labels: [{ name: 'a' }], state: 'closed', closed_at };
  expect(JSON.parse(shown(BLOCKER_ROWS, [blocker]) ?? '')).toEqual({
    number: 5,
    labels: ['a'],
    state: 'closed',
    closedAt: closed_at,
  });
  expect(
    JSON.parse(shown(BLOCKER_ROWS, [{ ...blocker, state: 'open', closed_at: null }]) ?? ''),
  ).toMatchObject({ closedAt: null });
  expect(shown(BLOCKER_ROWS, [{ ...blocker, labels: [{}] }])).toBeUndefined();
});
