import { describe, expect, it } from '@rstest/core';
import { ok, op, run as runOp } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  choose,
  pickReport,
  PICK_LIMIT,
  candidates,
  DEFAULT_LIMIT,
  EXIT_FAILURE,
  EXIT_PASS,
  EXIT_USAGE,
  lineOf,
  NO_TOKEN,
  NOTHING,
  APPROVED_HINT,
  OWN_HINT,
  parseOptions,
  pick,
  tokenOf,
  USAGE,
  vendorOf,
  vendorRulesOf,
} from '../src/index.ts';
import { isConflicted } from '../src/model.ts';
import { NO_TRUSTED_LOGINS } from '../src/acting-login.ts';
import { isTrustedAuthor, TRUSTED_ASSOCIATIONS } from '../src/author-trust.ts';
import { loadBoard, trackerDetails } from '../src/tracker.ts';
import { COMMENT_FIELDS, PULL_FIELDS, toPull } from '../src/tracker-rows.ts';
import { withSignals } from '../src/pull-signals.ts';
import { BOARD_MAX_AGE } from '../src/cache.ts';
import { PickError } from '../src/gh-support.ts';
import type {
  Blocker,
  HeldLimits,
  Board,
  Cache,
  Comment,
  Details,
  GhFailure,
  Issue,
  Outcome,
  Pick,
  PullRequest,
  Sources,
  Worker,
} from '../src/index.ts';
import { valueOf } from './support/results.ts';

const NOW = Date.parse('2026-12-12T20:00:00Z');
const FUTURE = '2026-12-12T20:30:00Z';
const PAST = '2026-12-12T19:00:00Z';
const EVERY_LINE = 100;
const MODELS_TEXT =
  '- Find the vendor by the start of the model id: `gpt-` is OpenAI, `claude-` is Anthropic, `grok-` is xAI, `deepseek-` is DeepSeek, `glm-` is Z.ai.';
