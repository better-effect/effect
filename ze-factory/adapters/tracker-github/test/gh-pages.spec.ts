import { describe, expect, it } from '@rstest/core';
import { ok, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import { githubIssues } from '../src/github-issues.ts';
import { githubPullRequests } from '../src/github-pull-requests.ts';
import { COMMENT_PAGE, pagePath } from '../src/gh-tools.ts';
import type { GhContext, GhRunOptions } from '../src/gh-tools.ts';

interface Sent {
  readonly args: readonly string[];
  readonly options: GhRunOptions;
}

function commentLine(id: number): string {
  return JSON.stringify({
    id,
    html_url: `https://example.test/c/${String(id)}`,
    user: { login: 'octo' },
    author_association: 'OWNER',
    created_at: '2026-12-18T09:00:00Z',
    updated_at: '2026-12-18T09:00:00Z',
    body: `note ${String(id)}`,
  });
}

function linesOf(from: number, count: number): string {
  return Array.from({ length: count }, (_, index) => `${commentLine(from + index)}\n`).join('');
}

function contextOf(answer: (args: readonly string[]) => string | undefined): {
  readonly context: GhContext;
  readonly sent: Sent[];
} {
  const sent: Sent[] = [];
  const context: GhContext = {
    repository: 'o/r',
    trust: { trustedLogins: [] },
    run: (args, options) => {
      sent.push({ args, options });
      const text = answer(args);
      return async () =>
        Promise.resolve(
          text === undefined
            ? {
                kind: 'failure' as const,
                error: new TrackerError({
                  message: 'down',
                  class: 'outage',
                  status: 502,
                  write: false,
                }),
              }
            : ok(text),
        );
    },
  };
  return { context, sent };
}

async function value<A>(operation: Op<A, TrackerError>): Promise<A> {
  const result = await operation({});
  return result.kind === 'ok' ? result.value : panic(result);
}

function pathsOf(sent: readonly Sent[]): readonly string[] {
  return sent.map((each) => each.args.find((arg) => arg.startsWith('repos/')) ?? '');
}

describe('the pages of a comments read: unit tests generated from this BDD description: Given an item with comments on one or more pages, When the adapter reads its comments, Then it reads page by page with no --paginate, so each page is its own conditional read with its own ETag, it stops at the first page that is not full, a failed page fails the read, and the dependencies and the paged pull reads name a page size so that a single page is kept', () => {
  it('[ETW-01] a list that fits one page is one plain read with no --paginate (valid)', async () => {
    const { context, sent } = contextOf(() => linesOf(1, 3));
    const comments = await value(githubIssues(context).comments(12));
    expect(comments.map((each) => each.id)).toStrictEqual([1, 2, 3]);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.args).toStrictEqual([
      'api',
      'repos/o/r/issues/12/comments?per_page=100',
      '--jq',
      '.[]',
    ]);
    expect(sent[0]?.options).toStrictEqual({ write: false });
  });

  it('[ETW-02] a full page reads the next page, and the reads stop at the first page that is not full (valid)', async () => {
    const { context, sent } = contextOf((args) =>
      args.some((arg) => arg.endsWith('&page=2')) ? linesOf(101, 2) : linesOf(1, COMMENT_PAGE),
    );
    const comments = await value(githubIssues(context).comments(12));
    expect(comments).toHaveLength(COMMENT_PAGE + 2);
    expect(pathsOf(sent)).toStrictEqual([
      'repos/o/r/issues/12/comments?per_page=100',
      'repos/o/r/issues/12/comments?per_page=100&page=2',
    ]);
  });

  it('[ETW-03] a failed second page fails the whole read (invalid)', async () => {
    const { context } = contextOf((args) =>
      args.some((arg) => arg.endsWith('&page=2')) ? undefined : linesOf(1, COMMENT_PAGE),
    );
    const result = await githubIssues(context).comments(12)({});
    expect(result.kind === 'failure' ? result.error.class : result.kind).toBe('outage');
  });

  it('[ETW-04] a since read keeps its stepped time on every page, and the page path of page one is the path itself (exceptional)', async () => {
    const { context, sent } = contextOf(() => '');
    await value(githubIssues(context).comments(12, '2026-12-18T09:07:00Z'));
    expect(pathsOf(sent)).toStrictEqual([
      'repos/o/r/issues/12/comments?since=2026-12-18T09:05:00Z&per_page=100',
    ]);
    expect(pagePath('p?x=1', 1)).toBe('p?x=1');
    expect(pagePath('p?x=1', 3)).toBe('p?x=1&page=3');
  });

  it('[ETW-05] the dependencies and the paged pull reads name a page size, so a single page is kept (valid)', async () => {
    const pull = JSON.stringify({
      number: 9,
      head: { ref: 'issue-9', sha: 'abc', repo: { full_name: 'o/r' } },
      base: { ref: 'main' },
      user: { login: 'octo' },
      author_association: 'OWNER',
    });
    const { context, sent } = contextOf((args) => (args.includes('repos/o/r/pulls/9') ? pull : ''));
    await value(githubIssues(context).dependencies(12));
    await githubPullRequests(context).pull(9)({});
    const paged = sent.filter((each) => each.args.includes('--paginate'));
    expect(paged.length).toBeGreaterThanOrEqual(5);
    for (const each of paged) {
      expect(each.options.pageRows).toBe(COMMENT_PAGE);
      expect(each.args.some((arg) => arg.includes('per_page=100'))).toBe(true);
    }
  });
});

it('reads dependents using the reverse dependency endpoint, preserving open and closed states', async () => {
  const { context, sent } = contextOf(
    () => '{"number":17,"state":"closed","labels":[]}\n{"number":18,"state":"open","labels":[]}',
  );
  const found = await value(githubIssues(context).dependents(12));
  expect(pathsOf(sent)).toEqual(['repos/o/r/issues/12/dependencies/blocking?per_page=100']);
  expect(found).toEqual([
    { number: 17, open: false, labels: [] },
    { number: 18, open: true, labels: [] },
  ]);
});

describe('review history feed', () => {
  it('queries by edit time across pages and preserves the comment identity', async () => {
    const { context, sent } = contextOf(() => linesOf(7, 2));
    const rows = await value(githubIssues(context).changedComments('2026-12-18T08:00:00Z'));
    expect(rows.map((row) => row.id)).toEqual([7, 8]);
    expect(pathsOf(sent)).toEqual([
      'repos/o/r/issues/comments?sort=updated&direction=desc&since=2026-12-18T08%3A00%3A00Z&per_page=100',
    ]);
    expect(sent[0]?.args).toContain('--paginate');
  });
});

it('distinguishes a missing parent from an existing epic without moving the issue', async () => {
  for (const parent of [null, { number: 5259 }]) {
    const { context } = contextOf(() => JSON.stringify({ number: 6010, parent }));
    expect(await value(githubIssues(context).parentIssue(6010))).toBe(parent?.number ?? null);
  }
});
