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

function board(
  issues: readonly Issue[],
  pulls: readonly PullRequest[] = [],
  refs: readonly string[] = [],
): Board {
  return { issues, pulls, claimRefs: new Set(refs), now: NOW };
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

async function numbersOf(
  comments: readonly Comment[],
  blocked = false,
): Promise<readonly number[]> {
  const found = issue(1, ['stage:red']);
  const candidate = blocked ? { ...found, blockedBy: 1 } : found;
  const details: Details = {
    ...detailsOf(comments),
    blockers: () => resolved([{ number: 9, open: true, labels: ['kind:decision'] }]),
  };
  const picks = valueOf(await runOp(choose(board([candidate]), WORKER, details, 5)));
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

describe('pick ownership', () => {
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

  it('[PK-81] a PR with Fixes #n, with more text on the closing line or with an empty body maps to no issue (invalid)', () => {
    expect(issueOfPull(pull(30, 'Fixes #1', 'issue-1', false))).toBeUndefined();
    expect(issueOfPull(pull(30, 'Closes #1 and more', 'issue-1', true))).toBeUndefined();
    expect(issueOfPull(pull(30, '', 'issue-1', true))).toBeUndefined();
    expect(closesLineOf('Closes #12\r\nmore')).toBe(12);
    expect(closesLineOf('Closes #0')).toBeUndefined();
  });

  it('[PK-149] line 1 wins, and a body with another text on line 1 maps to the one issue that its closing lines name (valid)', () => {
    expect(closesLineOf('Closes #1\n\nCloses #2')).toBe(1);
    expect(closesLineOf('A text.\n\nCloses #7\r\nRED-SHA: abc\r\n')).toBe(7);
    expect(closesLineOf('A text.\nCloses #7\ncloses #7 ')).toBe(7);
  });

  it('[PK-150] closing lines that name two issues, and a closing line inside a code block, map to no issue (invalid)', () => {
    expect(closesLineOf('A text.\nCloses #1\nCloses #2')).toBeUndefined();
    expect(closesLineOf('A text.\n```\nCloses #1\n```')).toBeUndefined();
    expect(closesLineOf('A text.\n~~~md\n```\nCloses #1\n~~~')).toBeUndefined();
    expect(closesLineOf('A text.\n````md\n```\nCloses #1\n````\nCloses #3')).toBe(3);
    expect(closesLineOf('A text.\n```\nCloses #1')).toBeUndefined();
    expect(closesLineOf('A text.\n- Closes #1\nFixes #1\nCloses #1.')).toBeUndefined();
  });

  it('[PK-151] a fork PR and a PR of an outside author on another branch map to no issue, also with a closing line at the end [regression] (invalid)', () => {
    const body = 'A text.\n\nCloses #5';
    expect(issueOfPull(pull(10, body, 'issue-5', true, false))).toBeUndefined();
    expect(issueOfPull(pull(10, body, 'page-fix', false))).toBeUndefined();
    expect(issueOfPull(pull(10, body, 'issue-5', false))).toBe(5);
  });

  it('[PK-152] an issue in green gets the trusted PR on another branch whose closing line is at the end of the body (valid)', () => {
    const adopted = pull(31, 'The change.\n\nCloses #5', 'issue-3562-ze2-wait', true);
    const listed = candidates(board([issue(5, ['stage:green'])], [adopted]), {
      ...WORKER,
      states: ['green'],
    });
    expect(listed[0]?.pull?.number).toBe(31);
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

  it('[PK-156][regression] a claim is live one millisecond before lease-until or the cap and not at it, and not live with an unreadable lease-until (valid, invalid)', async () => {
    const until = (leaseUntil: string): string =>
      `CLAIM stage=red worker=worker-2 model=m lease-until=${leaseUntil}`;
    const far = until('2099-01-01T00:00:00Z');
    expect([
      await numbersOf([claim(true, { body: until(iso(1)) })]),
      await numbersOf([claim(true, { body: until(iso(0)) })]),
      await numbersOf([claim(true, { body: far, createdAt: iso(-2 * LEASE + 1) })]),
      await numbersOf([claim(true, { body: far, createdAt: iso(-2 * LEASE) })]),
      await numbersOf([claim(true, { body: until('soon') })]),
    ]).toStrictEqual([[], [1], [], [1], [1]]);
  });

  it('[PK-157] a RELEASED from another run leaves the live claim held, before or after it (valid)', async () => {
    const held = claim(true, {
      body: `CLAIM stage=red worker=worker-2 model=m lease-until=${iso(20 * MIN)} run=run-a`,
    });
    const releasedAt = (createdAt: string): Comment => ({
      createdAt,
      body: 'RELEASED stage=red worker=worker-3 lease-until=none reason=done run=run-b',
      trusted: true,
    });
    expect([
      await numbersOf([releasedAt(iso(-20 * MIN)), held]),
      await numbersOf([held]),
      await numbersOf([held, releasedAt(iso(-5 * MIN))]),
    ]).toStrictEqual([[], [], []]);
  });

  it('[PK-490][regression] a matching run ends the claim across workers and both legacy release forms match (valid)', async () => {
    const runClaim = claim(true, {
      body: `CLAIM stage=red worker=worker-2 model=m lease-until=${iso(20 * MIN)} run=run-a`,
    });
    const matchingRun = claim(true, {
      createdAt: iso(-5 * MIN),
      body: 'RELEASED stage=red worker=worker-3 lease-until=none reason=done run=run-a',
    });
    const legacyClaim = claim(true, {
      body: `CLAIM stage=red worker=worker-2 model=m lease-until=${iso(20 * MIN)}`,
    });
    const legacyRelease = claim(true, {
      createdAt: iso(-5 * MIN),
      body: 'RELEASED stage=red worker=worker-2 lease-until=none reason=done run=none',
    });
    expect([
      await numbersOf([runClaim, matchingRun]),
      await numbersOf([
        legacyClaim,
        { ...legacyRelease, body: legacyRelease.body.replace(' run=none', '') },
      ]),
      await numbersOf([legacyClaim, legacyRelease]),
    ]).toStrictEqual([[1], [1], [1]]);
  });

  it('[PK-491] a legacy worker mismatch or an id present on only one side leaves the claim held (invalid)', async () => {
    const legacyClaim = claim(true, {
      body: `CLAIM stage=red worker=worker-2 model=m lease-until=${iso(20 * MIN)}`,
    });
    const differentWorkerLegacy = claim(true, {
      createdAt: iso(-5 * MIN),
      body: 'RELEASED stage=red worker=worker-3 lease-until=none reason=done',
    });
    const idRelease = claim(true, {
      createdAt: iso(-5 * MIN),
      body: 'RELEASED stage=red worker=worker-2 lease-until=none reason=done run=run-a',
    });
    const idClaim = claim(true, {
      body: `CLAIM stage=red worker=worker-2 model=m lease-until=${iso(20 * MIN)} run=run-a`,
    });
    const noneRelease = claim(true, {
      createdAt: iso(-5 * MIN),
      body: 'RELEASED stage=red worker=worker-2 lease-until=none reason=done run=none',
    });
    const omittedRelease = claim(true, {
      createdAt: iso(-5 * MIN),
      body: 'RELEASED stage=red worker=worker-2 lease-until=none reason=done',
    });
    expect([
      await numbersOf([legacyClaim, differentWorkerLegacy]),
      await numbersOf([legacyClaim, idRelease]),
      await numbersOf([idClaim, noneRelease]),
      await numbersOf([idClaim, omittedRelease]),
    ]).toStrictEqual([[], [], [], []]);
  });

  it('[PK-492] a stray release does not stop the fresh read of a renewed claim (valid)', async () => {
    const expired = claim(true, {
      body: `CLAIM stage=red worker=worker-2 model=m lease-until=${iso(-MIN)} run=run-a`,
    });
    const strayB = claim(true, {
      createdAt: iso(-5 * MIN),
      body: 'RELEASED stage=red worker=worker-2 lease-until=none reason=done run=run-b',
    });
    const renewed = claim(true, {
      body: `CLAIM stage=red worker=worker-2 model=m lease-until=${iso(20 * MIN)} run=run-a`,
      updatedAt: iso(-MIN),
    });
    const reads: boolean[] = [];
    const details: Details = {
      ...detailsOf([]),
      comments: (_number, _pull, fresh) => {
        reads.push(fresh === true);
        return resolved(fresh === true ? [renewed, strayB] : [expired, strayB]);
      },
    };
    const picks = valueOf(
      await runOp(
        choose(board([issue(1, ['stage:red'])], [], ['claim/red-1']), WORKER, details, 5),
      ),
    );
    expect([picks.map((each) => each.number), reads.includes(true)]).toStrictEqual([[], true]);
  });

  it('[PK-493] a stray blocked release does not hide an expired claim from a decision blocker (valid)', async () => {
    const expiredA = claim(true, {
      body: `CLAIM stage=red worker=worker-2 model=m lease-until=${iso(-MIN)} run=run-a`,
    });
    const strayBlockedB = claim(true, {
      createdAt: iso(-5 * MIN),
      body: 'RELEASED stage=red worker=worker-3 lease-until=none reason=blocked run=run-b',
    });
    const liveB = claim(true, {
      createdAt: iso(-MIN),
      body: `CLAIM stage=red worker=worker-3 model=m lease-until=${iso(20 * MIN)} run=run-b`,
    });
    expect([
      await numbersOf([expiredA, strayBlockedB], true),
      await numbersOf([expiredA, strayBlockedB, liveB], true),
    ]).toStrictEqual([[1], []]);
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
