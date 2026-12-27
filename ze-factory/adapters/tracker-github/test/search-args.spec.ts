import { describe, expect, it } from '@rstest/core';
import { ok, run } from '@better-effect/kernel';
import { githubIssues } from '../src/github-issues.ts';
import { searchArgsOf } from '../src/search-args.ts';

const kindOf = (query: string): string => {
  const args = searchArgsOf('o/r', query);
  return `${args[0] ?? ''} ${args[args.indexOf('--state') + 1] ?? ''}`;
};

describe('the search request: unit tests generated from this BDD description: Given the search words of a session, When the runner asks GitHub, Then words that only a pull request has list the pull requests in every state (SRQ-01), other words list the open issues as before and a state word lists the issues in every state so the word decides (SRQ-02), a word inside quotes is text and changes nothing (SRQ-03), and the rows of a merged pull request reach the caller (SRQ-04)', () => {
  it('[SRQ-01] words of a pull request list the pull requests in every state (valid)', () => {
    for (const query of ['is:pr head:issue-391', 'head:issue-391', 'type:pr fix', 'x is:merged']) {
      expect(kindOf(query)).toBe('pr all');
    }
    expect(searchArgsOf('o/r', 'is:pr head:issue-391')).toStrictEqual([
      'pr',
      'list',
      '-R',
      'o/r',
      '--state',
      'all',
      '--search',
      'is:pr head:issue-391 in:title,body',
      '--limit',
      '20',
      '--json',
      'number,title,state,labels',
      '--jq',
      '.[]',
    ]);
  });

  it('[SRQ-02] other words list the open issues, and a state word leaves the state to the query (valid)', () => {
    expect(kindOf('flaky gate')).toBe('issue open');
    expect(kindOf('is:issue label:kind:bug')).toBe('issue open');
    expect(kindOf('is:closed flaky gate')).toBe('issue all');
    expect(kindOf('gate is:open')).toBe('issue all');
  });

  it('[SRQ-03] a pull request word inside quotes or inside another word is text (invalid)', () => {
    expect(kindOf('"needs is:pr here"')).toBe('issue open');
    expect(kindOf('overhead:x this:pr')).toBe('issue open');
    expect(kindOf('')).toBe('issue open');
  });

  it('[SRQ-04] the row of a merged pull request reaches the caller, and an odd row is left to the decoder (valid, exceptional)', async () => {
    const answers = [
      '{"number":7,"title":"t","state":"MERGED","labels":[{"name":"a"}]}',
      '{"title":"no number"}',
    ];
    const issues = githubIssues({
      run: () => async () => Promise.resolve(ok(answers.shift() ?? '')),
      repository: 'o/r',
      trust: { trustedLogins: [] },
    });
    expect(await run(issues.search('is:pr head:issue-7'))).toStrictEqual({
      kind: 'ok',
      value: [{ number: 7, title: 't', state: 'MERGED', labels: ['a'] }],
    });
    expect((await run(issues.search('is:pr'))).kind).toBe('failure');
  });
});
