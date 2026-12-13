import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import {
  choose,
  EXIT_PASS,
  EXIT_USAGE,
  NOTHING,
  OWN_HINT,
  parseOptions,
  run,
  USAGE,
  vendorOf,
} from '../../../packages/tools/pick/src/index.ts';
import type {
  Blocker,
  Board,
  Comment,
  Details,
  Issue,
  PullRequest,
  Sources,
  Worker,
} from '../../../packages/tools/pick/src/index.ts';

const NOW = Date.parse('2026-12-12T20:00:00Z');
const FUTURE = '2026-12-12T20:30:00Z';
const PAST = '2026-12-12T19:00:00Z';
const LUNA: Worker = {
  id: 'worker-1',
  model: 'gpt-6-luna',
  vendor: 'OpenAI',
  states: ['plan', 'plan-review', 'red', 'red-review', 'green', 'code-review', 'merge'],
};

function issue(
  number: number,
  labels: readonly string[],
  createdAt = '2026-12-01',
  blockedBy = 0,
  blocking = 0,
): Issue {
  return {
    number,
    title: `issue ${String(number)}`,
    labels,
    createdAt,
    body: '',
    blockedBy,
    blocking,
  };
}

function pull(number: number, issueNumber: number, draft = false): PullRequest {
  return {
    number,
    draft,
    branch: `issue-${String(issueNumber)}`,
    headSha: `sha-${String(number)}`,
    body: `Closes #${String(issueNumber)}`,
  };
}

function board(
  issues: readonly Issue[],
  pulls: readonly PullRequest[] = [],
  refs: readonly string[] = [],
): Board {
  return { issues, pulls, claimRefs: new Set(refs), now: NOW };
}

function details(
  comments: ReadonlyMap<number, readonly Comment[]> = new Map(),
  running: readonly string[] = [],
  blockers: ReadonlyMap<number, readonly Blocker[]> = new Map(),
): Details {
  return {
    comments: (number) => comments.get(number) ?? [],
    checksDone: (sha) => !running.includes(sha),
    blockers: (number) => blockers.get(number) ?? [],
  };
}

function said(createdAt: string, body: string): Comment {
  return { createdAt, body };
}

const numbers = (picked: readonly { number: number }[]): readonly number[] =>
  picked.map((item) => item.number);

