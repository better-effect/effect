import { op, run as runOp } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { choose, pick } from '../../pick/src/index.ts';
import type {
  Blocker,
  Board,
  Comment,
  Details,
  Issue,
  Outcome,
  Pick,
  PullRequest,
  Sources,
  Worker,
} from '../../pick/src/index.ts';
import { valueOf } from './results.ts';

export const NOW = Date.parse('2026-12-12T20:00:00Z');
export const FUTURE = '2026-12-12T20:30:00Z';
export const PAST = '2026-12-12T19:00:00Z';
export const EVERY_LINE = 100;
export const LUNA: Worker = Object.freeze({
  id: 'worker-1',
  model: 'gpt-6-luna',
  vendor: 'OpenAI',
  states: Object.freeze([
    'plan',
    'plan-review',
    'red',
    'red-review',
    'green',
    'code-review',
    'merge',
  ]),
});

export function issue(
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

export function pull(number: number, issueNumber: number, draft = false): PullRequest {
  return {
    number,
    draft,
    branch: `issue-${String(issueNumber)}`,
    headSha: `sha-${String(number)}`,
    body: `Closes #${String(issueNumber)}`,
  };
}

export function board(
  issues: readonly Issue[],
  pulls: readonly PullRequest[] = [],
  refs: readonly string[] = [],
): Board {
  return { issues, pulls, claimRefs: new Set(refs), now: NOW };
}

export function resolved<A>(value: A): Op<A> {
  return op('resolved')(async () => Promise.resolve(value));
}

export async function chosen(
  found: Board,
  worker: Worker,
  from: Details,
  limit?: number,
): Promise<readonly Pick[]> {
  return valueOf(await runOp(choose(found, worker, from, limit)));
}

export async function outcomeOf(args: readonly string[], sources?: Sources): Promise<Outcome> {
  return valueOf(await runOp(pick(args, sources)));
}

export function details(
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

export function said(createdAt: string, body: string): Comment {
  return { createdAt, body };
}

export const numbers = (picked: readonly { number: number }[]): readonly number[] =>
  picked.map((item) => item.number);

export function verdict(
  createdAt: string,
  outcome: 'APPROVED' | 'CHANGES_REQUESTED',
  stage: string,
  model = 'gpt-6-luna',
): Comment {
  return said(
    createdAt,
    [
      `VERDICT: ${outcome}`,
      'ROUND: 1',
      `stage=${stage} round=1 reviewer=worker-9 model=${model} author-model=claude-opus-5-5 sha=-`,
    ].join('\n'),
  );
}
