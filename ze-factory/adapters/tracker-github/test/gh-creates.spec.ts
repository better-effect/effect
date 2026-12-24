import { describe, expect, it } from '@rstest/core';
import { createsContent } from '../src/gh-creates.ts';

const REPO = 'repos/o/r';

describe('content creates: unit tests generated from this BDD description: Given the arguments of a gh write, When the lane asks if the write creates content, Then a new comment, review, issue, pull request, merge or issue link counts, by command, by REST path or by GraphQL mutation, and an edit, a label, a ref, a status, a stop of the auto merge, an entry in the merge queue, a read or an empty call does not', () => {
  it('[GCR-01] each command and call that makes content or links issues counts (valid)', () => {
    const creates = [
      ['issue', 'create', '-R', 'o/r'],
      ['issue', 'comment', '7'],
      ['pr', 'create'],
      ['pr', 'review', '7'],
      ['pr', 'merge', '7', '--auto'],
      ['api', `${REPO}/issues/7/comments`, '-F', 'body=@x'],
      ['api', '-X', 'POST', `${REPO}/issues/7/sub_issues`],
      ['api', '-X', 'POST', `${REPO}/issues/7/dependencies/blocked_by`],
      ['api', '-X', 'DELETE', `${REPO}/issues/7/dependencies/blocked_by/9`],
      [
        'api',
        'graphql',
        '-f',
        'query=mutation($id:ID!){addComment(input:{subjectId:$id}){__typename}}',
      ],
    ];
    expect(creates.filter((args) => !createsContent(args))).toStrictEqual([]);
  });

  it('[GCR-02] an edit, a label, a ref, a status, a stop of the auto merge, an entry in the merge queue, a close and a text that names a mutation do not count (invalid)', () => {
    const others = [
      ['issue', 'edit', '7', '--add-label', 'x'],
      ['issue', 'close', '7', '--reason', 'completed'],
      ['pr', 'merge', '7', '-R', 'o/r', '--disable-auto'],
      ['pr', 'ready', '7'],
      ['api', 'graphql', '-f', 'query=mutation{enqueuePullRequest(input:{}){__typename}}'],
      ['api', `${REPO}/statuses/abc`, '-f', 'state=success'],
      ['api', '-X', 'PUT', `${REPO}/pulls/7/reviews/9/dismissals`, '-f', 'event=DISMISS'],
      ['api', 'graphql', '-f', 'query=mutation{x}', '-f', 'body=addComment(1)'],
      ['pr', 'edit', '7'],
      ['api', '-X', 'PATCH', `${REPO}/issues/comments/9`],
      ['api', '-X', 'POST', `${REPO}/issues/7/labels`],
      ['api', '-X', 'POST', `${REPO}/git/refs`],
      ['api', '-X', 'DELETE', `${REPO}/git/refs/heads/claim/red-7`],
      ['api', 'graphql', '-f', 'query=mutation{updateIssueComment(input:{}){__typename}}'],
      ['api', 'graphql', '-f', 'query=mutation{addLabelsToLabelable(input:{}){__typename}}'],
    ];
    expect(others.filter((args) => createsContent(args))).toStrictEqual([]);
  });

  it('[GCR-03] a read of comments and a call with no arguments do not count (exceptional)', () => {
    expect(createsContent(['api', `${REPO}/issues/7/comments`])).toBe(false);
    expect(createsContent([])).toBe(false);
  });
});
