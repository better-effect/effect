import { closeParents } from './finished-parents.ts';
import type { ParentResult, ParentEnd } from './finished-parents.ts';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { JobFault, JobPass, JobPassPorts, JobPlugin } from '@better-effect/zf-job-contract';
import { closeEvents } from './close-events.ts';
import type { EventEnd, EventResult } from './close-events.ts';
import { closeSettled } from './settled-issues.ts';
import type { SettledEnd, SettledResult } from './settled-issues.ts';

const LISTED_MAX = 5;
const LEFT: Readonly<Partial<Record<SettledEnd, string>>> = Object.freeze({
  reopened: 'opened again',
  claimed: 'claimed',
  question: 'with a question',
  text: 'with a text of a person',
  sentence: 'with a sentence in the verdict or the body',
  touched: 'changed after the last comment',
  failed: 'failed',
});

function countOf(events: readonly EventResult[], end: EventEnd): number {
  return events.filter((event) => event.end === end).length;
}

function namedOf(found: readonly { readonly number: number }[]): string {
  return found
    .slice(0, LISTED_MAX)
    .map(({ number }) => `#${String(number)}`)
    .join(', ');
}

function listOf(events: readonly EventResult[], end: EventEnd, what: string): readonly string[] {
  const found = events.filter((event) => event.end === end);
  return found.length === 0 ? [] : [`${what}: ${namedOf(found)}`];
}

function extraOf(events: readonly EventResult[]): readonly string[] {
  const counted = (end: EventEnd, what: string): readonly string[] => {
    const count = countOf(events, end);
    return count === 0 ? [] : [`${what}: ${String(count)}`];
  };
  return [
    ...counted('unclear', 'unclear'),
    ...counted('blocked', 'blocked'),
    ...counted('reopened', 'left open again'),
    ...counted('claimed', 'claimed'),
    ...counted('failed', 'failed'),
  ];
}

function leftOf(settled: readonly SettledResult[]): readonly string[] {
  const parts = Object.entries(LEFT).flatMap(([end, what]) => {
    const found = settled.filter((each) => each.end === end);
    return found.length === 0 ? [] : [`${String(found.length)} ${what} (${namedOf(found)})`];
  });
  return parts.length === 0 ? [] : [`left settled issues open: ${parts.join(', ')}`];
}

function parentSummary(results: readonly ParentResult[] | undefined): readonly string[] {
  if (!results) return ['the finished parents were not read'];
  if (results.length === 0) return [];
  const named = (end: ParentEnd, title: string) => {
    const rows = results.filter((entry) => entry.end === end);
    const left = rows.length - LISTED_MAX;
    return rows.length === 0
      ? []
      : [`${title}: ${namedOf(rows)}${left > 0 ? ` and ${String(left)} more` : ''}`];
  };
  const count = (...ends: readonly ParentEnd[]) =>
    String(results.filter((row) => ends.includes(row.end)).length);
  return [
    `closed ${count('closed')} epics`,
    ...named('person', 'epics for a person'),
    ...named('below', 'epics with open issues below a closed one'),
    `${count('resting')} epics rest`,
    `left ${count('held', 'changed', 'claimed', 'reopened', 'question', 'sentence', 'text', 'touched')} epics open`,
    `${count('stage')} parents still have a stage`,
    `${count('ordinary')} parents without a stage`,
    ...named('failed', 'epics failed'),
  ];
}

function summaryOf(
  events: readonly EventResult[],
  settled: readonly SettledResult[],
  parents: readonly ParentResult[] | undefined,
): string {
  return [
    `closed ${String(countOf(events, 'closed'))} events`,
    `${String(countOf(events, 'not-happened'))} not happened`,
    `${String(countOf(events, 'no-check'))} have no check`,
    `left for the owner: ${String(countOf(events, 'owner'))}`,
    ...listOf(events, 'question', 'question'),
    ...listOf(events, 'text', 'text of a person'),
    ...listOf(events, 'sentence', 'sentence in the body'),
    ...listOf(events, 'untrusted', 'untrusted author'),
    ...extraOf(events),
    `closed ${String(settled.filter(({ end }) => end === 'closed').length)} settled issues`,
    ...leftOf(settled),
    ...parentSummary(parents),
  ].join('; ');
}

function closeFinishedPass(
  ports: JobPassPorts,
  pass: JobPass,
): Op<{ readonly kind: 'done'; readonly summary: string }, JobFault> {
  return op<{ errors: JobFault }>('close-finished-pass')(async (ctx) => {
    const { board } = await ctx.use(ports.board(ports.clock.now()));
    const events = await ctx.use(closeEvents(ports, pass, board));
    const settled = await ctx.use(closeSettled(ports, pass, board));
    const parents = await ctx.use(closeParents(ports, pass, board));
    return { kind: 'done', summary: summaryOf(events, settled, parents) } as const;
  });
}

export const closeFinishedJob: JobPlugin = Object.freeze({
  name: 'close-finished',
  fallbackMinutes: 30,
  prepare: closeFinishedPass,
});
