import { describe, expect, it } from '@rstest/core';
import { err, ok, run } from '@better-effect/kernel';
import { ExecError } from '@better-effect/zf-model';
import type { Exec, ExecOutput } from '@better-effect/zf-ports';
import { ghCounter, purposeCountOf } from '../src/gh-count.ts';
import { apiCallOf, ghKindOf, ghPurposeOf } from '../src/gh-kind.ts';

const API = 'repos/octo/repo';

function answering(output: ExecOutput): Exec {
  return () => async () => Promise.resolve(ok(output));
}

describe('gh call kinds: unit tests generated from this BDD description: Given the arguments of one gh call, When the counter files the call, Then it gets a short stable key of its shape with no number, no name and no body text, the tally of a tick holds the count per key and the count of 304 answers, and the tally starts again after each read', () => {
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
      purposes: {},
    });
    expect(counter.tally()).toStrictEqual({ kinds: {}, notModified: 0, purposes: {} });
  });

  it('[GHK-06] a failed exec is still counted once and its error reaches the caller unchanged (exceptional)', async () => {
    const counter = ghCounter();
    const failure = new ExecError({ message: 'gone', command: ['gh'], reason: 'failed' });
    const broken = counter.wrap(() => async () => Promise.resolve(err(failure)));
    const result = await run(
      broken({ command: 'gh', args: ['api', `${API}/pulls/3`], timeout: 1 }),
    );
    expect(result.kind).toBe('failure');
    expect(counter.tally()).toStrictEqual({
      kinds: { 'pulls.get': 1 },
      notModified: 0,
      purposes: {},
    });
  });

  it('[GHK-07] a call with no named purpose gets one from its shape: a probe, a claim walk, a beat, a snapshot, and other for the rest (valid, invalid)', () => {
    expect(ghPurposeOf(['api', 'rate_limit', '--jq', '.x'])).toBe('probe');
    expect(ghPurposeOf(['api', 'user', '--jq', '.login'])).toBe('probe');
    expect(ghPurposeOf(['api', API, '--jq', '.permissions.push'])).toBe('probe');
    expect(ghPurposeOf(['api', `${API}/git/refs`, '-f', 'ref=r', '-f', 'sha=s'])).toBe(
      'claim-walk',
    );
    expect(ghPurposeOf(['api', '-X', 'DELETE', `${API}/git/refs/heads/claim/a`])).toBe(
      'claim-walk',
    );
    expect(ghPurposeOf(['api', '-X', 'PATCH', `${API}/issues/comments/99`, '-F', 'body=@f'])).toBe(
      'beat',
    );
    expect(ghPurposeOf(['api', `${API}/issues/12`])).toBe('snapshot');
    expect(ghPurposeOf(['api', `${API}/issues/12/comments?per_page=100`])).toBe('snapshot');
    expect(ghPurposeOf(['api', 'graphql', '-f', 'query=query($n:Int!){x}'])).toBe('snapshot');
    expect(ghPurposeOf(['api', 'graphql', '-f', 'query=mutation($id:ID!){x}'])).toBe('other');
    expect(ghPurposeOf(['api', `${API}/issues/3/comments`, '-F', 'body=@f'])).toBe('other');
    expect(ghPurposeOf(['api', '-X', 'DELETE', `${API}/issues/comments/99`])).toBe('other');
    expect(ghPurposeOf(['issue', 'list'])).toBe('other');
    expect(ghPurposeOf([])).toBe('other');
  });

  it('[GHK-08] the wrapped exec carries the purpose counter, the tally holds the count per purpose and per refused purpose and starts again, and a plain exec carries none (valid, exceptional)', () => {
    const counter = ghCounter();
    const wrapped = counter.wrap(answering({ code: 0, stdout: '{}', stderr: '' }));
    const count = purposeCountOf(wrapped);
    count?.spawned('beat');
    count?.spawned('beat');
    count?.spawned('snapshot');
    count?.refused('sweep-log');
    expect(counter.tally()).toStrictEqual({
      kinds: {},
      notModified: 0,
      purposes: { beat: 2, snapshot: 1 },
      refused: { 'sweep-log': 1 },
    });
    expect(counter.tally()).toStrictEqual({ kinds: {}, notModified: 0, purposes: {} });
    expect(purposeCountOf(answering({ code: 0, stdout: '', stderr: '' }))).toBeUndefined();
  });
});
