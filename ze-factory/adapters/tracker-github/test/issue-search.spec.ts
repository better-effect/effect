import { describe, expect, it } from '@rstest/core';
import { err, ok } from '@better-effect/kernel';
import { NO_TRUSTED_LOGINS } from '@better-effect/tools-pick';
import { TrackerError } from '@better-effect/zf-model';
import { githubIssues } from '../src/index.ts';
import type { GhRun } from '../src/index.ts';
import { SEARCH_FILTER, SEARCH_QUERY, searchTextOf, toFoundRef } from '../src/issue-search.ts';

const REPOSITORY = 'octo/repo';

interface Seen {
  readonly args: readonly string[];
  readonly write: boolean;
}

function scripted(stdout: string): { readonly run: GhRun; readonly seen: Seen[] } {
  const seen: Seen[] = [];
  const run: GhRun = (args, options) => {
    seen.push({ args, write: options.write });
    return async () => Promise.resolve(ok(stdout));
  };
  return { run, seen };
}

function failing(message: string): GhRun {
  return () => async () =>
    Promise.resolve(
      err(new TrackerError({ message, class: 'unrecognized', status: 422, write: false })),
    );
}

const issues = (run: GhRun) =>
  githubIssues({ run, repository: REPOSITORY, trust: NO_TRUSTED_LOGINS });

const lines = (rows: readonly unknown[]): string =>
  rows.map((row) => JSON.stringify(row)).join('\n');

function fieldOf(args: readonly string[], name: string): string | undefined {
  return args.find((arg) => arg.startsWith(`${name}=`))?.slice(name.length + 1);
}

