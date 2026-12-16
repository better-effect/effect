import { describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { choose, DEFAULT_LIMIT } from '../pick/src/index.ts';
import type {
  Blocker,
  Board,
  Comment,
  Details,
  Issue,
  Pick,
  PullRequest,
  Worker,
} from '../pick/src/index.ts';

const NOW = Date.parse('2026-12-16T08:00:00Z');
const LUNA: Worker = {
  id: 'worker-1',
  model: 'gpt-6-luna',
  vendor: 'OpenAI',
  states: ['plan', 'plan-review', 'red', 'red-review', 'green', 'code-review', 'merge', 'decide'],
};
const DECISION: Blocker = { number: 90, open: true, labels: ['kind:decision'] };
const CLOSED_DECISION: Blocker = { number: 91, open: false, labels: ['kind:decision'] };
const BLOCKED_RELEASE =
  'RELEASED stage=plan worker=worker-6 lease-until=none reason=blocked run=worker-6@20261215T174241Z';
const OLD_CLAIM =
  'CLAIM stage=plan worker=worker-6 model=gpt-6-luna lease-until=2026-12-15T18:19:19Z run=worker-6@20261215T174241Z';

function issue(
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

function decision(number: number, body: string, labels: readonly string[] = []): Issue {
  return issue(number, ['kind:decision', 'stage:decide', ...labels], body);
}

function pull(number: number, issueNumber: number): PullRequest {
  return {
    number,
    draft: false,
    branch: `issue-${String(issueNumber)}`,
    headSha: `sha-${String(number)}`,
    body: `Closes #${String(issueNumber)}`,
  };
}

function board(issues: readonly Issue[], pulls: readonly PullRequest[] = []): Board {
  return { issues, pulls, claimRefs: new Set(), now: NOW };
}

function resolved<A>(value: A): Op<A> {
  return op('resolved')(async () => Promise.resolve(value));
}

function details(
  comments: ReadonlyMap<number, readonly Comment[]> = new Map(),
  blockers: ReadonlyMap<number, readonly Blocker[]> = new Map(),
): Details {
  return {
    comments: (number) => resolved(comments.get(number) ?? []),
    checksDone: () => resolved(true),
    blockers: (number) => resolved(blockers.get(number) ?? []),
  };
}

async function chosen(found: Board, from: Details = details()): Promise<readonly number[]> {
  const result = await run(choose(found, LUNA, from));
  const picks: readonly Pick[] = result.kind === 'ok' ? result.value : [];
  return picks.map((item) => item.number);
}

describe('pick eligibility', () => {
  it('[PK-35] drops a decision line when the vendor of the worker asked it or is represented by its label, and keeps one for another vendor', async () => {
    const issues = [
      decision(1, 'Asker-vendor: OpenAI'),
      decision(2, 'Asker-vendor: Anthropic', ['picked-by:openai']),
      decision(3, 'Asker-vendor: Anthropic', ['picked-by:OpenAI']),
      decision(4, 'Asker-vendor: Anthropic', ['picked-by:xai']),
      decision(5, 'Context\n\nAsker-vendor: anthropic\n'),
    ];
    expect(await chosen(board(issues))).toStrictEqual([4, 5]);
  });

  it('[PK-36] drops a decision line whose asker vendor is unknown, and reads two lines of one vendor as one asker vendor', async () => {
    const issues = [
      decision(1, 'No asker line'),
      decision(2, 'Asker-vendor: Anthropic\nAsker-vendor: xAI'),
      decision(3, 'Asker-vendor: Gemini'),
      decision(4, 'Asker-vendor: Anthropic\nAsker-vendor: Anthropic'),
    ];
    expect(await chosen(board(issues))).toStrictEqual([4]);
  });

  it('[PK-37] drops an author line whose newest claim or released marker is a blocked release while an open decision blocks it', async () => {
    const issues = [
      issue(1, ['stage:plan'], '', 1),
      issue(2, ['stage:red'], '', 1),
      issue(3, ['stage:green'], '', 1),
      issue(4, ['stage:plan']),
    ];
    const comments = new Map<number, readonly Comment[]>([
      [
        1,
        [
          { createdAt: '2026-12-15T17:49:34Z', body: OLD_CLAIM },
          { createdAt: '2026-12-15T17:55:07Z', body: BLOCKED_RELEASE },
        ],
      ],
      [2, [{ createdAt: '2026-12-15T17:55:07Z', body: BLOCKED_RELEASE.replace('plan', 'red') }]],
      [3, [{ createdAt: '2026-12-15T17:55:07Z', body: BLOCKED_RELEASE.replace('plan', 'green') }]],
    ]);
    const blockers = new Map<number, readonly Blocker[]>([
      [1, [CLOSED_DECISION, DECISION]],
      [2, [DECISION]],
      [3, [DECISION]],
    ]);
    expect(await chosen(board(issues), details(comments, blockers))).toStrictEqual([4]);
  });

  it('[PK-38][regression] keeps an author line with a blocked release and no open decision blocker, a newer claim after the release, or another release reason', async () => {
    const issues = [
      issue(1, ['stage:plan'], '', 0),
      issue(2, ['stage:plan'], '', 1),
      issue(3, ['stage:plan'], '', 1),
      issue(4, ['stage:plan'], '', 1),
    ];
    const release = { createdAt: '2026-12-15T17:55:07Z', body: BLOCKED_RELEASE };
    const comments = new Map<number, readonly Comment[]>([
      [1, [release]],
      [2, [release]],
      [3, [release, { createdAt: '2026-12-15T18:00:00Z', body: OLD_CLAIM }]],
      [
        4,
        [
          {
            createdAt: '2026-12-15T17:55:07Z',
            body: BLOCKED_RELEASE.replace('blocked', 'stopped'),
          },
        ],
      ],
    ]);
    const blockers = new Map<number, readonly Blocker[]>([
      [2, [CLOSED_DECISION]],
      [3, [DECISION]],
      [4, [DECISION]],
    ]);
    expect(await chosen(board(issues), details(comments, blockers))).toStrictEqual([1, 2, 3, 4]);
  });

  it('[PK-39] lists an eligible plan-review line within the limit when five lines the worker may not take sort before it', async () => {
    const issues = [
      issue(1, ['stage:plan', 'priority:P0'], '', 1),
      issue(2, ['stage:green', 'priority:P1'], '', 1),
      decision(3, 'Asker-vendor: OpenAI', ['priority:P1']),
      decision(4, 'No asker line', ['priority:P2']),
      decision(5, 'Asker-vendor: Anthropic', ['picked-by:openai', 'priority:P2']),
      issue(6, ['stage:plan-review', 'priority:P2'], '', 0, '2026-12-10'),
    ];
    const comments = new Map<number, readonly Comment[]>([
      [1, [{ createdAt: '2026-12-15T17:55:07Z', body: BLOCKED_RELEASE }]],
      [2, [{ createdAt: '2026-12-15T17:55:07Z', body: BLOCKED_RELEASE.replace('plan', 'green') }]],
    ]);
    const blockers = new Map<number, readonly Blocker[]>([
      [1, [DECISION]],
      [2, [DECISION]],
    ]);
    const found = board(issues, [pull(11, 1), pull(12, 2)]);
    expect(DEFAULT_LIMIT).toBe(5);
    expect(await chosen(found, details(comments, blockers))).toStrictEqual([6]);
  });
});