const RULES = vendorRulesOf(MODELS_TEXT);
const LUNA: Worker = {
  id: 'worker-1',
  model: 'gpt-6-luna',
  vendor: 'OpenAI',
  states: ['plan', 'plan-review', 'red', 'red-review', 'green', 'code-review', 'merge'],
  vendorRules: RULES,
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
    trusted: true,
    sameRepository: true,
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

function failing(message: string): Op<never, GhFailure> {
  return op<{ errors: GhFailure }>('failing')(async (ctx) =>
    Promise.resolve(ctx.fail(new PickError({ message }))),
  );
}

const WIP = { plan: 15, code: 10 };

async function chosen(
  found: Board,
  worker: Worker,
  from: Details,
  limit?: number,
  wip?: HeldLimits,
): Promise<readonly Pick[]> {
  return valueOf(await runOp(choose(found, worker, from, limit, undefined, undefined, wip)));
}

async function outcomeOf(args: readonly string[], sources?: Sources): Promise<Outcome> {
  return valueOf(await runOp(pick(args, sources)));
}

function details(
  comments: ReadonlyMap<number, readonly Comment[]> = new Map(),
  running: readonly string[] = [],
  blockers: ReadonlyMap<number, readonly Blocker[]> = new Map(),
): Details {
  return {
    comments: (number) => resolved(comments.get(number) ?? []),
    checksDone: (sha) => resolved(!running.includes(sha)),
    blockers: (number) => resolved(blockers.get(number) ?? []),
  };
}

function said(createdAt: string, body: string): Comment {
  const zoned = createdAt.endsWith('Z') ? createdAt : `${createdAt}Z`;
  return { createdAt: zoned, body, trusted: true };
}

const numbers = (picked: readonly { number: number }[]): readonly number[] =>
  picked.map((item) => item.number);
const distinct = (picked: readonly { number: number }[]): readonly number[] => [
  ...new Set(numbers(picked)),
];

describe('pick', () => {
  it('[PK-01] lists an issue with an open PR first, then by priority, then the oldest', async () => {
    const issues = [
      issue(1, ['stage:plan', 'priority:P2'], '2026-11-01'),
      issue(2, ['stage:plan', 'priority:P0'], '2026-12-05'),
      issue(3, ['stage:red', 'priority:P3'], undefined, 0, 1),
      issue(4, ['stage:plan', 'priority:P0'], '2026-12-01'),
    ];
    expect(numbers(await chosen(board(issues, [pull(30, 3)]), LUNA, details()))).toStrictEqual([
      3, 4, 2, 1,
    ]);
  });

  it('[PK-02] skips an issue that waits on a person, is a polish, tracking or epic issue, or is in a state the worker does not take', async () => {
    const issues = [
      issue(1, ['stage:plan', 'wait:owner']),
      issue(2, ['stage:green']),
      issue(3, ['stage:plan']),
      issue(4, ['stage:plan', 'kind:process-polish']),
      issue(5, ['stage:plan', 'epic']),
    ];
    const planner: Worker = { ...LUNA, states: ['plan'] };
    expect(numbers(await chosen(board(issues), planner, details()))).toStrictEqual([3]);
  });

  it('[PK-03] skips an issue that GitHub shows as blocked, except an author state whose open blockers are all decisions', async () => {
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
    expect(
      numbers(await chosen(board(issues), LUNA, details(new Map(), [], blockers))),
    ).toStrictEqual([2]);
  });

  it('[PK-04] skips a live claim and offers a released or expired claim with a hint', async () => {
    const issues = [issue(1, ['stage:plan']), issue(2, ['stage:plan']), issue(3, ['stage:plan'])];
    const comments = new Map([
      [
        1,
        [
          said(
            '2026-12-12T19:50Z',
            `CLAIM stage=plan worker=worker-3 model=claude-sonnet-5-5 lease-until=${FUTURE}`,
          ),
        ],
      ],
      [
        2,
        [
          said(
            '2026-12-12T19:50Z',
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
    const picked = await chosen(board(issues, [], refs), LUNA, details(comments));
    expect(numbers(picked)).toStrictEqual([2, 3]);
    expect(picked.every((item) => item.hint.includes('delete it'))).toBe(true);
  });

  it('[PK-05] skips a review of work by the same worker or by a model of the same vendor', async () => {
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
    expect(distinct(await chosen(board(issues), LUNA, details(comments)))).toStrictEqual([3]);
  });

  it('[PK-05B] a worker that may review work of its own vendor gets the review of another worker of that vendor, and never the review of its own work (valid, invalid)', async () => {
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
    const waived = { ...LUNA, sameVendorAllowed: true };
    expect(distinct(await chosen(board(issues), waived, details(comments)))).toStrictEqual([2, 3]);
    const plain = { ...LUNA, sameVendorAllowed: false };
    expect(distinct(await chosen(board(issues), plain, details(comments)))).toStrictEqual([3]);
  });

  it('[PK-06] skips the implementation of an issue whose tests the worker wrote', async () => {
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
    expect(numbers(await chosen(board(issues), LUNA, details(comments)))).toStrictEqual([2]);
  });

  it('[PK-07] skips a code review whose PR is a draft, has running checks or is missing', async () => {
    const issues = [
      issue(1, ['stage:code-review']),
      issue(2, ['stage:code-review']),
      issue(3, ['stage:code-review']),
      issue(4, ['stage:code-review']),
    ];
    const pulls = [pull(10, 1, true), pull(20, 2), pull(30, 3)];
    expect(
      distinct(await chosen(board(issues, pulls), LUNA, details(new Map(), ['sha-20']))),
    ).toStrictEqual([3]);
  });

  it('[PK-08] prints at most the limit, says when nothing is free, and shows usage for bad arguments', async () => {
    const issues = [1, 2, 3, 4, 5, 6, 7].map((number) => issue(number, ['stage:plan']));
    const sources = (listed: readonly Issue[]): Sources => ({
      board: () => resolved(board(listed)),
      details: () => details(),
      vendorRules: () => RULES,
    });
    const args = ['--worker', 'worker-1', '--model', 'gpt-6-luna'];
    const full = await outcomeOf(args, sources(issues));
    expect(full.code).toBe(EXIT_PASS);
    expect(full.lines).toHaveLength(5);
    expect(full.lines[0]).toBe('#1 plan priority:P2 no-pr issue 1');
    expect((await outcomeOf(args, sources([]))).lines).toStrictEqual([NOTHING]);
    expect(await outcomeOf(['--worker', 'worker-1'], sources(issues))).toStrictEqual({
      code: EXIT_USAGE,
      lines: [USAGE],
    });
    expect(vendorOf('claude-opus-5-5', RULES)).toBe('Anthropic');
    expect(vendorOf('claude-opus-5-5', [])).toBe('claude-opus-5-5');
  });
  it('[PK-09] reads dependencies from GitHub, not from the issue text, and lists an issue that blocks more first', async () => {
    const issues = [
      {
        ...issue(1, ['stage:plan'], '2026-12-01'),
        body: '**Depends on:** #2934',
      },
      issue(2, ['stage:plan'], '2026-12-05', 0, 3),
      issue(3, ['stage:plan'], '2026-12-02', 2),
    ];
    expect(
      numbers(await chosen(board(issues), { ...LUNA, states: ['plan'] }, details())),
    ).toStrictEqual([2, 1]);
  });

  it('[PK-10] lists the live claim of the worker first, with a hint to continue it', async () => {
    const issues = [
      issue(1, ['stage:plan', 'priority:P0']),
      issue(2, ['stage:plan', 'priority:P3'], undefined, 0, 1),
    ];
    const comments = new Map([
      [
        2,
        [
          said(
            '2026-12-12T19:50Z',
            `CLAIM stage=plan worker=org/machine/worker-1 model=gpt-6-luna lease-until=${FUTURE}`,
          ),
        ],
      ],
    ]);
    const picked = await chosen(board(issues, [], ['claim/plan-2']), LUNA, details(comments));
    expect(numbers(picked)).toStrictEqual([2, 1]);
    expect(picked[0]?.hint).toBe(OWN_HINT);
  });
  it('[PK-11] puts a P0 PR before a hotfix issue without a PR, and a hotfix issue before a P0 issue', async () => {
    const issues = [
      issue(1, ['stage:plan', 'priority:P0'], '2026-11-01'),
      issue(2, ['stage:red', 'priority:P0'], '2026-12-01'),
      issue(3, ['stage:plan', 'priority:hotfix'], '2026-12-10'),
    ];
    expect(numbers(await chosen(board(issues, [pull(20, 2)]), LUNA, details()))).toStrictEqual([
      2, 3, 1,
    ]);
  });
  it('[PK-25] lists the stage that is closest to done first inside one priority, with and without a PR', async () => {
    const issues = [
      issue(1, ['stage:plan', 'priority:P1'], '2026-11-01'),
      issue(2, ['stage:plan-review', 'priority:P1'], '2026-11-02'),
      issue(3, ['stage:red', 'priority:P1'], '2026-11-03'),
      issue(4, ['stage:green', 'priority:P1'], '2026-11-04'),
      issue(5, ['stage:red', 'priority:P1'], '2026-11-05'),
      issue(6, ['stage:merge', 'priority:P1'], '2026-11-06'),
    ];
    const pulls = [pull(40, 4), pull(50, 5), pull(60, 6)];
    const comments = new Map([
      [2, [said(PAST, 'PLAN READY round=1 planner=worker-9 model=claude-sonnet-5-5')]],
      [6, [said(PAST, 'VERDICT: APPROVED\nROUND: 1\nstage=code-review reviewer=worker-9')]],
    ]);
    expect(
      distinct(await chosen(board(issues, pulls), LUNA, details(comments), EVERY_LINE)),
    ).toStrictEqual([6, 4, 5, 3, 2, 1]);
  });

  it('[PK-26] gives a PR line the priority of its issue: PR lines order by priority, then by stage', async () => {
    const issues = [
      issue(1, ['stage:green', 'priority:P2'], '2026-11-01'),
      issue(2, ['stage:red', 'priority:P1'], '2026-11-02'),
      issue(3, ['stage:green', 'priority:P1'], '2026-11-03'),
      issue(4, ['stage:plan', 'priority:hotfix'], '2026-11-04'),
    ];
    const pulls = [pull(10, 1), pull(20, 2), pull(30, 3)];
    expect(numbers(await chosen(board(issues, pulls), LUNA, details(), EVERY_LINE))).toStrictEqual([
      3, 2, 1, 4,
    ]);
  });

  it('[PK-27] holds new work behind every other line while the stages after it are full for the limits of the caller, but never P0 or hotfix', async () => {
    const reviews = Array.from({ length: WIP.plan }, (_unused, index) =>
      issue(100 + index, ['stage:plan-review', 'priority:P3'], undefined, 0, 1),
    );
    const full = [
      issue(1, ['stage:plan', 'priority:P1'], '2026-11-01'),
      issue(2, ['stage:plan', 'priority:P0'], '2026-11-02'),
      issue(3, ['stage:plan', 'priority:hotfix'], '2026-11-03'),
      ...reviews,
    ];
    const planner: Worker = { ...LUNA, states: ['plan', 'plan-review'] };
    const listed = numbers(await chosen(board(full), planner, details(), EVERY_LINE, WIP));
    expect(listed.slice(0, 2)).toStrictEqual([3, 2]);
    expect(listed.at(-1)).toBe(1);
    const under = [full[0], ...reviews.slice(1)].filter((item) => item !== undefined);
    expect(numbers(await chosen(board(under), planner, details(), EVERY_LINE, WIP))[0]).toBe(1);

    const queue = Array.from({ length: WIP.code }, (_unused, index) =>
      issue(200 + index, ['stage:green', 'priority:P3'], undefined, 0, 1),
    );
    const coder: Worker = { ...LUNA, states: ['red', 'green'] };
    const code = [issue(4, ['stage:red', 'priority:P1'], '2026-11-01'), ...queue];
    expect(numbers(await chosen(board(code), coder, details(), EVERY_LINE, WIP)).at(-1)).toBe(4);
    const waiting = queue.map((item) => ({ ...item, labels: [...item.labels, 'wait:owner'] }));
    const idle = [issue(4, ['stage:red', 'priority:P1'], '2026-11-01'), ...waiting];
    expect(numbers(await chosen(board(idle), coder, details(), EVERY_LINE, WIP))).toStrictEqual([
      4,
    ]);
  });

  it('[PK-28] still lists a held line when no other line is free for the worker', async () => {
    const reviews = Array.from({ length: WIP.plan }, (_unused, index) =>
      issue(100 + index, ['stage:plan-review', 'priority:P2']),
    );
    const planOnly: Worker = { ...LUNA, states: ['plan'] };
    const issues = [issue(1, ['stage:plan', 'priority:P2']), ...reviews];
    expect(numbers(await chosen(board(issues), planOnly, details(), undefined, WIP))).toStrictEqual(
      [1],
    );
  });

  it('[PK-29] lists a ready PR that conflicts with main before every other line, but not a draft', async () => {
    const issues = [
      issue(1, ['stage:green', 'priority:hotfix'], '2026-11-01'),
      issue(2, ['stage:red', 'priority:P3'], '2026-11-02', 0, 1),
      issue(3, ['stage:green', 'priority:P2'], '2026-11-03'),
      issue(4, ['stage:plan', 'priority:hotfix'], '2026-11-04'),
    ];
    const pulls = [pull(10, 1), pull(20, 2), pull(30, 3, true)];
    const conflicts = new Set([20, 30]);
    const found: Details = {
      ...details(),
      conflicted: (item) => resolved(conflicts.has(item.number)),
    };
    expect(numbers(await chosen(board(issues, pulls), LUNA, found, EVERY_LINE))).toStrictEqual([
      2, 1, 3, 4,
    ]);
    expect(numbers(await chosen(board(issues, pulls), LUNA, details(), EVERY_LINE))).toStrictEqual([
      1, 3, 2, 4,
    ]);
  });
});

describe('pick commands, tracker reads and reviewer eligibility', () => {
  it('[PK-30] reads only the merge state dirty as a conflict', () => {
    expect(isConflicted('dirty')).toBe(true);
    expect(isConflicted('dirty\n')).toBe(true);
    for (const state of ['clean', 'unknown', 'blocked', 'behind', 'unstable', 'draft', '']) {
      expect(isConflicted(state)).toBe(false);
    }
  });

  it('[PK-31] reads the merge state of a pull through the cache under its head, and reads dirty as a conflict and a failed read as none', async () => {
    function mergeStateCache(answer: Op<string, GhFailure>): {
      cache: Cache;
      call: { key?: string; maxAge?: number | undefined; handedLoader?: boolean };
    } {
      const call: { key?: string; maxAge?: number | undefined; handedLoader?: boolean } = {};
      const cache: Cache = {
        remember: (key, maxAge, load) => {
          call.key = key;
          call.maxAge = maxAge;
          call.handedLoader = typeof load === 'function';
          return answer;
        },
        stats: () => ({ hits: 0, calls: 1 }),
      };
      return { cache, call };
    }
    const pullOfIssue = pull(20, 2);
    const cachedKey = 'better-effect/effect/merge-state-20-sha-20';
    const empty = board([]);
    const conflictedOf = (cache: Cache): Details['conflicted'] =>
      trackerDetails('better-effect/effect', cache, 'token', empty, NO_TRUSTED_LOGINS).conflicted;
    const readConflict = async (cache: Cache): Promise<boolean | undefined> => {
      const read = conflictedOf(cache);
      return read === undefined ? undefined : valueOf(await runOp(read(pullOfIssue)));
    };
    const dirty = mergeStateCache(resolved('dirty'));
    expect(conflictedOf(dirty.cache)).toBeTypeOf('function');
    expect(await readConflict(dirty.cache)).toBe(true);
    expect(dirty.call.key).toBe(cachedKey);
    expect(dirty.call.maxAge).toBe(BOARD_MAX_AGE);
    expect(dirty.call.handedLoader).toBe(true);
    const clean = mergeStateCache(resolved('clean'));
    expect(await readConflict(clean.cache)).toBe(false);
    expect(clean.call.key).toBe(cachedKey);
    const failed = mergeStateCache(failing('gh api repos/better-effect/effect/pulls/20: failed'));
    expect(await readConflict(failed.cache)).toBe(false);
    expect(failed.call.key).toBe(cachedKey);
  });

  it('[PK-12] reads a --states list as one comma word or as several words, as Nx passes it', async () => {
    const base = ['--worker', 'worker-1', '--model', 'claude-sonnet-5-5'];
    const listed = [issue(1, ['stage:red']), issue(2, ['stage:green']), issue(3, ['stage:plan'])];
    const sources: Sources = {
      board: () => resolved(board(listed)),
      details: () => details(),
    };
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
    expect(
      numbersOf((await outcomeOf([...base, '--states', 'red,green'], sources)).lines),
    ).toStrictEqual(['#1', '#2']);
    expect(
      numbersOf((await outcomeOf([...base, '--states', 'red', 'green'], sources)).lines),
    ).toStrictEqual(['#1', '#2']);
    expect(parseOptions([...base, '--states'])).toBeUndefined();
    expect(parseOptions([...base, '--states', 'red', 'bogus'])).toBeUndefined();
    expect(parseOptions([...base, '--states', 'red,'])).toBeUndefined();
    expect(parseOptions(['--worker', 'a', 'b', '--model', 'claude-sonnet-5-5'])).toBeUndefined();
    expect(parseOptions(['x', ...base])).toBeUndefined();
    expect(await outcomeOf([...base, '--states'], sources)).toStrictEqual({
      code: EXIT_USAGE,
      lines: [USAGE],
    });
  });
  it('[PK-17] reads a live claim marker with no claim ref: the claim of another worker hides the item, the claim of the worker lists it first with the own hint', async () => {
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
        3,
        [
          said(
            '2026-12-12T19:50',
            `CLAIM stage=plan worker=worker-1 model=gpt-6-luna lease-until=${FUTURE}`,
          ),
        ],
      ],
    ]);
    const picked = await chosen(board(issues), LUNA, details(comments));
    expect(numbers(picked)).toStrictEqual([3, 2]);
    expect(picked[0]?.hint).toBe(OWN_HINT);
  });

  it('[PK-18][regression] skips a plan review whose newest plan-ready marker names the worker as planner', async () => {
    const issues = [issue(1, ['stage:plan-review']), issue(2, ['stage:plan-review'])];
    const comments = new Map([
      [1, [said('2026-12-12T19:00', 'PLAN READY round=2 planner=worker-1 model=claude-opus-5-5')]],
      [2, [said('2026-12-12T19:00', 'PLAN READY round=2 planner=worker-9 model=claude-opus-5-5')]],
    ]);
    expect(distinct(await chosen(board(issues), LUNA, details(comments)))).toStrictEqual([2]);
  });

  it('[PK-19] skips a review whose newest verdict that asks for changes, on the issue or its PR, is newer than its ready marker, but never a merge, and keeps a review with an approved verdict so that the repair line runs', async () => {
    const issues = [
      issue(1, ['stage:plan-review']),
      issue(2, ['stage:red-review']),
      issue(3, ['stage:code-review']),
      issue(4, ['stage:merge']),
    ];
    const pulls = [pull(20, 2), pull(30, 3), pull(40, 4)];
    const onIssue = new Map<number, readonly Comment[]>([
      [
        1,
        [
          said('2026-12-12T19:00', 'PLAN READY round=1 planner=worker-5 model=grok-4.6'),
          said('2026-12-12T19:10', 'VERDICT: APPROVED\nROUND: 1'),
        ],
      ],
      [
        2,
        [
          said(
            '2026-12-12T19:00',
            'RED READY round=1 worker=worker-4 model=claude-sonnet-5-5 sha=a',
          ),
        ],
      ],
      [
        3,
        [
          said('2026-12-12T18:00', 'VERDICT: CHANGES_REQUESTED\nROUND: 1'),
          said(
            '2026-12-12T19:00',
            'GREEN READY round=2 worker=worker-4 model=claude-sonnet-5-5 sha=b',
          ),
        ],
      ],
      [
        4,
        [
          said(
            '2026-12-12T19:00',
            'GREEN READY round=1 worker=worker-4 model=claude-sonnet-5-5 sha=c',
          ),
          said('2026-12-12T19:30', 'VERDICT: APPROVED\nROUND: 1'),
        ],
      ],
    ]);
    const onPull = new Map<number, readonly Comment[]>([
      [20, [said('2026-12-12T19:30', 'VERDICT: CHANGES_REQUESTED\nROUND: 1')]],
    ]);
    const both: Details = {
      ...details(),
      comments: (number, pullNumber) =>
        resolved([
          ...(onIssue.get(number) ?? []),
          ...(pullNumber === undefined ? [] : (onPull.get(pullNumber) ?? [])),
        ]),
    };
    expect(
      distinct(await chosen(board(issues, pulls), LUNA, both, EVERY_LINE)).toSorted(
        (left, right) => left - right,
      ),
    ).toStrictEqual([1, 3, 4]);
  });

  it('[PK-20][regression] keeps the last occurrence of a repeated flag', () => {
    const base = ['--worker', 'worker-1', '--model', 'gpt-6-luna'];
    expect(
      parseOptions([...base, '--states', 'red', '--states', 'green'])?.worker.states,
    ).toStrictEqual(['green']);
    expect(parseOptions([...base, '--limit', '1', '--limit', '2'])?.limit).toBe(2);
  });

  it('[PK-21] reads --no-cache as a fresh run, passes it to the sources, and adds the cache line as a note', async () => {
    const base = ['--worker', 'worker-1', '--model', 'gpt-6-luna'];
    expect(parseOptions([...base, '--no-cache'])?.fresh).toBe(true);
    expect(parseOptions(base)?.fresh).toBe(false);
    const seen: boolean[] = [];
    const sources: Sources = {
      board: (_repository, fresh) =>
        op('board')(async () => {
          seen.push(fresh === true);
          return Promise.resolve(board([issue(1, ['stage:plan'])]));
        }),
      details: () => details(),
      summary: () => 'cache: 3/2',
    };
    const outcome = await outcomeOf([...base, '--no-cache'], sources);
    expect(seen).toStrictEqual([true]);
    expect(outcome.notes).toStrictEqual(['cache: 3/2']);
  });

  it('[PK-22] takes GH_TOKEN, then GITHUB_TOKEN, then the token of gh auth, and names the fix when there is none', async () => {
    const auth = (token: string) => () => resolved(token);
    expect(await runOp(tokenOf({ GH_TOKEN: 'a', GITHUB_TOKEN: 'b' }, auth('c')))).toStrictEqual(
      ok('a'),
    );
    expect(await runOp(tokenOf({ GITHUB_TOKEN: 'b' }, auth('c')))).toStrictEqual(ok('b'));
    expect(await runOp(tokenOf({}, auth('c\n')))).toStrictEqual(ok('c'));
    const none = await runOp(tokenOf({ GH_TOKEN: '' }, auth('')));
    expect(none.kind).toBe('failure');
    expect(none.kind === 'failure' ? none.error.message : '').toBe(NO_TOKEN);
    const unreadable = await runOp(tokenOf({}, () => failing('gh auth token: not logged in')));
    expect(unreadable.kind === 'failure' ? unreadable.error.message : '').toBe(NO_TOKEN);
  });

  it('[PK-23] reads the comments of an item again with fresh only when its cached newest claim has an expired lease, and each item once', async () => {
    const issues = [issue(1, ['stage:plan']), issue(2, ['stage:plan']), issue(3, ['stage:plan'])];
    const reads: string[] = [];
    const other = 'CLAIM stage=plan worker=worker-3 model=claude-sonnet-5-5';
    const cached = new Map<number, readonly Comment[]>([
      [1, [said('2026-12-12T18:50', `${other} lease-until=${PAST}`)]],
      [
        2,
        [
          said('2026-12-12T18:50', `${other} lease-until=${PAST}`),
          said(
            '2026-12-12T18:55',
            'RELEASED stage=plan worker=worker-3 lease-until=none reason=handoff',
          ),
        ],
      ],
      [3, [said('2026-12-12T19:50', `${other} lease-until=${FUTURE}`)]],
    ]);
    const beaten = [
      {
        ...said('2026-12-12T18:50', `${other} lease-until=${FUTURE}`),
        updatedAt: '2026-12-12T19:55:00Z',
      },
    ];
    const recording: Details = {
      ...details(),
      comments: (number, _pull, fresh) =>
        op('comments')(async () => {
          reads.push(`${String(number)}:${String(fresh === true)}`);
          return Promise.resolve(
            fresh === true && number === 1 ? beaten : (cached.get(number) ?? []),
          );
        }),
    };
    const refs = ['claim/plan-1', 'claim/plan-2', 'claim/plan-3'];
    expect(numbers(await chosen(board(issues, [], refs), LUNA, recording))).toStrictEqual([2]);
    expect(reads.toSorted()).toStrictEqual(['1:false', '1:true', '2:false', '3:false']);
  });

  it('[PK-24] lists a code review again when a merge withdrawal is newer than the newest verdict, and also lists an approved verdict that no withdrawal follows so that the route can move it to merge', async () => {
    const issues = [issue(1, ['stage:code-review']), issue(2, ['stage:code-review'])];
    const ready = said(
      '2026-12-12T19:00',
      'GREEN READY round=1 worker=worker-4 model=claude-sonnet-5-5 sha=a',
    );
    const verdict = said('2026-12-12T19:10', 'VERDICT: APPROVED\nROUND: 1');
    const comments = new Map<number, readonly Comment[]>([
      [1, [ready, verdict, said('2026-12-12T19:20', 'MERGE WITHDRAWN: a new commit on the head')]],
      [2, [said('2026-12-12T18:50', 'MERGE WITHDRAWN: an older one'), ready, verdict]],
    ]);
    const picked = await chosen(board(issues, [pull(10, 1), pull(20, 2)]), LUNA, details(comments));
    expect(distinct(picked)).toStrictEqual([1, 2]);
    expect(picked.map((item) => item.hint)).toStrictEqual(['', '', '', '', APPROVED_HINT]);
  });

  it('[PK-32] reads the details of one item once in a run, reads again with fresh, and never keeps a failed read', async () => {
    const stamped = { ...issue(1, ['stage:plan']), updatedAt: '2026-12-12T19:00:00Z' };
    const found = board([stamped], [pull(20, 1)]);
    const rowLine = JSON.stringify({ created_at: '2026-12-12T19:00:00Z', body: 'hello' });
    function recording(answers: readonly Op<string, GhFailure>[]): {
      cache: Cache;
      keys: string[];
    } {
      const keys: string[] = [];
      const cache: Cache = {
        remember: (key) =>
          op<{ errors: GhFailure }>('remember')(async (ctx) => {
            const answer = answers[Math.min(keys.length, answers.length - 1)] ?? resolved('');
            keys.push(key);
            return ctx.use(answer);
          }),
        stats: () => ({ hits: 0, calls: keys.length }),
      };
      return { cache, keys };
    }
    const same = recording([resolved(rowLine)]);
    const fetched = trackerDetails(
      'better-effect/effect',
      same.cache,
      'token',
      found,
      NO_TRUSTED_LOGINS,
    );
    const first = valueOf(await runOp(fetched.comments(1, undefined)));
    expect(first).toStrictEqual([
      { createdAt: '2026-12-12T19:00:00Z', body: 'hello', trusted: false },
    ]);
    expect(valueOf(await runOp(fetched.comments(1, undefined)))).toStrictEqual(first);
    expect(same.keys).toHaveLength(1);
    valueOf(await runOp(fetched.comments(1, undefined, true)));
    expect(same.keys).toHaveLength(2);

    const flaky = recording([failing('gh api: HTTP 502'), resolved(rowLine)]);
    const again = trackerDetails(
      'better-effect/effect',
      flaky.cache,
      'token',
      found,
      NO_TRUSTED_LOGINS,
    );
    expect(valueOf(await runOp(again.comments(1, undefined)))).toStrictEqual([]);
    expect(valueOf(await runOp(again.comments(1, undefined)))).toHaveLength(1);
    expect(flaky.keys).toHaveLength(2);

    const merge = recording([resolved('dirty')]);
    const conflicts = trackerDetails(
      'better-effect/effect',
      merge.cache,
      'token',
      found,
      NO_TRUSTED_LOGINS,
    ).conflicted;
    expect(conflicts).toBeTypeOf('function');
    if (conflicts === undefined) return;
    expect(valueOf(await runOp(conflicts(pull(20, 1))))).toBe(true);
    expect(valueOf(await runOp(conflicts(pull(20, 1))))).toBe(true);
    expect(merge.keys).toHaveLength(1);
  });

  it('[PK-33] prints the lines of a released claim and an expired claim with their hint', async () => {
    const issues = [issue(1, ['stage:plan']), issue(2, ['stage:plan']), issue(3, ['stage:plan'])];
    const live = `CLAIM stage=plan worker=worker-3 model=claude-sonnet-5-5 lease-until=${FUTURE}`;
    const comments = new Map([
      [1, [said('2026-12-12T19:50', live)]],
      [
        2,
        [
          said('2026-12-12T19:50', live),
          said('2026-12-12T19:55', 'RELEASED stage=plan worker=worker-3 lease-until=none'),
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
    const picks = await chosen(board(issues, [], refs), LUNA, details(comments));
    expect(picks.map((item) => lineOf(item))).toStrictEqual([
      '#2 plan priority:P2 no-pr issue 2 (free claim ref: delete it, then claim)',
      '#3 plan priority:P2 no-pr issue 3 (free claim ref: delete it, then claim)',
    ]);
  });

  it('[PK-34] ends a run with code 0 when the board is read, 1 when it cannot be read, and 2 for bad arguments', async () => {
    const args = ['--worker', 'worker-1', '--model', 'gpt-6-luna'];
    const readable: Sources = {
      board: () => resolved(board([issue(1, ['stage:plan'])])),
      details: () => details(),
    };
    const unreadable: Sources = {
      board: () => failing('gh api repos/better-effect/effect/issues: HTTP 502'),
      details: () => details(),
      summary: () => 'cache: 0/1',
    };
    expect((await outcomeOf(args, readable)).code).toBe(EXIT_PASS);
    expect(await outcomeOf(args, unreadable)).toStrictEqual({
      code: EXIT_FAILURE,
      lines: ['pick: gh api repos/better-effect/effect/issues: HTTP 502'],
      notes: ['cache: 0/1'],
    });
    expect(await outcomeOf(['--worker'], readable)).toStrictEqual({
      code: EXIT_USAGE,
      lines: [USAGE],
    });
  });
});

const DECIDE_NOW = Date.parse('2026-12-16T08:00:00Z');
const DECIDER: Worker = {
  id: 'worker-1',
  model: 'gpt-6-luna',
  vendor: 'OpenAI',
  states: ['plan', 'plan-review', 'red', 'red-review', 'green', 'code-review', 'merge', 'decide'],
  vendorRules: RULES,
};
const OPEN_DECISION: Blocker = { number: 90, open: true, labels: ['kind:decision'] };
const CLOSED_DECISION: Blocker = { number: 91, open: false, labels: ['kind:decision'] };
const BLOCKED_RELEASE =
  'RELEASED stage=plan worker=worker-6 lease-until=none reason=blocked run=worker-6@20261215T174241Z';
const OLD_CLAIM =
  'CLAIM stage=plan worker=worker-6 model=gpt-6-luna lease-until=2026-12-15T18:19:19Z run=worker-6@20261215T174241Z';

function eligibleIssue(
  number: number,
  labels: readonly string[],
  body = '',
  blockedBy = 0,
  createdAt = '2026-12-01',
): Issue {
  return {
    number,
    title: `issue ${String(number)}`,
    labels,
    createdAt,
    body,
    blockedBy,
    blocking: 0,
  };
}

function decisionIssue(number: number, body: string, labels: readonly string[] = []): Issue {
  return eligibleIssue(number, ['kind:decision', 'stage:decide', ...labels], body);
}

function eligiblePull(number: number, issueNumber: number): PullRequest {
  return {
    number,
    draft: false,
    branch: `issue-${String(issueNumber)}`,
    headSha: `sha-${String(number)}`,
    body: `Closes #${String(issueNumber)}`,
    trusted: true,
    sameRepository: true,
  };
}

function eligibleBoard(issues: readonly Issue[], pulls: readonly PullRequest[] = []): Board {
  return { issues, pulls, claimRefs: new Set(), now: DECIDE_NOW };
}

function eligibleDetails(
  comments: ReadonlyMap<number, readonly Comment[]> = new Map(),
  blockers: ReadonlyMap<number, readonly Blocker[]> = new Map(),
): Details {
  return {
    comments: (number) => resolved(comments.get(number) ?? []),
    checksDone: () => resolved(true),
    blockers: (number) => resolved(blockers.get(number) ?? []),
  };
}

async function eligibleNumbers(
  found: Board,
  from: Details = eligibleDetails(),
): Promise<readonly number[]> {
  const result = await runOp(choose(found, DECIDER, from));
  const picks: readonly Pick[] = result.kind === 'ok' ? result.value : [];
  return [...new Set(picks.map((item) => item.number))];
}

describe('pick eligibility', () => {
  it('[PK-35] drops a decision line when the vendor of the worker asked it or is represented by its label, and keeps one for another vendor', async () => {
    const issues = [
      decisionIssue(1, 'Asker-vendor: OpenAI'),
      decisionIssue(2, 'Asker-vendor: Anthropic', ['picked-by:openai']),
      decisionIssue(3, 'Asker-vendor: Anthropic', ['picked-by:OpenAI']),
      decisionIssue(4, 'Asker-vendor: Anthropic', ['picked-by:xai']),
      decisionIssue(5, 'Context\n\nAsker-vendor: anthropic\n'),
    ];
    expect(await eligibleNumbers(eligibleBoard(issues))).toStrictEqual([4, 5]);
  });

  it('[PK-36] drops a decision line whose asker vendor is unknown, and reads two lines of one vendor as one asker vendor', async () => {
    const issues = [
      decisionIssue(1, 'No asker line'),
      decisionIssue(2, 'Asker-vendor: Anthropic\nAsker-vendor: xAI'),
      decisionIssue(3, 'Asker-vendor: Gemini'),
      decisionIssue(4, 'Asker-vendor: Anthropic\nAsker-vendor: Anthropic'),
    ];
    expect(await eligibleNumbers(eligibleBoard(issues))).toStrictEqual([4]);
  });

  it('[PK-37] drops an author line whose newest claim or released marker is a blocked release while an open decision blocks it', async () => {
    const issues = [
      eligibleIssue(1, ['stage:plan'], '', 1),
      eligibleIssue(2, ['stage:red'], '', 1),
      eligibleIssue(3, ['stage:green'], '', 1),
      eligibleIssue(4, ['stage:plan']),
    ];
    const comments = new Map<number, readonly Comment[]>([
      [
        1,
        [
          { createdAt: '2026-12-15T17:49:34Z', body: OLD_CLAIM, trusted: true },
          { createdAt: '2026-12-15T17:55:07Z', body: BLOCKED_RELEASE, trusted: true },
        ],
      ],
      [
        2,
        [
          {
            createdAt: '2026-12-15T17:55:07Z',
            body: BLOCKED_RELEASE.replace('plan', 'red'),
            trusted: true,
          },
        ],
      ],
      [
        3,
        [
          {
            createdAt: '2026-12-15T17:55:07Z',
            body: BLOCKED_RELEASE.replace('plan', 'green'),
            trusted: true,
          },
        ],
      ],
    ]);
    const blockers = new Map<number, readonly Blocker[]>([
      [1, [CLOSED_DECISION, OPEN_DECISION]],
      [2, [OPEN_DECISION]],
      [3, [OPEN_DECISION]],
    ]);
    expect(
      await eligibleNumbers(eligibleBoard(issues), eligibleDetails(comments, blockers)),
    ).toStrictEqual([4]);
  });

  it('[PK-38][regression] keeps an author line with a blocked release and no open decision blocker, a newer claim after the release, or another release reason', async () => {
    const issues = [
      eligibleIssue(1, ['stage:plan'], '', 0),
      eligibleIssue(2, ['stage:plan'], '', 1),
      eligibleIssue(3, ['stage:plan'], '', 1),
      eligibleIssue(4, ['stage:plan'], '', 1),
    ];
    const release = { createdAt: '2026-12-15T17:55:07Z', body: BLOCKED_RELEASE, trusted: true };
    const comments = new Map<number, readonly Comment[]>([
      [1, [release]],
      [2, [release]],
      [3, [release, { createdAt: '2026-12-15T18:00:00Z', body: OLD_CLAIM, trusted: true }]],
      [
        4,
        [
          {
            createdAt: '2026-12-15T17:55:07Z',
            body: BLOCKED_RELEASE.replace('blocked', 'stopped'),
            trusted: true,
          },
        ],
      ],
    ]);
    const blockers = new Map<number, readonly Blocker[]>([
      [2, [CLOSED_DECISION]],
      [3, [OPEN_DECISION]],
      [4, [OPEN_DECISION]],
    ]);
    expect(
      await eligibleNumbers(eligibleBoard(issues), eligibleDetails(comments, blockers)),
    ).toStrictEqual([1, 2, 3, 4]);
  });

  it('[PK-39] lists an eligible plan-review line within the limit when five lines the worker may not take sort before it', async () => {
    const issues = [
      eligibleIssue(1, ['stage:plan', 'priority:P0'], '', 1),
      eligibleIssue(2, ['stage:green', 'priority:P1'], '', 1),
      decisionIssue(3, 'Asker-vendor: OpenAI', ['priority:P1']),
      decisionIssue(4, 'No asker line', ['priority:P2']),
      decisionIssue(5, 'Asker-vendor: Anthropic', ['picked-by:openai', 'priority:P2']),
      eligibleIssue(6, ['stage:plan-review', 'priority:P2'], '', 0, '2026-12-10'),
    ];
    const comments = new Map<number, readonly Comment[]>([
      [1, [{ createdAt: '2026-12-15T17:55:07Z', body: BLOCKED_RELEASE, trusted: true }]],
      [
        2,
        [
          {
            createdAt: '2026-12-15T17:55:07Z',
            body: BLOCKED_RELEASE.replace('plan', 'green'),
            trusted: true,
          },
        ],
      ],
    ]);
    const blockers = new Map<number, readonly Blocker[]>([
      [1, [OPEN_DECISION]],
      [2, [OPEN_DECISION]],
    ]);
    const found = eligibleBoard(issues, [eligiblePull(11, 1), eligiblePull(12, 2)]);
    expect(DEFAULT_LIMIT).toBe(5);
    expect(await eligibleNumbers(found, eligibleDetails(comments, blockers))).toStrictEqual([6]);
  });

  it('[PK-40] a board with the ref claim/job-sweep gives the same picks as the board without it (valid)', async () => {
    const issues = [
      issue(1, ['stage:plan']),
      issue(2, ['stage:plan-review']),
      issue(3, ['stage:red']),
    ];
    const comments = new Map<number, readonly Comment[]>();
    const plain = await chosen(board(issues, [], ['claim/plan-1']), LUNA, details(comments));
    const withJobs = await chosen(
      board(issues, [], ['claim/plan-1', 'claim/job-sweep', 'claim/job-watch']),
      LUNA,
      details(comments),
    );
    expect(withJobs).toStrictEqual(plain);
    expect(numbers(withJobs)).not.toStrictEqual([]);
  });

  it('[PK-41] the same-vendor waiver offers a code review of work of the own vendor, but a merge of it stays refused (valid, invalid)', async () => {
    const issues = [issue(1, ['stage:code-review']), issue(2, ['stage:merge'])];
    const pulls = [pull(20, 1), pull(30, 2)];
    const comments = new Map<number, readonly Comment[]>([
      [1, [said(PAST, 'GREEN READY round=1 worker=worker-5 model=gpt-6-luna sha=a')]],
      [2, [said(PAST, 'GREEN READY round=1 worker=worker-5 model=gpt-6-luna sha=b')]],
    ]);
    const waived = { ...LUNA, sameVendorAllowed: true };
    expect(distinct(await chosen(board(issues, pulls), waived, details(comments)))).toStrictEqual([
      1,
    ]);
    const plain = { ...LUNA, sameVendorAllowed: false };
    expect(await chosen(board(issues, pulls), plain, details(comments))).toStrictEqual([]);
  });

  it('[PK-42] the same-vendor waiver leaves the merge of work of the own vendor refused when the merge is the only line (invalid)', async () => {
    const issues = [issue(2, ['stage:merge'])];
    const comments = new Map<number, readonly Comment[]>([
      [2, [said(PAST, 'GREEN READY round=1 worker=worker-5 model=gpt-6-luna sha=b')]],
    ]);
    const waived = { ...LUNA, sameVendorAllowed: true };
    expect(await chosen(board(issues, [pull(30, 2)]), waived, details(comments))).toStrictEqual([]);
  });

  it('[PK-43] the merge of work of another vendor is offered with and without the waiver (valid)', async () => {
    const issues = [issue(2, ['stage:merge'])];
    const comments = new Map<number, readonly Comment[]>([
      [2, [said(PAST, 'GREEN READY round=1 worker=worker-5 model=claude-sonnet-5-5 sha=b')]],
    ]);
    for (const sameVendorAllowed of [true, false]) {
      const found = await chosen(
        board(issues, [pull(30, 2)]),
        { ...LUNA, sameVendorAllowed },
        details(comments),
      );
      expect(numbers(found)).toStrictEqual([2]);
    }
  });

  it('[PK-44] the board asks GitHub for the label names of each open PR and reads them, and a row with no labels reads as no labels (valid, invalid)', () => {
    expect(PULL_FIELDS).toContain('labels: [.labels[].name]');
    const row = {
      number: 9,
      draft: false,
      branch: 'issue-7',
      sha: 'a',
      body: 'Closes #7',
      updated_at: 'x',
    };
    expect(
      toPull({ ...row, labels: ['stage:red', 'scope:tools'] }, NO_TRUSTED_LOGINS, 'o/r').labels,
    ).toStrictEqual(['stage:red', 'scope:tools']);
    expect(toPull(row, NO_TRUSTED_LOGINS, 'o/r').labels).toStrictEqual([]);
  });
});

function answering(answers: Readonly<Record<string, string>>): {
  readonly cache: Cache;
  readonly keys: string[];
} {
  const keys: string[] = [];
  const cache: Cache = {
    remember: (key) => {
      keys.push(key);
      return resolved(answers[key] ?? '');
    },
    stats: () => ({ hits: 0, calls: keys.length }),
  };
  return { cache, keys };
}

const BOT_PULL = JSON.stringify({
  number: 9,
  draft: false,
  branch: 'issue-7',
  sha: 'a',
  body: 'Closes #7',
  updated_at: '2026-12-12T19:00:00Z',
  login: 'octo-bot',
  author_association: 'NONE',
  head_repo: 'better-effect/effect',
});
const BOT_COMMENT = JSON.stringify({
  created_at: '2026-12-12T19:00:00Z',
  updated_at: '2026-12-12T19:30:00Z',
  body: 'VERDICT: APPROVED',
  login: 'octo-bot',
  author_association: 'NONE',
});

describe('trusted authors in the pick: unit tests generated from this BDD description: Given the pull and comment rows of GitHub with the login and the author association, When the pick loads the board and the details, Then each pull and comment says whether its author is trusted, a comment keeps its update time, the cache keys are of version 2, and a row of the old shape or with no association reads as untrusted', () => {
  it('[PKG-10] loadBoard and the comment details decode author_association, login and updated_at, and read the v3 pull key and the v2 comment key (valid)', async () => {
    const repository = 'better-effect/effect';
    const member = JSON.stringify({ ...JSON.parse(BOT_PULL), author_association: 'MEMBER' });
    const stub = answering({
      [`${repository}/board-pulls-v3`]: member,
      [`${repository}/comments-v2-9-2026-12-12T19:00:00Z`]: BOT_COMMENT,
    });
    const loaded = valueOf(await runOp(loadBoard(repository, 5, stub.cache, 'token', TRUST)));
    expect(loaded.pulls).toStrictEqual([
      {
        number: 9,
        draft: false,
        branch: 'issue-7',
        headSha: 'a',
        body: 'Closes #7',
        labels: [],
        updatedAt: '2026-12-12T19:00:00Z',
        trusted: true,
        sameRepository: true,
      },
    ]);
    expect(stub.keys.toSorted()).toStrictEqual(
      [
        `${repository}/board-issues`,
        `${repository}/board-pulls-v3`,
        `${repository}/board-claims`,
        `${repository}/board-heads`,
      ].toSorted(),
    );
    const read = trackerDetails(repository, stub.cache, 'token', loaded, TRUST);
    expect(valueOf(await runOp(read.comments(9, undefined)))).toStrictEqual([
      {
        createdAt: '2026-12-12T19:00:00Z',
        updatedAt: '2026-12-12T19:30:00Z',
        body: 'VERDICT: APPROVED',
        trusted: true,
      },
    ]);
    expect(stub.keys.at(-1)).toBe(`${repository}/comments-v2-9-2026-12-12T19:00:00Z`);
    expect(PULL_FIELDS).toContain(
      'login: .user.login, author_association, head_repo: .head.repo.full_name',
    );
    expect(COMMENT_FIELDS).toContain('updated_at');
    expect(COMMENT_FIELDS).toContain('login: .user.login, author_association');
  });

  it('[PKG-11] a cache row under the old key is not read, and a v2 row with no association reads as untrusted (exceptional)', async () => {
    const repository = 'better-effect/effect';
    const oldRow = JSON.stringify({ ...JSON.parse(BOT_PULL), login: 'alice' });
    const bare = JSON.stringify({ number: 9, draft: false, branch: 'b', sha: 's', body: '' });
    const stub = answering({
      [`${repository}/board-pulls`]: oldRow,
      [`${repository}/board-pulls-v3`]: bare,
    });
    const loaded = valueOf(await runOp(loadBoard(repository, 5, stub.cache, 'token', TRUST)));
    expect(stub.keys).not.toContain(`${repository}/board-pulls`);
    expect(loaded.pulls.map((each) => each.trusted)).toStrictEqual([false]);
    const board9 = board([], [pull(9, 7)]);
    const noTrusted = answering({
      [`${repository}/comments-v2-9-`]: JSON.stringify({ created_at: 'x', body: 'b' }),
    });
    const read = trackerDetails(repository, noTrusted.cache, 'token', board9, TRUST);
    expect(valueOf(await runOp(read.comments(9, undefined)))).toStrictEqual([
      { createdAt: 'x', body: 'b', trusted: false },
    ]);
  });

  it('[PKG-13] the pick CLI sources list no trusted login, so a NONE author of a login that a config lists stays untrusted there (invalid)', async () => {
    const repository = 'better-effect/effect';
    const stub = answering({ [`${repository}/board-pulls-v3`]: BOT_PULL });
    const plain = valueOf(
      await runOp(loadBoard(repository, 5, stub.cache, 'token', NO_TRUSTED_LOGINS)),
    );
    expect(plain.pulls.map((each) => each.trusted)).toStrictEqual([false]);
    const listed = valueOf(await runOp(loadBoard(repository, 5, stub.cache, 'token', TRUST)));
    expect(listed.pulls.map((each) => each.trusted)).toStrictEqual([true]);
  });
});

const TRUST = Object.freeze({ trustedLogins: Object.freeze(['Octo-Bot', 'dev2']) });

describe('author-trust: unit tests generated from this BDD description: Given the login and the author association of a comment, a review or a pull request and the trusted logins of the config, When the runner asks whether the author is trusted, Then the associations OWNER, MEMBER and COLLABORATOR and every listed login in any case are trusted, every other author is not, and an empty login is never trusted', () => {
  it('[PK-60] the associations of the team and a login of the config in another case are trusted (valid)', () => {
    expect(TRUSTED_ASSOCIATIONS).toEqual(['OWNER', 'MEMBER', 'COLLABORATOR']);
    for (const association of TRUSTED_ASSOCIATIONS)
      expect(isTrustedAuthor({ login: 'someone', association }, NO_TRUSTED_LOGINS)).toBe(true);
    expect(isTrustedAuthor({ login: 'member', association: 'member' }, NO_TRUSTED_LOGINS)).toBe(
      true,
    );
    expect(isTrustedAuthor({ login: 'octo-bot', association: 'NONE' }, TRUST)).toBe(true);
    expect(isTrustedAuthor({ login: 'DEV2', association: 'NONE' }, TRUST)).toBe(true);
  });

  it('[PK-61] an outsider, a contributor, an unknown association and an unlisted login are not trusted (invalid)', () => {
    for (const association of ['NONE', 'CONTRIBUTOR', 'FIRST_TIME_CONTRIBUTOR', 'MANNEQUIN', ''])
      expect(isTrustedAuthor({ login: 'someone', association }, TRUST)).toBe(false);
    expect(isTrustedAuthor({ login: 'octo', association: 'NONE' }, TRUST)).toBe(false);
    expect(isTrustedAuthor({ login: 'octo-bot-2', association: 'NONE' }, TRUST)).toBe(false);
  });

  it('[PK-62] an empty login is never trusted, even with the association of a member or a blank entry in the list (exceptional)', () => {
    expect(isTrustedAuthor({ login: '', association: 'OWNER' }, NO_TRUSTED_LOGINS)).toBe(false);
    expect(
      isTrustedAuthor({ login: '', association: 'NONE' }, { trustedLogins: Object.freeze(['']) }),
    ).toBe(false);
    expect(NO_TRUSTED_LOGINS.trustedLogins).toEqual([]);
  });

  it('[PK-102] a plan-review limit of 3 holds new plans behind the other lines when 3 reviews wait (valid)', async () => {
    const reviews = Array.from({ length: 3 }, (_unused, index) =>
      issue(100 + index, ['stage:plan-review', 'priority:P3'], undefined, 0, 1),
    );
    const full = [
      issue(1, ['stage:plan', 'priority:P1'], '2026-11-01'),
      issue(2, ['stage:plan-review', 'priority:P3'], '2026-11-02', 0, 1),
      ...reviews,
    ];
    const planner: Worker = { ...LUNA, states: ['plan', 'plan-review'] };
    const held = numbers(await chosen(board(full), planner, details(), EVERY_LINE, { plan: 3 }));
    expect(held.at(-1)).toBe(1);
    const free = numbers(await chosen(board(full), planner, details(), EVERY_LINE));
    expect(free[0]).toBe(1);
  });

  it('[PK-103] a code limit of 2 holds new red work behind the queue, and a limit left out keeps 10 (valid)', async () => {
    const queue = Array.from({ length: 2 }, (_unused, index) =>
      issue(200 + index, ['stage:green', 'priority:P3'], undefined, 0, 1),
    );
    const coder: Worker = { ...LUNA, states: ['red', 'green'] };
    const code = [issue(4, ['stage:red', 'priority:P1'], '2026-11-01'), ...queue];
    expect(
      numbers(await chosen(board(code), coder, details(), EVERY_LINE, { code: 2 })).at(-1),
    ).toBe(4);
    expect(numbers(await chosen(board(code), coder, details(), EVERY_LINE, { plan: 1 }))[0]).toBe(
      4,
    );
  });

  it('[PK-104] an undefined limit holds nothing, a P0 line is never held, and a limit of 15 holds (exceptional)', async () => {
    const reviews = Array.from({ length: WIP.plan }, (_unused, index) =>
      issue(100 + index, ['stage:plan-review', 'priority:P3'], undefined, 0, 1),
    );
    const planner: Worker = { ...LUNA, states: ['plan', 'plan-review'] };
    const issues = [
      issue(1, ['stage:plan', 'priority:P1'], '2026-11-01'),
      issue(2, ['stage:plan', 'priority:P0'], '2026-11-02'),
      ...reviews,
    ];
    const same = numbers(await chosen(board(issues), planner, details(), EVERY_LINE, WIP));
    expect(same.at(-1)).toBe(1);
    expect(same[0]).toBe(2);
    const loose = numbers(
      await chosen(board(issues), planner, details(), EVERY_LINE, { plan: undefined }),
    );
    expect(loose.at(-1)).not.toBe(1);
  });
});

describe('limits of the pick command: unit tests generated from this BDD description: Given the flag --limits with a file, When the pick command runs, Then it reads the WIP limits of that file, and with no reader it holds nothing', () => {
  it('[PK-120] the limits of the named file hold new work, and no reader and a file with no limit hold nothing (valid, exceptional)', async () => {
    const issues = [
      issue(1, ['stage:red', 'priority:P1'], '2026-11-01'),
      issue(2, ['stage:green', 'priority:P3'], '2026-11-02', 0, 1),
    ];
    const asked: (string | undefined)[] = [];
    const base: Sources = {
      board: () => resolved(board(issues)),
      details: () => details(),
      vendorRules: () => RULES,
    };
    const full = (file: string | undefined): HeldLimits => {
      asked.push(file);
      return { code: 1 };
    };
    const args = ['--worker', 'w', '--model', 'gpt-6-luna', '--states', 'red,green'];
    const first = async (sources: Sources): Promise<string | undefined> =>
      (await outcomeOf([...args, '--limits', 'limits.md'], sources)).lines[0];
    expect(await first({ ...base, heldLimits: full })).toContain('#2 green');
    expect(asked).toStrictEqual(['limits.md']);
    expect(await first(base)).toContain('#1 red');
    expect(await first({ ...base, heldLimits: () => ({}) })).toContain('#1 red');
  });
});

describe('picker decision trace', () => {
  it('reports the actual first exclusion and keeps the original order and read limit', async () => {
    const found = board(
      [
        issue(1, ['priority:hotfix']),
        issue(2, ['stage:merge', 'priority:P1']),
        issue(3, ['stage:green', 'priority:P2']),
        issue(4, ['stage:plan', 'priority:P1']),
        issue(5, ['stage:plan', 'wait:owner']),
      ],
      [pull(22, 2, true), pull(33, 3)],
    );
    const skipped = new Map<number, string>();
    const picks = valueOf(
      await runOp(
        choose(found, LUNA, details(), 1, {
          skip: (id, why) => {
            skipped.set(id, why);
          },
          conflict: () => undefined,
        }),
      ),
    );
    expect(picks).toStrictEqual(await chosen(found, LUNA, details(), 1));
    expect(numbers(picks)).toEqual([3]);
    expect([...skipped]).toEqual([
      [1, 'No stage label'],
      [5, 'Waiting for owner'],
      [2, 'PR is a draft'],
    ]);
  });
});

describe('shared candidate order', () => {
  it('ignores vendor history without bypassing shared routing gates', () => {
    const found = board([
      issue(1, ['stage:plan', 'picked-by:openai']),
      issue(2, ['stage:green', 'wait:owner']),
      issue(3, ['priority:hotfix']),
      issue(4, ['stage:plan', 'priority:P1']),
    ]);
    expect(candidates(found, undefined).map((c) => c.issue.number)).toEqual([4, 1]);
    expect(candidates(found, LUNA).map((c) => c.issue.number)).toEqual([4]);
  });
});

describe('current-head CI order', () => {
  const failure = { name: 'Build', status: 'COMPLETED', conclusion: 'FAILURE' };
  const verdict = {
    context: 'review/verdict',
    description: 'APPROVED by reviewer',
    state: 'SUCCESS',
  };
  const checked = (id: number, checks: readonly unknown[], draft = false) =>
    withSignals(pull(id, id, draft), {
      number: id,
      sha: `sha-${String(id)}`,
      checks,
      mergeable: 'MERGEABLE',
    });
  it('uses the same CI tiers for the shared picker and the worker before conflict, priority and stage', async () => {
    const found = board(
      [
        issue(1, ['stage:green', 'priority:hotfix']),
        issue(2, ['stage:code-review', 'priority:P2']),
        issue(3, ['stage:merge', 'priority:P3'], undefined, 0, 1),
        issue(4, ['stage:code-review', 'priority:P1']),
        issue(5, ['stage:red', 'priority:P0']),
      ],
      [
        pull(1, 1),
        checked(2, [failure]),
        checked(3, [failure]),
        checked(4, [failure, verdict]),
        checked(5, [failure], true),
      ],
    );
    const from = { ...details(), conflicted: (pr: PullRequest) => resolved(pr.number === 1) };
    const expected = [4, 3, 2, 1, 5];
    expect(distinct(await chosen(found, LUNA, from, EVERY_LINE))).toEqual(expected);
    expect(distinct(valueOf(await runOp(choose(found, undefined, from, EVERY_LINE))))).toEqual(
      expected,
    );
  });
  it('ignores stale CI, verdict-only failures and drafts, and still waits on unfinished checks', async () => {
    const stale = withSignals(pull(1, 1), { number: 1, sha: 'old', checks: [failure] });
    expect(stale.signals).toBeUndefined();
    const failedVerdict = checked(2, [{ ...verdict, state: 'FAILURE', description: 'CHANGES' }]);
    expect(failedVerdict.signals?.failed).toBe(false);
    const found = board(
      [
        issue(1, ['stage:plan', 'priority:P0']),
        issue(2, ['stage:merge']),
        issue(3, ['stage:code-review']),
        issue(4, ['stage:merge']),
      ],
      [
        stale,
        failedVerdict,
        checked(3, [failure, { status: 'IN_PROGRESS' }]),
        checked(4, [failure], true),
      ],
    );
    expect(numbers(await chosen(found, LUNA, details()))).toEqual([1, 2]);
  });
});

describe('idle worker eligibility', () => {
  it('the shared next item matches a single idle worker and expands for a second eligible vendor', async () => {
    const found = board(
      [issue(1, ['stage:code-review', 'priority:P1']), issue(2, ['stage:plan'])],
      [pull(80, 1)],
    );
    const from = details(
      new Map([[1, [said(PAST, 'GREEN READY worker=author model=gpt-6-luna')]]]),
    );
    const other = { ...LUNA, id: 'second', vendor: 'Anthropic', model: 'claude-sonnet-5-5' };
    const matches = new Map<number, readonly string[]>();
    const shared = async (workers: readonly Worker[]) =>
      valueOf(
        await runOp(
          choose(found, undefined, from, 10, undefined, {
            workers,
            matched: (id, ids) => {
              matches.set(id, ids);
            },
          }),
        ),
      );
    expect(await shared([LUNA])).toEqual(await chosen(found, LUNA, from));
    expect(distinct(await shared([LUNA, other]))).toEqual([1, 2]);
    expect(matches.get(1)).toEqual(['second']);
  });
});

describe('picker report', () => {
  it('returns the chooser shortlist, skip reasons and an unverified tail', async () => {
    const snapshot = board([
      issue(1, ['priority:hotfix']),
      issue(2, ['stage:merge']),
      ...Array.from({ length: PICK_LIMIT + 2 }, (_, i) => issue(i + 10, ['stage:plan'])),
    ]);
    const report = valueOf(await runOp(pickReport(snapshot, { details: details(), workers: [] })));
    const picked = valueOf(await runOp(choose(snapshot, undefined, details(), PICK_LIMIT)));
    expect(
      report
        .filter((r) => r.checked)
        .toSorted((a, b) => (a.baseRank ?? 0) - (b.baseRank ?? 0))
        .map((r) => r.number),
    ).toEqual(picked.map((p) => p.number));
    expect(report[0]?.skip).toBe('No stage label');
    expect(report[1]?.skip).toBe('Review requires an open PR');
    expect(report.at(-1)?.checked).toBe(false);
    expect(report.at(-1)?.skip).toBeUndefined();
  });
});

it('parks P3 even with open PRs, skips held blockers, and makes room for a runnable blocker', async () => {
  const items = [
    issue(1, ['stage:red', 'priority:P3']),
    issue(2, ['stage:red', 'priority:P3', 'wait:owner'], undefined, 0, 1),
    issue(3, ['stage:red', 'priority:P3'], undefined, 0, 1),
  ];
  expect(numbers(await chosen(board(items, [pull(11, 1)]), LUNA, details(), 1))).toEqual([3]);
});

it('skips a stale reverse count before the pick limit', async () => {
  const items = [1, 2].map((n) => issue(n, ['stage:plan', 'priority:P3'], undefined, 0, 1));
  const read = { ...details(), blocksOpen: (n: number) => resolved(n === 2) };
  expect(numbers(await chosen(board(items), LUNA, read, 1))).toEqual([2]);
});
