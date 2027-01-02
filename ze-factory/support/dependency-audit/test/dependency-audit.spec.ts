import { describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import { cancellation } from '@better-effect/kernel/internal';
import type { Op } from '@better-effect/kernel';
import { ToolIoError } from '@better-effect/tools-io';
import { auditDependencies } from '../src/index.ts';

type Read = (args: readonly string[]) => Op<string, ToolIoError>;
type Reply = readonly unknown[] | string | ToolIoError;

const ISSUE_PAGE =
  'repos/better-effect/effect/issues?state=all&sort=created&direction=asc&per_page=100&page=';
const DEPENDENCY_PAGE = (number: number, page = 1): string =>
  `repos/better-effect/effect/issues/${number}/dependencies/blocked_by?per_page=100&page=${page}`;

function get(path: string): string[] {
  return ['api', '--method', 'GET', path];
}

function issue(number: number, body: string | null, extra: Record<string, unknown> = {}) {
  return { number, body, ...extra };
}

function pull(number: number, body: string | null) {
  return issue(number, body, {
    pull_request: { url: `https://api.github.com/repos/better-effect/effect/pulls/${number}` },
  });
}

function blocker(number: number, repository = 'https://api.github.com/repos/better-effect/effect') {
  return { number, repository_url: repository };
}

function reader(
  replies: readonly Reply[],
  calls: string[][],
  during: (path: string | undefined) => void = () => undefined,
): Read {
  let next = 0;
  return (args) => {
    calls.push([...args]);
    const reply = replies[next++];
    return op<{ errors: ToolIoError }>('dependency-audit-read')(async (ctx) => {
      await Promise.resolve();
      during(args[3]);
      if (reply instanceof ToolIoError) return ctx.fail(reply);
      return typeof reply === 'string' ? reply : JSON.stringify(reply);
    });
  };
}

function pathReader(
  answer: (path: string | undefined) => Reply,
  calls: string[][],
  during?: (path: string | undefined) => void,
): Read {
  return (args) => reader([answer(args[3])], calls, during)(args);
}

function report(lines: readonly string[]) {
  return { kind: 'ok', value: lines };
}

function reversed(owner: number, named: number): string {
  return `expected #${owner} blocked by #${named}, found #${named} blocked by #${owner}`;
}

describe('dependency audit: compare migrated Depends on lines with GitHub blocked_by links', () => {
  it('[DRA-01] reports a reversed link to a closed issue with both directions and reads the expected pages', async () => {
    const calls: string[][] = [];
    const read = reader(
      [[issue(279, '**Depends on:** #452'), issue(452, null, { state: 'closed' })], [blocker(279)]],
      calls,
    );

    expect(await run(auditDependencies(read))).toStrictEqual(
      report(['Reversed dependencies: 1', reversed(279, 452)]),
    );
    expect(calls).toStrictEqual([get(`${ISSUE_PAGE}1`), get(DEPENDENCY_PAGE(452))]);

    const closedOwnerCalls: string[][] = [];
    const closedOwner = reader(
      [[issue(17, 'Depends on: #82', { state: 'closed' }), issue(82, null)], [blocker(17)]],
      closedOwnerCalls,
    );

    expect(await run(auditDependencies(closedOwner))).toStrictEqual(
      report(['Reversed dependencies: 1', reversed(17, 82)]),
    );
    expect(closedOwnerCalls).toStrictEqual([get(`${ISSUE_PAGE}1`), get(DEPENDENCY_PAGE(82))]);
  });

  it('[DRA-02] reports zero when the named issue does not list its owner as blocked_by', async () => {
    const rows = [issue(17, 'Depends on: #82'), issue(82, null)];
    const calls: string[][] = [];
    const read = reader([rows, []], calls);

    expect(await run(auditDependencies(read))).toStrictEqual(report(['Reversed dependencies: 0']));
    expect(calls).toStrictEqual([get(`${ISSUE_PAGE}1`), get(DEPENDENCY_PAGE(82))]);

    const forwardCalls: string[][] = [];
    const forward = pathReader((path) => {
      if (path === `${ISSUE_PAGE}1`) return rows;
      return path === DEPENDENCY_PAGE(17) ? [blocker(82)] : [];
    }, forwardCalls);

    expect(await run(auditDependencies(forward))).toStrictEqual(
      report(['Reversed dependencies: 0']),
    );
    expect(forwardCalls).toStrictEqual([get(`${ISSUE_PAGE}1`), get(DEPENDENCY_PAGE(82))]);
  });

  it('[DRA-03] ignores a blocker from another repository and unrelated blockers from this one', async () => {
    for (const repository of [
      'https://api.github.com/repos/other/effect',
      'https://api.github.com/repos/better-effect/other',
    ]) {
      const calls: string[][] = [];
      const read = reader(
        [
          [issue(17, 'Depends on: #82'), issue(82, null)],
          [blocker(17, repository), blocker(18), blocker(170)],
        ],
        calls,
      );

      expect(await run(auditDependencies(read))).toStrictEqual(
        report(['Reversed dependencies: 0']),
      );
      expect(calls).toStrictEqual([get(`${ISSUE_PAGE}1`), get(DEPENDENCY_PAGE(82))]);
    }
  });

  it('[DRA-04] skips PRs, self links and prose while reading every valid repeated line only once', async () => {
    const calls: string[][] = [];
    const read = reader(
      [
        [
          issue(1, 'Depends on: #2 #1 #2\nProse mentioning #3\nDepends on #4\n**Blocks:** #5'),
          issue(1, 'Depends on: #2'),
          issue(2, null),
          issue(4, null),
          issue(5, null),
          pull(6, 'Depends on: #2'),
        ],
        [blocker(1)],
      ],
      calls,
    );

    expect(await run(auditDependencies(read))).toStrictEqual(
      report(['Reversed dependencies: 1', reversed(1, 2)]),
    );
    expect(calls).toStrictEqual([get(`${ISSUE_PAGE}1`), get(DEPENDENCY_PAGE(2))]);
  });

  it('[DRA-05] lists all 21 matches for one shared blocker and fetches that blocker once', async () => {
    const owners = Array.from({ length: 21 }, (_, index) => 301 + index);
    const answered = owners.toReversed();
    const calls: string[][] = [];
    const read = reader(
      [
        [...owners.map((number) => issue(number, 'Depends on: #900')), issue(900, null)],
        answered.map((number) => blocker(number)),
      ],
      calls,
    );
    const expected = [
      'Reversed dependencies: 21',
      ...answered.map((number) => reversed(number, 900)),
    ];

    expect(await run(auditDependencies(read))).toStrictEqual(report(expected));
    expect(calls).toStrictEqual([get(`${ISSUE_PAGE}1`), get(DEPENDENCY_PAGE(900))]);
  });

  it('[DRA-06] follows the issue list at 99, 100 and 101 rows and requests after a full raw page', async () => {
    for (const count of [99, 100, 101]) {
      const calls: string[][] = [];
      const rows = Array.from({ length: count }, (_, index) => issue(index + 1, null));
      const pages = [rows.slice(0, 100), rows.slice(100)];
      const pageCount = count >= 100 ? 2 : 1;
      const replies = pages.slice(0, pageCount);
      const read = reader(replies, calls);
      const expectedCalls = replies.map((_, index) => get(`${ISSUE_PAGE}${index + 1}`));

      expect(await run(auditDependencies(read))).toStrictEqual(
        report(['Reversed dependencies: 0']),
      );
      expect(calls).toStrictEqual(expectedCalls);
    }

    const calls: string[][] = [];
    const read = reader(
      [
        Array.from({ length: 100 }, (_, index) => pull(index + 1, null)),
        [issue(101, 'Depends on: #102'), issue(102, null)],
        [blocker(101)],
      ],
      calls,
    );

    expect(await run(auditDependencies(read))).toStrictEqual(
      report(['Reversed dependencies: 1', reversed(101, 102)]),
    );
    expect(calls).toStrictEqual([
      get(`${ISSUE_PAGE}1`),
      get(`${ISSUE_PAGE}2`),
      get(DEPENDENCY_PAGE(102)),
    ]);
  });

  it('[DRA-07] propagates an issue page failure instead of treating it as an empty scan', async () => {
    const calls: string[][] = [];
    const failure = new ToolIoError({ message: 'issue page unavailable', code: 'EIO' });
    const read = reader([failure], calls);

    expect(await run(auditDependencies(read))).toStrictEqual({ kind: 'failure', error: failure });
    expect(calls).toStrictEqual([get(`${ISSUE_PAGE}1`)]);

    const invalidIssuePages: readonly Reply[] = [
      '{',
      'null',
      [null],
      [issue(0, null)],
      [{ number: 1, body: 42 }],
      [issue(1, null, { pull_request: true })],
      [issue(1.5, null)],
      [issue(Number.MAX_SAFE_INTEGER + 1, null)],
    ];
    for (const page of invalidIssuePages) {
      const pageCalls: string[][] = [];
      const outcome = await run(auditDependencies(reader([page], pageCalls)));

      expect(outcome).toHaveProperty('kind', 'failure');
      expect(outcome).toHaveProperty('error.message', expect.stringContaining(`${ISSUE_PAGE}1`));
      expect(pageCalls).toStrictEqual([get(`${ISSUE_PAGE}1`)]);
    }

    const invalidBlockerPages: readonly Reply[] = [
      '',
      '{}',
      [blocker(0)],
      [{ number: 17 }],
      [blocker(17, 'garbage')],
      [blocker(1.5)],
      [blocker(Number.MAX_SAFE_INTEGER + 1)],
    ];
    const rows = [issue(17, 'Depends on: #82'), issue(82, null)];
    for (const page of invalidBlockerPages) {
      const pageCalls: string[][] = [];
      const outcome = await run(auditDependencies(reader([rows, page], pageCalls)));

      expect(outcome).toHaveProperty('kind', 'failure');
      expect(outcome).toHaveProperty('error.message', expect.stringContaining(DEPENDENCY_PAGE(82)));
      expect(pageCalls).toStrictEqual([get(`${ISSUE_PAGE}1`), get(DEPENDENCY_PAGE(82))]);
    }

    const secondIssue = await run(auditDependencies(reader([[issue(1, null), null]], [])));
    const thirdIssue = await run(
      auditDependencies(reader([[issue(1, null), issue(2, null), null]], [])),
    );

    expect(secondIssue).toHaveProperty('error.message', expect.stringContaining(`${ISSUE_PAGE}1`));
    expect(thirdIssue).toHaveProperty('error.message', expect.stringContaining(`${ISSUE_PAGE}1`));
    expect(thirdIssue).not.toStrictEqual(secondIssue);

    const nowhere = { number: 17, repository_url: null };
    const secondBlocker = await run(auditDependencies(reader([rows, [blocker(18), nowhere]], [])));
    const thirdBlocker = await run(
      auditDependencies(reader([rows, [blocker(18), blocker(170), nowhere]], [])),
    );

    expect(secondBlocker).toHaveProperty(
      'error.message',
      expect.stringContaining(DEPENDENCY_PAGE(82)),
    );
    expect(thirdBlocker).toHaveProperty(
      'error.message',
      expect.stringContaining(DEPENDENCY_PAGE(82)),
    );
    expect(thirdBlocker).not.toStrictEqual(secondBlocker);
  });

  it('[DRA-08] discards earlier findings when a later blocker page fails', async () => {
    const calls: string[][] = [];
    const failure = new ToolIoError({ message: 'blocker page unavailable', code: 'EIO' });
    const read = reader(
      [
        [
          issue(17, 'Depends on: #82'),
          issue(29, 'Depends on: #91'),
          issue(82, null),
          issue(91, null),
        ],
        [blocker(17)],
        failure,
      ],
      calls,
    );

    expect(await run(auditDependencies(read))).toStrictEqual({ kind: 'failure', error: failure });
    expect(calls).toStrictEqual([
      get(`${ISSUE_PAGE}1`),
      get(DEPENDENCY_PAGE(82)),
      get(DEPENDENCY_PAGE(91)),
    ]);
  });

  it('[DRA-09] reads the pages afresh on a repeated scan and uses the changed answer', async () => {
    const calls: string[][] = [];
    const read = reader(
      [
        [issue(17, 'Depends on: #82'), issue(82, null)],
        [],
        [issue(17, 'Depends on: #82'), issue(82, null)],
        [blocker(17)],
      ],
      calls,
    );

    expect(await run(auditDependencies(read))).toStrictEqual(report(['Reversed dependencies: 0']));
    expect(await run(auditDependencies(read))).toStrictEqual(
      report(['Reversed dependencies: 1', reversed(17, 82)]),
    );
    expect(calls).toStrictEqual([
      get(`${ISSUE_PAGE}1`),
      get(DEPENDENCY_PAGE(82)),
      get(`${ISSUE_PAGE}1`),
      get(DEPENDENCY_PAGE(82)),
    ]);

    const rows = [issue(17, 'Depends on: #82'), issue(82, null)];
    const clean = report(['Reversed dependencies: 0']);
    const found = report(['Reversed dependencies: 1', reversed(17, 82)]);
    const reruns = [
      { first: [], second: [blocker(17)], before: clean, after: found },
      { first: [blocker(17)], second: [], before: found, after: clean },
    ];
    for (const { first, second, before, after } of reruns) {
      const rerunCalls: string[][] = [];
      const scan = auditDependencies(reader([rows, first, rows, second], rerunCalls));

      expect(await run(scan)).toStrictEqual(before);
      expect(await run(scan)).toStrictEqual(after);
      expect(rerunCalls).toStrictEqual([
        get(`${ISSUE_PAGE}1`),
        get(DEPENDENCY_PAGE(82)),
        get(`${ISSUE_PAGE}1`),
        get(DEPENDENCY_PAGE(82)),
      ]);
    }
  });

  it('[DRA-10] emits each distinct pair once and ignores a PR endpoint and a self edge', async () => {
    const calls: string[][] = [];
    const read = reader(
      [
        [
          issue(1, 'Depends on: #2 #1 #2'),
          issue(2, null),
          pull(3, 'Depends on: #4'),
          issue(4, null),
          issue(5, 'Depends on: #3 #99'),
          issue(6, ''),
        ],
        [blocker(1), blocker(1)],
      ],
      calls,
    );

    expect(await run(auditDependencies(read))).toStrictEqual(
      report(['Reversed dependencies: 1', reversed(1, 2)]),
    );
    expect(calls).toStrictEqual([get(`${ISSUE_PAGE}1`), get(DEPENDENCY_PAGE(2))]);

    const emptyCalls: string[][] = [];

    expect(await run(auditDependencies(reader([[]], emptyCalls)))).toStrictEqual(
      report(['Reversed dependencies: 0']),
    );
    expect(emptyCalls).toStrictEqual([get(`${ISSUE_PAGE}1`)]);
  });

  it('[DRA-11] aborts when cancellation arrives during a read of either scan', async () => {
    const scans = [
      {
        body: 'Depends on: #82',
        abortAt: DEPENDENCY_PAGE(82),
        expected: [get(`${ISSUE_PAGE}1`), get(DEPENDENCY_PAGE(82))],
      },
      { body: null, abortAt: `${ISSUE_PAGE}1`, expected: [get(`${ISSUE_PAGE}1`)] },
      { body: 'Depends on: #82', abortAt: `${ISSUE_PAGE}1`, expected: [get(`${ISSUE_PAGE}1`)] },
    ];
    for (const { body, abortAt, expected } of scans) {
      const calls: string[][] = [];
      const stopped = cancellation();
      const read = pathReader(
        (path) => (path === `${ISSUE_PAGE}1` ? [issue(17, body), issue(82, null)] : [blocker(17)]),
        calls,
        (path) => {
          if (path === abortAt) stopped.abort('stop during read');
        },
      );

      expect(await run(auditDependencies(read), {}, { signal: stopped.signal })).toStrictEqual({
        kind: 'aborted',
        reason: 'stop during read',
      });
      expect(calls).toStrictEqual(expected);
    }
  });

  it('[DRA-12] includes all 101 matches across issue and blocker pages without truncation', async () => {
    const owners = Array.from({ length: 101 }, (_, index) => index + 1);
    const issueRows = [
      ...owners.map((number) => issue(number, 'Depends on: #900')),
      issue(900, null),
    ];
    const dependencyRows = owners.map((number) => blocker(number));
    const calls: string[][] = [];
    const read = reader(
      [
        issueRows.slice(0, 100),
        issueRows.slice(100),
        dependencyRows.slice(0, 100),
        dependencyRows.slice(100),
      ],
      calls,
    );
    const expected = [
      'Reversed dependencies: 101',
      ...owners.map((number) => reversed(number, 900)),
    ];

    expect(await run(auditDependencies(read))).toStrictEqual(report(expected));
    expect(calls).toStrictEqual([
      get(`${ISSUE_PAGE}1`),
      get(`${ISSUE_PAGE}2`),
      get(DEPENDENCY_PAGE(900, 1)),
      get(DEPENDENCY_PAGE(900, 2)),
    ]);
  });

  it('[DRA-13] reads every anchored grammar form and ignores prose, missing colons and later fields', async () => {
    const calls: string[][] = [];
    const read = reader(
      [
        [
          issue(
            30,
            '- **Depends on:**   #40 (related #41) · **Blocks:** #46\r\n> depends on: #42\r\nDepends On: #43\nprose Depends on: #44\nDepends on #45',
          ),
          ...[40, 41, 42, 43, 44, 45, 46].map((number) => issue(number, null)),
        ],
        [blocker(30)],
        [blocker(30)],
        [blocker(30)],
        [blocker(30)],
      ],
      calls,
    );

    expect(await run(auditDependencies(read))).toStrictEqual(
      report([
        'Reversed dependencies: 4',
        reversed(30, 40),
        reversed(30, 41),
        reversed(30, 42),
        reversed(30, 43),
      ]),
    );
    expect(calls).toStrictEqual([
      get(`${ISSUE_PAGE}1`),
      get(DEPENDENCY_PAGE(40)),
      get(DEPENDENCY_PAGE(41)),
      get(DEPENDENCY_PAGE(42)),
      get(DEPENDENCY_PAGE(43)),
    ]);
  });
});
