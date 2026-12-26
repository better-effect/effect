import { describe, expect, it } from '@rstest/core';
import { err, ok, run } from '@better-effect/kernel';
import { ExecError } from '@better-effect/zf-model';
import type { Exec, ExecOutput } from '@better-effect/zf-ports';
import { ghCounter } from '../src/gh-count.ts';
import { apiCallOf, ghKindOf } from '../src/gh-kind.ts';

const API = 'repos/octo/repo';

function answering(output: ExecOutput): Exec {
  return () => async () => Promise.resolve(ok(output));
}

describe('gh call kinds: unit tests generated from this BDD description: Given the arguments of one gh call, When the counter files the call, Then it gets a short stable key of its shape with no number, no name and no body text, the tally of a tick holds the count per key and the count of 304 answers, and the tally starts again after each read, and the comments of the whole repository and the query of the change feed have their own keys (GHK-07)', () => {
  it('[GHK-01] an issue read, its comments, a pull, the refs and a graphql query get their own short keys (valid)', () => {
    expect(ghKindOf(['api', `${API}/issues/12`])).toBe('issues.get');
    expect(
      ghKindOf(['api', '--paginate', `${API}/issues/12/comments?per_page=100`, '--jq', '.[]']),
    ).toBe('issues.comments');
    expect(ghKindOf(['api', `${API}/pulls/7`, '--jq', '.head.sha'])).toBe('pulls.get');
    expect(
      ghKindOf(['api', `${API}/git/refs`, '-f', 'ref=refs/heads/claim/x', '-f', 'sha=abc']),
    ).toBe('git.refs.post');
    expect(ghKindOf(['api', 'graphql', '-f', 'query=q'])).toBe('graphql');
    const kindOf = (query: string): string => ghKindOf(['api', 'graphql', '-f', `query=${query}`]);
    expect(kindOf('query{repository{i1:issueOrPullRequest(number:1){number}}}')).toBe(
      'graphql.items',
    );
    expect(kindOf('query{repository{pullRequest(number:1){number}}}')).toBe('graphql.pull');
    expect(kindOf('query{repository{pullRequests(first:25){nodes{number}}}}')).toBe(
      'graphql.heads',
    );
    expect(kindOf('mutation{updateIssueComment(input:{}){x}}')).toBe('graphql.edit');
    expect(kindOf('mutation{resolveReviewThread(input:{}){x}}')).toBe('graphql.write');
    expect(ghKindOf(['api', 'graphql', '--input', 'f'])).toBe('graphql.edit');
    expect(ghKindOf(['issue', 'list', '-R', 'octo/repo'])).toBe('issue.list');
    expect(ghKindOf(['api', API, '--jq', '.permissions.push'])).toBe('repo');
    expect(ghKindOf(['api', 'user', '--jq', '.login'])).toBe('user');
  });

  it('[GHK-02] the method comes from -X, or from a field flag, and the conditional flags change no key (valid)', () => {
    expect(ghKindOf(['api', '-X', 'PATCH', `${API}/issues/comments/99`, '-F', 'body=@f'])).toBe(
      'issues.comments.patch',
    );
    expect(ghKindOf(['api', `${API}/issues/3/comments`, '-F', 'body=@f'])).toBe(
      'issues.comments.post',
    );
    expect(ghKindOf(['api', '-i', '-H', 'If-None-Match: "x"', `${API}/issues/3`])).toBe(
      'issues.get',
    );
    expect(apiCallOf(['api', '--method', 'delete', `${API}/git/refs/heads/claim/a`])).toStrictEqual(
      {
        path: `${API}/git/refs/heads/claim/a`,
        method: 'DELETE',
        paged: false,
      },
    );
  });

  it('[GHK-03] a label name, a sha or an encoded part ends the key, so no name enters the event (invalid)', () => {
    expect(ghKindOf(['api', '-X', 'DELETE', `${API}/issues/5/labels/kind%3Abug`])).toBe(
      'issues.labels.delete',
    );
    expect(ghKindOf(['api', `${API}/commits/${'a1'.repeat(20)}/check-runs`])).toBe('commits');
    expect(ghKindOf(['api', `${API}/git/refs/heads/claim/secret-name`])).toBe('git.refs');
  });

  it('[GHK-04] a call with no path or no subcommand still gets a key and never throws (exceptional)', () => {
    expect(ghKindOf([])).toBe('gh');
    expect(ghKindOf(['api', '--jq'])).toBe('api');
    expect(apiCallOf(['api', '-i'])).toBeUndefined();
    expect(ghKindOf(['auth', '--hostname'])).toBe('auth');
  });

  it('[GHK-05] the tally counts each key and each 304 answer, and starts again after each read (valid)', async () => {
    const counter = ghCounter();
    const notModified = counter.wrap(
      answering({ code: 1, stdout: 'HTTP/2.0 304 Not Modified\r\n\r\n', stderr: '' }),
    );
    const fine = counter.wrap(answering({ code: 0, stdout: '{}', stderr: '' }));
    await run(notModified({ command: 'gh', args: ['api', '-i', `${API}/issues/1`], timeout: 1 }));
    await run(fine({ command: 'gh', args: ['api', `${API}/issues/2`], timeout: 1 }));
    await run(fine({ command: 'gh', args: ['issue', 'list'], timeout: 1 }));
    await run(fine({ command: 'git', args: ['status'], timeout: 1 }));
    expect(counter.calls()).toBe(3);
    expect(counter.tally()).toStrictEqual({
      kinds: { 'issues.get': 2, 'issue.list': 1 },
      notModified: 1,
      notModifiedKinds: { 'issues.get': 1 },
    });
    expect(counter.tally()).toStrictEqual({ kinds: {}, notModified: 0 });
  });

  it('[GHK-06] a failed exec is still counted once and its error reaches the caller unchanged (exceptional)', async () => {
    const counter = ghCounter();
    const failure = new ExecError({ message: 'gone', command: ['gh'], reason: 'failed' });
    const broken = counter.wrap(() => async () => Promise.resolve(err(failure)));
    const result = await run(
      broken({ command: 'gh', args: ['api', `${API}/pulls/3`], timeout: 1 }),
    );
    expect(result.kind).toBe('failure');
    expect(counter.tally()).toStrictEqual({ kinds: { 'pulls.get': 1 }, notModified: 0 });
  });

  it('[GHK-07] the comments of the whole repository and the query of the change feed have keys of their own, and a new comment or a list of pulls keeps its old key (valid, invalid)', () => {
    expect(ghKindOf(['api', `${API}/issues/comments?sort=created&per_page=100`])).toBe(
      'issues.comments.all',
    );
    expect(ghKindOf(['api', `${API}/issues/comments`])).toBe('issues.comments.all');
    expect(ghKindOf(['api', `${API}/issues/7/comments?per_page=100`])).toBe('issues.comments');
    expect(ghKindOf(['api', '-X', 'PATCH', `${API}/issues/comments/9`, '-f', 'body=x'])).toBe(
      'issues.comments.patch',
    );
    const feed =
      'query{repository{issues(first:100,orderBy:{field:UPDATED_AT}){nodes{number}}pullRequests(first:50){nodes{number}}}}';
    expect(ghKindOf(['api', 'graphql', '-f', `query=${feed}`])).toBe('graphql.changes');
  });
});