describe('pick', () => {
  it('[PK-01] lists by priority first, then an issue with an open PR before one without, then the oldest', () => {
    const issues = [
      issue(1, ['stage:plan', 'priority:P2'], '2026-11-01'),
      issue(2, ['stage:plan', 'priority:P0'], '2026-12-05'),
      issue(3, ['stage:red', 'priority:P3']),
      issue(4, ['stage:plan', 'priority:P0'], '2026-12-01'),
    ];
    expect(numbers(choose(board(issues, [pull(30, 3)]), LUNA, details()))).toStrictEqual([
      4, 2, 1, 3,
    ]);
  });

  it('[PK-02] skips an issue that waits on a person, is a polish, tracking or epic issue, or is in a state the worker does not take', () => {
    const issues = [
      issue(1, ['stage:plan', 'wait:owner']),
      issue(2, ['stage:green']),
      issue(3, ['stage:plan']),
      issue(4, ['stage:plan', 'kind:process-polish']),
      issue(5, ['stage:plan', 'epic']),
    ];
    const planner: Worker = { ...LUNA, states: ['plan'] };
    expect(numbers(choose(board(issues), planner, details()))).toStrictEqual([3]);
  });

  it('[PK-03] skips an issue that GitHub shows as blocked, except an author state whose open blockers are all decisions', () => {
    const issues = [
      issue(1, ['stage:plan'], '2026-12-01', 1),
      issue(2, ['stage:plan'], '2026-12-02', 1),
      issue(3, ['stage:plan-review'], '2026-12-03', 1),
    ];
    const blockers = new Map<number, readonly Blocker[]>([
      [1, [{ number: 9, open: true, labels: [] }]],
      [
        2,
        [
          { number: 8, open: true, labels: ['kind:decision'] },
          { number: 7, open: false, labels: [] },
        ],
      ],
      [3, [{ number: 8, open: true, labels: ['kind:decision'] }]],
    ]);
    expect(numbers(choose(board(issues), LUNA, details(new Map(), [], blockers)))).toStrictEqual([
      2,
    ]);
  });

  it('[PK-04] skips a live claim and offers a released or expired claim with a hint', () => {
    const issues = [issue(1, ['stage:plan']), issue(2, ['stage:plan']), issue(3, ['stage:plan'])];
    const comments = new Map([
      [
        1,
        [
          said(
            '2026-12-12T19:50',
            `CLAIM stage=plan worker=worker-3 model=claude-sonnet-5-5 lease-until=${FUTURE}`,
          ),
        ],
      ],
      [
        2,
        [
          said(
            '2026-12-12T19:50',
            `CLAIM stage=plan worker=worker-3 model=claude-sonnet-5-5 lease-until=${FUTURE}`,
          ),
          said(
            '2026-12-12T19:55',
            'RELEASED stage=plan worker=worker-3 lease-until=none reason=handoff',
          ),
        ],
      ],
      [
        3,
        [
          said(
            '2026-12-12T18:50',
            `CLAIM stage=plan worker=worker-3 model=claude-sonnet-5-5 lease-until=${PAST}`,
          ),
        ],
      ],
    ]);
    const refs = ['claim/plan-1', 'claim/plan-2', 'claim/plan-3'];
    const picked = choose(board(issues, [], refs), LUNA, details(comments));
    expect(numbers(picked)).toStrictEqual([2, 3]);
    expect(picked.every((item) => item.hint.includes('delete it'))).toBe(true);
  });

  it('[PK-05] skips a review of work by the same worker or by a model of the same vendor', () => {
    const issues = [
      issue(1, ['stage:plan-review']),
      issue(2, ['stage:plan-review']),
      issue(3, ['stage:plan-review']),
    ];
    const comments = new Map([
      [1, [said('2026-12-12T19:00', 'PLAN READY round=1 planner=worker-1 model=gpt-6-luna')]],
      [2, [said('2026-12-12T19:00', 'PLAN READY round=1 planner=vl-luna-2 model=gpt-6-luna')]],
      [3, [said('2026-12-12T19:00', 'PLAN READY round=1 planner=worker-5 model=grok-4.6')]],
    ]);
    expect(numbers(choose(board(issues), LUNA, details(comments)))).toStrictEqual([3]);
  });

  it('[PK-06] skips the implementation of an issue whose tests the worker wrote', () => {
    const issues = [issue(1, ['stage:green']), issue(2, ['stage:green'])];
    const comments = new Map([
      [
        1,
        [
          said(
            '2026-12-12T19:00',
            'RED READY round=1 worker=org/machine/worker-1 model=gpt-6-luna sha=abc',
          ),
        ],
      ],
      [
        2,
        [
          said(
            '2026-12-12T19:00',
            'RED READY round=1 worker=worker-4 model=claude-sonnet-5-5 sha=abc',
          ),
        ],
      ],
    ]);
    expect(numbers(choose(board(issues), LUNA, details(comments)))).toStrictEqual([2]);
  });

  it('[PK-07] skips a code review whose PR is a draft, has running checks or is missing', () => {
    const issues = [
      issue(1, ['stage:code-review']),
      issue(2, ['stage:code-review']),
      issue(3, ['stage:code-review']),
      issue(4, ['stage:code-review']),
    ];
    const pulls = [pull(10, 1, true), pull(20, 2), pull(30, 3)];
    expect(
      numbers(choose(board(issues, pulls), LUNA, details(new Map(), ['sha-20']))),
    ).toStrictEqual([3]);
  });

  it('[PK-08] prints at most the limit, says when nothing is free, and shows usage for bad arguments', () => {
    const issues = [1, 2, 3, 4, 5, 6, 7].map((number) => issue(number, ['stage:plan']));
    const sources = (listed: readonly Issue[]): Sources => ({
      board: () => ok(board(listed)),
      details: () => details(),
    });
    const args = ['--worker', 'worker-1', '--model', 'gpt-6-luna'];
    const full = run(args, sources(issues));
    expect(full.code).toBe(EXIT_PASS);
    expect(full.lines).toHaveLength(5);
    expect(full.lines[0]).toBe('#1 plan priority:P2 no-pr issue 1');
    expect(run(args, sources([])).lines).toStrictEqual([NOTHING]);
    expect(run(['--worker', 'worker-1'], sources(issues))).toStrictEqual({
      code: EXIT_USAGE,
      lines: [USAGE],
    });
    expect(vendorOf('claude-opus-5-5')).toBe('Anthropic');
  });
  it('[PK-09] reads dependencies from GitHub, not from the issue text, and lists an issue that blocks more first', () => {
    const issues = [
      { ...issue(1, ['stage:plan'], '2026-12-01'), body: '**Depends on:** #2934' },
      issue(2, ['stage:plan'], '2026-12-05', 0, 3),
      issue(3, ['stage:plan'], '2026-12-02', 2),
    ];
    expect(numbers(choose(board(issues), { ...LUNA, states: ['plan'] }, details()))).toStrictEqual([
      2, 1,
    ]);
  });

  it('[PK-10] lists the live claim of the worker first, with a hint to continue it', () => {
    const issues = [
      issue(1, ['stage:plan', 'priority:P0']),
      issue(2, ['stage:plan', 'priority:P3']),
    ];
    const comments = new Map([
      [
        2,
        [
          said(
            '2026-12-12T19:50',
            `CLAIM stage=plan worker=org/machine/worker-1 model=gpt-6-luna lease-until=${FUTURE}`,
          ),
        ],
      ],
    ]);
    const picked = choose(board(issues, [], ['claim/plan-2']), LUNA, details(comments));
    expect(numbers(picked)).toStrictEqual([2, 1]);
    expect(picked[0]?.hint).toBe(OWN_HINT);
  });
  it('[PK-11] puts a hotfix issue before a P0 PR, and a PR before an issue of the same priority', () => {
    const issues = [
      issue(1, ['stage:plan', 'priority:P0'], '2026-11-01'),
      issue(2, ['stage:red', 'priority:P0'], '2026-12-01'),
      issue(3, ['stage:plan', 'priority:hotfix'], '2026-12-10'),
    ];
    expect(numbers(choose(board(issues, [pull(20, 2)]), LUNA, details()))).toStrictEqual([3, 2, 1]);
  });
  it('[PK-12] reads a --states list as one comma word or as several words, as Nx passes it', () => {
    const base = ['--worker', 'worker-1', '--model', 'claude-sonnet-5-5'];
    const listed = [issue(1, ['stage:red']), issue(2, ['stage:green']), issue(3, ['stage:plan'])];
    const sources: Sources = { board: () => ok(board(listed)), details: () => details() };
    const numbersOf = (lines: readonly string[]): readonly string[] =>
      lines.map((line) => line.split(' ')[0] ?? '').toSorted();
    expect(parseOptions([...base, '--states', 'red,green'])?.worker.states).toStrictEqual([
      'red',
      'green',
    ]);
    expect(parseOptions([...base, '--states', 'red', 'green'])?.worker.states).toStrictEqual([
      'red',
      'green',
    ]);
    expect(parseOptions([...base, '--states', 'red', 'green,merge'])?.worker.states).toStrictEqual([
      'red',
      'green',
      'merge',
    ]);
    expect(numbersOf(run([...base, '--states', 'red,green'], sources).lines)).toStrictEqual([
      '#1',
      '#2',
    ]);
    expect(numbersOf(run([...base, '--states', 'red', 'green'], sources).lines)).toStrictEqual([
      '#1',
      '#2',
    ]);
    expect(parseOptions([...base, '--states'])).toBeUndefined();
    expect(parseOptions([...base, '--states', 'red', 'bogus'])).toBeUndefined();
    expect(parseOptions([...base, '--states', 'red,'])).toBeUndefined();
    expect(parseOptions(['--worker', 'a', 'b', '--model', 'claude-sonnet-5-5'])).toBeUndefined();
    expect(parseOptions(['x', ...base])).toBeUndefined();
    expect(run([...base, '--states'], sources)).toStrictEqual({ code: EXIT_USAGE, lines: [USAGE] });
  });
});
