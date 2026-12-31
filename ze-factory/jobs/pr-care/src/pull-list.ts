import type { JobFile } from '@better-effect/zf-job-contract';
import type { PullFacts } from './pull-facts.ts';

export interface PassDone {
  readonly returned: number;
  readonly rest: number;
  readonly linked: number;
  readonly adopted: number;
  readonly updated: number;
}

export type PullCounts = Readonly<
  Record<
    | 'pulls'
    | 'lost'
    | 'process'
    | 'returned'
    | 'conflicts'
    | 'stale'
    | 'returnedBefore'
    | 'linked'
    | 'adopted'
    | 'updated'
    | 'forAPerson'
    | 'notRead',
    number
  >
>;

const LOST = Object.freeze(['no-issue', 'not-open', 'other-form']);

function countOf(facts: readonly PullFacts[], test: (row: PullFacts) => boolean): number {
  return facts.filter(test).length;
}

export function countsOf(facts: readonly PullFacts[], done: PassDone): PullCounts {
  const has = (name: string) => (row: PullFacts) => row.facts.some((fact) => fact === name);
  return {
    pulls: facts.length + done.rest,
    lost: countOf(
      facts,
      (row) =>
        !has('process')(row) && !has('sync')(row) && row.facts.some((fact) => LOST.includes(fact)),
    ),
    process: countOf(facts, has('process')),
    returned: done.returned,
    conflicts: countOf(facts, has('conflict')),
    stale: countOf(facts, has('stale')),
    returnedBefore: countOf(facts, (row) => has('returned-before')(row) && row.stage !== 'plan'),
    linked: done.linked,
    adopted: done.adopted,
    updated: done.updated,
    forAPerson: countOf(facts, has('for-a-person')),
    notRead: done.rest + countOf(facts, has('not-read')),
  };
}

function oldestFirst(a: PullFacts, b: PullFacts): number {
  return (a.since ?? '').localeCompare(b.since ?? '');
}

export function pullListOf(facts: readonly PullFacts[]): JobFile {
  const listed = facts.filter((row) => row.facts.length > 0);
  const isProcess = (row: PullFacts) => row.facts.includes('process');
  const ordered = [
    ...listed.filter(isProcess).toSorted(oldestFirst),
    ...listed.filter((row) => !isProcess(row)),
  ];
  return {
    name: 'pulls.json',
    value: ordered.map((row) => ({
      number: row.number,
      ...(row.issue === undefined ? {} : { issue: row.issue }),
      ...(row.stage === undefined ? {} : { stage: row.stage }),
      facts: row.facts,
      ...(row.since === undefined ? {} : { since: row.since }),
    })),
  };
}

function tailOf(counts: PullCounts): string {
  const parts: readonly (readonly [number, string])[] = [
    [counts.returnedBefore, 'returned before'],
    [counts.linked, 'linked'],
    [counts.adopted, 'adopted'],
    [counts.updated, 'updated'],
    [counts.forAPerson, 'for a person'],
    [counts.notRead, 'not read'],
  ];
  return parts.flatMap(([n, name]) => (n === 0 ? [] : [`, ${String(n)} ${name}`])).join('');
}

export function summaryOf(facts: readonly PullFacts[], done: PassDone): string {
  const counts = countsOf(facts, done);
  return `${String(counts.pulls)} PRs: ${String(counts.lost)} lost, ${String(counts.process)} process, ${String(counts.returned)} returned, ${String(counts.conflicts)} conflicts, ${String(counts.stale)} stale${tailOf(counts)}`;
}