describe('the search of issues and pull requests: unit tests generated from this BDD description: Given the issue module on a scripted gh runner, When a session asks for a search with issue words, with pull request words or with none, Then one GraphQL search call that accepts each of them is sent for the own repository, the rows are decoded with the kind, the merged state and the branches of a PR, and a query that cannot be served fails with its reason', () => {
  it('[GHSR-01] a query with is:pr is:merged head:issue-391 goes to the GraphQL search, not to gh issue list, and the merged PR is decoded (valid, regression)', async () => {
    const { run, seen } = scripted(
      lines([
        {
          kind: 'pr',
          number: 400,
          title: 'the fix',
          state: 'merged',
          labels: ['stage:green'],
          merged: true,
          draft: false,
          head: 'issue-391',
          base: 'main',
        },
      ]),
    );
    const found = await issues(run).search('is:pr is:merged head:issue-391')({});
    expect(found).toStrictEqual({
      kind: 'ok',
      value: [
        {
          number: 400,
          title: 'the fix',
          state: 'merged',
          labels: ['stage:green'],
          kind: 'pr',
          merged: true,
          draft: false,
          head: 'issue-391',
          base: 'main',
        },
      ],
    });
    expect(seen).toHaveLength(1);
    const args = seen[0]?.args ?? [];
    expect(args.slice(0, 2)).toStrictEqual(['api', 'graphql']);
    expect(args).not.toContain('issue');
    expect(seen[0]?.write).toBe(false);
    expect(fieldOf(args, 'query')).toBe(SEARCH_QUERY);
    expect(fieldOf(args, 'q')).toBe('repo:octo/repo is:pr is:merged head:issue-391 in:title,body');
    expect(fieldOf(args, 'n')).toBe('20');
    expect(args.at(-1)).toBe(SEARCH_FILTER);
  });

  it('[GHSR-02] a plain issue query still finds open items by the title and the body, and an issue row keeps number, title, state and labels (valid)', async () => {
    const { run, seen } = scripted(
      lines([
        {
          kind: 'issue',
          number: 7,
          title: 'flaky gate',
          state: 'open',
          labels: ['kind:bug'],
          merged: null,
          draft: null,
          head: null,
          base: null,
        },
      ]),
    );
    const found = await issues(run).search('flaky gate')({});
    expect(found).toStrictEqual({
      kind: 'ok',
      value: [
        { number: 7, title: 'flaky gate', state: 'open', labels: ['kind:bug'], kind: 'issue' },
      ],
    });
    expect(fieldOf(seen[0]?.args ?? [], 'q')).toBe(
      'repo:octo/repo flaky gate is:open in:title,body',
    );
  });

  it('[GHSR-03] a query with no kind word gives issues and PRs in one answer, and an empty answer is an empty list (valid)', async () => {
    const mixed = scripted(
      lines([
        { kind: 'issue', number: 7, title: 'a', state: 'open', labels: [] },
        {
          kind: 'pr',
          number: 9,
          title: 'b',
          state: 'open',
          labels: [],
          merged: false,
          draft: true,
        },
      ]),
    );
    const found = await issues(mixed.run).search('director')({});
    expect(found.kind === 'ok' ? found.value : []).toStrictEqual([
      { number: 7, title: 'a', state: 'open', labels: [], kind: 'issue' },
      { number: 9, title: 'b', state: 'open', labels: [], kind: 'pr', merged: false, draft: true },
    ]);
    const none = scripted('');
    expect(await issues(none.run).search('nothing here')({})).toStrictEqual({
      kind: 'ok',
      value: [],
    });
  });

  it('[GHSR-04] the defaults: is:open only with no state word and no PR word, in:title,body only with no in: word, and words inside a quoted phrase are no qualifiers (valid)', () => {
    const text = (query: string): string => {
      const made = searchTextOf(REPOSITORY, query);
      return made.kind === 'query' ? made.text : `refused: ${made.reason}`;
    };
    expect(text('is:pr head:issue-391')).toBe('repo:octo/repo is:pr head:issue-391 in:title,body');
    expect(text('is:pull-request x')).toBe('repo:octo/repo is:pull-request x in:title,body');
    expect(text('is:issue is:closed x')).toBe('repo:octo/repo is:issue is:closed x in:title,body');
    expect(text('x state:closed in:comments')).toBe('repo:octo/repo x state:closed in:comments');
    expect(text('"Q12" in:title is:open')).toBe('repo:octo/repo "Q12" in:title is:open');
    expect(text('"Q12" in:title is:open is:issue')).toBe(
      'repo:octo/repo "Q12" in:title is:open is:issue',
    );
    expect(text('label:kind:bug x')).toBe('repo:octo/repo label:kind:bug x is:open in:title,body');
    expect(text('"is:closed in:body" y')).toBe(
      'repo:octo/repo "is:closed in:body" y is:open in:title,body',
    );
    expect(text('IS:PR IS:MERGED')).toBe('repo:octo/repo IS:PR IS:MERGED in:title,body');
  });

  it('[GHSR-05] a query that names another repository, owner or no word is refused with its reason and no gh call (invalid)', async () => {
    const { run, seen } = scripted('');
    const other = await issues(run).search('repo:evil/other is:pr')({});
    expect(other.kind === 'failure' ? other.error.message : other.kind).toBe(
      'search refused: the search reads only octo/repo: send the query without `repo:evil/other`',
    );
    const owner = await issues(run).search('x -org:octo')({});
    expect(owner.kind === 'failure' ? owner.error.message : owner.kind).toContain('`-org:octo`');
    const empty = await issues(run).search('   ')({});
    expect(empty.kind === 'failure' ? empty.error.message : empty.kind).toBe(
      'search refused: the query is empty',
    );
    expect(empty.kind === 'failure' ? empty.error.write : true).toBe(false);
    expect(seen).toStrictEqual([]);
  });

  it('[GHSR-06] a search that the tracker refuses reaches the caller with the text of the tracker, and a row with no number or no state is unreadable (exceptional)', async () => {
    const reason = 'gh api graphql: The search is longer than 256 characters';
    const failed = await issues(failing(reason)).search('is:pr x')({});
    expect(failed.kind === 'failure' ? failed.error.message : failed.kind).toBe(reason);
    const bad = await issues(scripted('{"title":"x"}').run).search('x')({});
    expect(bad.kind === 'failure' ? bad.error.message : bad.kind).toBe(
      'unreadable gh output: search',
    );
    expect(toFoundRef({ number: 1, title: 't' })).toBeUndefined();
    expect(toFoundRef('x')).toBeUndefined();
  });

  it('[GHSR-07] the GraphQL text asks both kinds with the merged flag and the branches of a PR, and the filter lowers the state and names the kind (valid)', () => {
    expect(SEARCH_QUERY).toContain('search(query:$q,type:ISSUE,first:$n)');
    expect(SEARCH_QUERY).toContain('... on Issue{number title state');
    expect(SEARCH_QUERY).toContain(
      '... on PullRequest{number title state isDraft merged headRefName baseRefName',
    );
    expect(SEARCH_FILTER).toContain('if .__typename == "PullRequest" then "pr" else "issue" end');
    expect(SEARCH_FILTER).toContain('state: (.state | ascii_downcase)');
    expect(SEARCH_FILTER).toContain('head: .headRefName');
  });
});
