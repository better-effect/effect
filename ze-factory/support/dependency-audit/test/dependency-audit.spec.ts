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

function issue(number: number, body: string | null, extra: Record<string, unknown> = {}) {
  return { number, body, ...extra };
}

function blocker(number: number, repository = 'https://api.github.com/repos/better-effect/effect') {
  return { number, repository_url: repository };
}

function reader(replies: readonly Reply[], calls: string[][]): Read {
  let next = 0;
  return (args) => {
    calls.push([...args]);
    const reply = replies[next++];
    return op<{ errors: ToolIoError }>('dependency-audit-read')(async (ctx) => {
      await Promise.resolve();
      if (reply instanceof ToolIoError) return ctx.fail(reply);
      return typeof reply === 'string' ? reply : JSON.stringify(reply);
    });
  };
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
    expect(calls).toStrictEqual([[`${ISSUE_PAGE}1`], [DEPENDENCY_PAGE(452)]]);
  });

  it('[DRA-02] reports zero when the named issue does not list its owner as blocked_by', async () => {
    const calls: string[][] = [];
    const read = reader([[issue(17, 'Depends on: #82'), issue(82, null)], []], calls);

    expect(await run(auditDependencies(read))).toStrictEqual(report(['Reversed dependencies: 0']));
    expect(calls).toStrictEqual([[`${ISSUE_PAGE}1`], [DEPENDENCY_PAGE(82)]]);
  });

  it('[DRA-03] ignores a blocker with a matching number from another repository', async () => {
    const calls: string[][] = [];
    const read = reader(
      [
        [issue(17, 'Depends on: #82'), issue(82, null)],
        [blocker(17, 'https://api.github.com/repos/other/project')],
      ],
      calls,
    );

    expect(await run(auditDependencies(read))).toStrictEqual(report(['Reversed dependencies: 0']));
    expect(calls).toStrictEqual([[`${ISSUE_PAGE}1`], [DEPENDENCY_PAGE(82)]]);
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
          issue(6, 'Depends on: #2', {
            pull_request: { url: 'https://api.github.com/repos/better-effect/effect/pulls/6' },
          }),
        ],
        [blocker(1)],
        [blocker(1)],
      ],
      calls,
    );

    expect(await run(auditDependencies(read))).toStrictEqual(
      report(['Reversed dependencies: 2', reversed(1, 2), reversed(1, 4)]),
    );
    expect(calls).toStrictEqual([[`${ISSUE_PAGE}1`], [DEPENDENCY_PAGE(2)], [DEPENDENCY_PAGE(4)]]);
  });

  it('[DRA-05] lists all 21 matches for one shared blocker and fetches that blocker once', async () => {
    const owners = Array.from({ length: 21 }, (_, index) => 301 + index);
    const calls: string[][] = [];
    const read = reader(
      [
        [...owners.map((number) => issue(number, 'Depends on: #900')), issue(900, null)],
        owners.map((number) => blocker(number)),
      ],
      calls,
    );
    const expected = [
      'Reversed dependencies: 21',
      ...owners.map((number) => reversed(number, 900)),
    ];

    expect(await run(auditDependencies(read))).toStrictEqual(report(expected));
    expect(calls).toStrictEqual([[`${ISSUE_PAGE}1`], [DEPENDENCY_PAGE(900)]]);
  });

  it('[DRA-06] follows the issue list at 99, 100 and 101 rows and requests after a full raw page', async () => {
    for (const count of [99, 100, 101]) {
      const calls: string[][] = [];
      const rows = Array.from({ length: count }, (_, index) => issue(index + 1, null));
      const pages = [rows.slice(0, 100), rows.slice(100)];
      const pageCount = count >= 100 ? 2 : 1;
      const replies = pages.slice(0, pageCount);
      const read = reader(replies, calls);
      const expectedCalls = replies.map((_, index) => [`${ISSUE_PAGE}${index + 1}`]);

      expect(await run(auditDependencies(read))).toStrictEqual(
        report(['Reversed dependencies: 0']),
      );
      expect(calls).toStrictEqual(expectedCalls);
    }
  });

  it('[DRA-07] propagates an issue page failure instead of treating it as an empty scan', async () => {
    const calls: string[][] = [];
    const failure = new ToolIoError({ message: 'issue page unavailable', code: 'EIO' });
    const read = reader([failure], calls);

    expect(await run(auditDependencies(read))).toStrictEqual({ kind: 'failure', error: failure });
    expect(calls).toStrictEqual([[`${ISSUE_PAGE}1`]]);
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
    expect(calls).toStrictEqual([[`${ISSUE_PAGE}1`], [DEPENDENCY_PAGE(82)], [DEPENDENCY_PAGE(91)]]);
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
      [`${ISSUE_PAGE}1`],
      [DEPENDENCY_PAGE(82)],
      [`${ISSUE_PAGE}1`],
      [DEPENDENCY_PAGE(82)],
    ]);
  });

  it('[DRA-10] emits each distinct pair once and ignores a PR endpoint and a self edge', async () => {
    const calls: string[][] = [];
    const read = reader(
      [
        [
          issue(1, 'Depends on: #2 #1 #2'),
          issue(2, null),
          issue(3, 'Depends on: #4', {
            pull_request: { url: 'https://api.github.com/repos/better-effect/effect/pulls/3' },
          }),
          issue(4, null),
        ],
        [blocker(1)],
      ],
      calls,
    );

    expect(await run(auditDependencies(read))).toStrictEqual(
      report(['Reversed dependencies: 1', reversed(1, 2)]),
    );
    expect(calls).toStrictEqual([[`${ISSUE_PAGE}1`], [DEPENDENCY_PAGE(2)]]);
  });

  it('[DRA-11] aborts when cancellation arrives during the final blocker page read', async () => {
    const calls: string[][] = [];
    const stopped = cancellation();
    const read: Read = (args) => {
      calls.push([...args]);
      return op<{ errors: ToolIoError }>('dependency-audit-read')(async () => {
        await Promise.resolve();
        if (args[0] === DEPENDENCY_PAGE(82)) stopped.abort('stop after final blocker page');
        const reply =
          args[0] === `${ISSUE_PAGE}1`
            ? [issue(17, 'Depends on: #82'), issue(82, null)]
            : [blocker(17)];
        return JSON.stringify(reply);
      });
    };

    expect(await run(auditDependencies(read), {}, { signal: stopped.signal })).toStrictEqual({
      kind: 'aborted',
      reason: 'stop after final blocker page',
    });
    expect(calls).toStrictEqual([[`${ISSUE_PAGE}1`], [DEPENDENCY_PAGE(82)]]);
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
      [`${ISSUE_PAGE}1`],
      [`${ISSUE_PAGE}2`],
      [DEPENDENCY_PAGE(900, 1)],
      [DEPENDENCY_PAGE(900, 2)],
    ]);
  });

  it('[DRA-13] reads every anchored grammar form and ignores prose, missing colons and later fields', async () => {
    const calls: string[][] = [];
    const read = reader(
      [
        [
          issue(
            30,
            '- **Depends on:**   #40 (related #41)\r\n> depends on: #42\r\nDepends On: #43\nprose Depends on: #44\nDepends on #45\n**Blocks:** #46',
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
      [`${ISSUE_PAGE}1`],
      [DEPENDENCY_PAGE(40)],
      [DEPENDENCY_PAGE(41)],
      [DEPENDENCY_PAGE(42)],
      [DEPENDENCY_PAGE(43)],
    ]);
  });
});
