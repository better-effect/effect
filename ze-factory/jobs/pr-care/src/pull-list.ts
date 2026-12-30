import type { JobFile } from '@better-effect/zf-job-contract';
import type { PullFacts } from './pull-facts.ts';

export interface PassDone {
  readonly returned: number;
  readonly rest: number;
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

export function summaryOf(facts: readonly PullFacts[], done: PassDone): string {
  const counts = countsOf(facts, done);
  const before =
    counts.returnedBefore === 0 ? '' : `, ${String(counts.returnedBefore)} returned before`;
  const unread = counts.notRead === 0 ? '' : `, ${String(counts.notRead)} not read`;
  return `${String(counts.pulls)} PRs: ${String(counts.lost)} lost, ${String(counts.process)} process, ${String(counts.returned)} returned, ${String(counts.conflicts)} conflicts, ${String(counts.stale)} stale${before}${unread}`;
}
