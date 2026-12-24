import { describe, expect, it } from '@rstest/core';
import { op, run as runOp } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  NO_TRUSTED_LOGINS,
  candidates,
  choose,
  closesLineOf,
  isTrustedAuthor,
  issueOfPull,
  pullsByIssue,
  withOwnLogin,
} from '../src/index.ts';
import type { Board, Comment, Details, Issue, PullRequest, Worker } from '../src/index.ts';
import { valueOf } from './support/results.ts';

const NOW = Date.parse('2026-12-12T20:00:00Z');
const MIN = 60_000;
const LEASE = 30 * MIN;
const WORKER: Worker = {
  id: 'worker-1',
  model: 'gpt-6-luna',
  vendor: 'OpenAI',
  states: ['plan', 'red'],
};

function iso(offset: number): string {
  return new Date(NOW + offset).toISOString();
}

function issue(number: number, labels: readonly string[]): Issue {
  return {
    number,
    title: `issue ${String(number)}`,
    labels,
    createdAt: '2026-12-01',
    body: '',
    blockedBy: 0,
    blocking: 0,
  };
}

function pull(
  number: number,
  body: string,
  branch: string,
  trusted: boolean,
  sameRepository = true,
): PullRequest {
  return {
    number,
    draft: false,
    branch,
    headSha: `sha-${String(number)}`,
    body,
    trusted,
    sameRepository,
  };
}

function board(issues: readonly Issue[], pulls: readonly PullRequest[] = []): Board {
  return { issues, pulls, claimRefs: new Set(), now: NOW };
}

function resolved<A>(value: A): Op<A> {
  return op('resolved')(async () => Promise.resolve(value));
}

function detailsOf(comments: readonly Comment[]): Details {
  return {
    comments: () => resolved(comments),
    checksDone: () => resolved(true),
    blockers: () => resolved([]),
  };
}

async function numbersOf(comments: readonly Comment[]): Promise<readonly number[]> {
  const picks = valueOf(
    await runOp(choose(board([issue(1, ['stage:red'])]), WORKER, detailsOf(comments), 5)),
  );
  return picks.map((each) => each.number);
}

function claim(trusted: boolean, patch: Partial<Comment> = {}): Comment {
  return {
    createdAt: iso(-10 * MIN),
    body: `CLAIM stage=red worker=worker-2 model=claude-sonnet-5-5 lease-until=${iso(20 * MIN)}`,
    trusted,
    ...patch,
  };
}

