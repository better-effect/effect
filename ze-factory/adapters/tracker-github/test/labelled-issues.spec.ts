import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import { trackerPort } from '../src/index.ts';

const SINCE = '2026-12-26T00:00:00Z';

const row = (number: number, over: object = {}) => ({
  number,
  title: `Issue ${String(number)}`,
  body: 'text',
  state: 'open',
  closed_at: null,
  labels: ['priority:P0'],
  user: { login: 'octo' },
  author_association: 'MEMBER',
  pull_request: false,
  ...over,
});

const closed = (number: number, at: string) => row(number, { state: 'closed', closed_at: at });

function portOf(open: readonly object[], shut: readonly object[], fails = false) {
  const seen: string[] = [];
  const port = trackerPort({
    repository: 'octo/repo',
    trustedLogins: [],
    actsFor: { 'runner-app[bot]': 'octo' },
    command: ['gh'],
    remoteRefs: () => async () => Promise.resolve(ok([])),
    bodyFolder: '/bodies',
    exec: ({ args }) => {
      const line = args.join(' ');
      seen.push(line);
      const isClosed = line.includes('state=closed');
      const stdout = (isClosed ? shut : open).map((each) => `${JSON.stringify(each)}\n`).join('');
      const broken = isClosed && fails;
      return async () =>
        Promise.resolve(
          ok({ code: broken ? 1 : 0, stdout, stderr: broken ? 'gh: broke (HTTP 502)' : '' }),
        );
    },
  });
  return { port, seen };
}

const listed = async (port: ReturnType<typeof portOf>['port']) => {
  const done = await port.issuesWithLabel('priority:P0', SINCE)({});
  return done.kind === 'ok' ? done.value : [];
};

describe('issues with a label: unit tests generated from this BDD description: Given an in-memory gh that answers the open and the closed list, When the adapter reads a label, Then each open issue and each issue that closed since the time comes with its body, closing time and trust', () => {
  it('[ADTG-5264-6] open and closed rows decode with body, closing time and trust (valid)', async () => {
    const { port, seen } = portOf([row(1)], [closed(2, '2026-12-27T00:00:00Z')]);
    expect(await listed(port)).toStrictEqual([
      {
        number: 1,
        title: 'Issue 1',
        body: 'text',
        labels: ['priority:P0'],
        open: true,
        trusted: true,
      },
      {
        number: 2,
        title: 'Issue 2',
        body: 'text',
        labels: ['priority:P0'],
        open: false,
        closedAt: '2026-12-27T00:00:00Z',
        trusted: true,
      },
    ]);
    expect(seen.map((line) => line.includes('--paginate'))).toStrictEqual([true, true]);
    const path = 'repos/octo/repo/issues\\?labels=priority(?::|%3A)P0';
    expect(seen[0]).toMatch(new RegExp(`${path}&state=open&per_page=100( |$)`, 'u'));
    expect(seen[1]).toMatch(
      new RegExp(
        `${path}&state=closed&since=2026-12-26T00(?::|%3A)00(?::|%3A)00Z&per_page=100( |$)`,
        'u',
      ),
    );
  });

  it('[ADTG-5264-7] a closed row that only changed since the time, and a pull request, are left out (invalid)', async () => {
    const { port } = portOf([row(1, { pull_request: true })], [closed(2, '2026-12-25T00:00:00Z')]);
    expect(await listed(port)).toStrictEqual([]);
  });

  it('[ADTG-5264-8] a stranger is not trusted, and a member and the bot of actsFor are (invalid and valid)', async () => {
    const stranger = row(1, { user: { login: 'eve' }, author_association: 'NONE' });
    const bot = row(3, { user: { login: 'runner-app[bot]' }, author_association: 'NONE' });
    const { port } = portOf([stranger, row(2), bot], []);
    expect((await listed(port)).map(({ trusted }) => trusted)).toStrictEqual([false, true, true]);
  });

  it('[ADTG-5264-9] a failed second call fails the whole read (exceptional)', async () => {
    const done = await portOf([row(1)], [], true).port.issuesWithLabel('priority:P0', SINCE)({});
    expect(done.kind === 'failure' ? done.error.class : done.kind).toBe('outage');
  });
});