describe('pick ownership: unit tests generated from this BDD description: Given pull requests and claim comments of members and of outsiders, When the pick maps a pull request to an issue and reads a claim, Then one rule maps a pull request, a forged or long unedited claim holds no line, and the newest edit moves the lease cap', () => {
  it('[PK-80] two open PRs for one issue: the PR with the branch issue-n wins over a newer PR of a member (valid)', () => {
    const pulls = [
      pull(30, 'Closes #1', 'feature', true),
      pull(31, 'Closes #1', 'issue-1', true),
      pull(32, 'Closes #1', 'issue-1', true),
    ];
    expect(pullsByIssue(pulls).get(1)?.number).toBe(31);
    expect(pullsByIssue(pulls.slice(0, 1)).get(1)?.number).toBe(30);
    const listed = candidates(board([issue(1, ['stage:red'])], pulls), WORKER);
    expect(listed[0]?.pull?.number).toBe(31);
  });

  it('[PK-81] [regression] a PR with Fixes #n, with more text on the closing line or with an empty body maps to no issue (invalid)', () => {
    expect(issueOfPull(pull(30, 'Fixes #1', 'issue-1', false))).toBeUndefined();
    expect(issueOfPull(pull(30, 'Closes #1 and more', 'issue-1', true))).toBeUndefined();
    expect(issueOfPull(pull(30, '', 'issue-1', true))).toBeUndefined();
    expect(closesLineOf('Closes #12\r\nmore')).toBe(12);
    expect(closesLineOf('Closes #0')).toBeUndefined();
  });

  it('[PK-82] a member PR with Closes #n on line 1 and another branch name maps to n (valid)', () => {
    expect(issueOfPull(pull(30, 'Closes #7\nbody', 'page-fix', true))).toBe(7);
  });

  it('[PK-83] an outside PR with Closes #n on line 1 maps to n only with the branch issue-n (valid, invalid)', () => {
    expect(issueOfPull(pull(30, 'Closes #7', 'issue-7', false))).toBe(7);
    expect(issueOfPull(pull(30, 'Closes #7', 'issue-8', false))).toBeUndefined();
    expect(issueOfPull(pull(30, 'Closes #7', 'page-fix', false))).toBeUndefined();
  });

  it('[PK-86] a fork PR on the branch issue-n maps to no issue, also when its author is trusted (invalid)', () => {
    expect(issueOfPull(pull(10, 'Closes #5', 'issue-5', false, false))).toBeUndefined();
    expect(issueOfPull(pull(10, 'Closes #5', 'issue-5', true, false))).toBeUndefined();
    expect(issueOfPull(pull(10, 'Closes #5', 'issue-5', true, true))).toBe(5);
  });

  it('[PK-87] a fork PR with a lower number never beats the PR of the team, on any branch name (valid)', () => {
    const fork = pull(10, 'Closes #5', 'issue-5', false, false);
    expect(pullsByIssue([fork, pull(12, 'Closes #5', 'issue-5-page', true)]).get(5)?.number).toBe(
      12,
    );
    expect(pullsByIssue([fork, pull(12, 'Closes #5', 'issue-5', true)]).get(5)?.number).toBe(12);
    expect(pullsByIssue([fork]).get(5)).toBeUndefined();
    const listed = candidates(board([issue(5, ['stage:red'])], [fork]), WORKER);
    expect(listed[0]?.pull).toBeUndefined();
  });

  it('[PK-141] a closing line below line 1 names the issue, and a closing line on line 1 wins over a later line (valid)', () => {
    expect(issueOfPull(pull(30, 'text\nCloses #7', 'page-fix', true))).toBe(7);
    expect(closesLineOf('text\r\n\r\nCloses #7\r\nmore')).toBe(7);
    expect(closesLineOf('text\nCloses #7\nmore\ncloses #7  ')).toBe(7);
    expect(closesLineOf('Closes #7\nCloses #8')).toBe(7);
  });

  it('[PK-142] below line 1, two named issues give none, and a line in a code block, with more text or with Fixes does not count (valid, invalid, exceptional)', () => {
    expect(closesLineOf('text\nCloses #7\nCloses #8')).toBeUndefined();
    expect(closesLineOf('text\n```\nCloses #8\n```\nCloses #7')).toBe(7);
    expect(closesLineOf('text\n~~~md\nCloses #8\n~~~\nCloses #7')).toBe(7);
    expect(closesLineOf('```\nCloses #8\n```\nCloses #7')).toBe(7);
    expect(closesLineOf('text\n```\nCloses #8')).toBeUndefined();
    expect(closesLineOf('text\nCloses #8 and more\nFixes #9\nCloses #7')).toBe(7);
  });

  it('[PK-143] [regression] a fork PR, or an outside PR on another branch, with a closing line below line 1 maps to no issue (invalid)', () => {
    const body = 'text\nCloses #5';
    expect(issueOfPull(pull(10, body, 'issue-5', true, false))).toBeUndefined();
    expect(issueOfPull(pull(10, body, 'issue-5', false, false))).toBeUndefined();
    expect(issueOfPull(pull(10, body, 'page-fix', false))).toBeUndefined();
    expect(issueOfPull(pull(10, body, 'issue-8', false))).toBeUndefined();
  });

  it('[PK-144] the candidate line of an issue in green names a trusted PR on another branch with its closing line at the end of the body (valid)', () => {
    const adopted = pull(30, 'The change.\n\nMore text.\n\nCloses #3', 'page-fix', true);
    const listed = candidates(board([issue(3, ['stage:green'])], [adopted]), {
      ...WORKER,
      states: ['green'],
    });
    expect(listed[0]?.pull?.number).toBe(30);
  });

  it('[PK-89] withOwnLogin trusts the login of the runner with any association, keeps the listed logins, and an empty login adds nothing (valid, invalid)', () => {
    const own = withOwnLogin({ trustedLogins: ['bot'] }, 'Runner');
    expect(isTrustedAuthor({ login: 'runner', association: 'NONE' }, own)).toBe(true);
    expect(isTrustedAuthor({ login: 'bot', association: 'NONE' }, own)).toBe(true);
    expect(isTrustedAuthor({ login: 'other', association: 'NONE' }, own)).toBe(false);
    expect(withOwnLogin(NO_TRUSTED_LOGINS, '')).toBe(NO_TRUSTED_LOGINS);
  });

  it('[PK-84] a forged CLAIM comment does not make the line live in the pick (invalid)', async () => {
    expect(await numbersOf([claim(true)])).toStrictEqual([]);
    expect(await numbersOf([claim(false)])).toStrictEqual([1]);
  });

  it('[PK-85] a claim edited more than 2 leases ago is not live in the pick, and an edit moves the cap (exceptional)', async () => {
    const far = `CLAIM stage=red worker=worker-2 model=m lease-until=2099-01-01T00:00:00Z`;
    expect(await numbersOf([claim(true, { body: far, createdAt: iso(-3 * LEASE) })])).toStrictEqual(
      [1],
    );
    expect(
      await numbersOf([
        claim(true, { body: far, createdAt: iso(-3 * LEASE), updatedAt: iso(-MIN) }),
      ]),
    ).toStrictEqual([]);
    expect(
      await numbersOf([
        claim(true, { body: far, createdAt: iso(-3 * LEASE), updatedAt: 'not a time' }),
      ]),
    ).toStrictEqual([1]);
  });
});
