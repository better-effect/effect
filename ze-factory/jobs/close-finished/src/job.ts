import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { JobFault, JobPass, JobPassPorts, JobPlugin } from '@better-effect/zf-job-contract';
import { closeEvents } from './close-events.ts';
import type { EventEnd, EventResult } from './close-events.ts';
import { closeSettled } from './settled-issues.ts';
import type { SettledEnd } from './settled-issues.ts';

const LISTED_MAX = 5;
const LEFT: Readonly<Partial<Record<SettledEnd, string>>> = Object.freeze({
  reopened: 'opened again',
  claimed: 'claimed',
  question: 'with a question',
  text: 'with a text of a person',
  failed: 'failed',
});

function countOf(events: readonly EventResult[], end: EventEnd): number {
  return events.filter((event) => event.end === end).length;
}

function listOf(events: readonly EventResult[], end: EventEnd, what: string): readonly string[] {
  const numbers = events
    .filter((event) => event.end === end)
    .slice(0, LISTED_MAX)
    .map(({ number }) => `#${String(number)}`);
  return numbers.length === 0 ? [] : [`${what}: ${numbers.join(', ')}`];
}

function extraOf(events: readonly EventResult[]): readonly string[] {
  const counted = (end: EventEnd, what: string): readonly string[] => {
    const count = countOf(events, end);
    return count === 0 ? [] : [`${what}: ${String(count)}`];
  };
  return [
    ...counted('unclear', 'unclear'),
    ...counted('reopened', 'left open again'),
    ...counted('claimed', 'claimed'),
    ...counted('failed', 'failed'),
  ];
}

function leftOf(settled: readonly SettledEnd[]): readonly string[] {
  const parts = Object.entries(LEFT).flatMap(([end, what]) => {
    const count = settled.filter((each) => each === end).length;
    return count === 0 ? [] : [`${String(count)} ${what}`];
  });
  return parts.length === 0 ? [] : [`left settled issues open: ${parts.join(', ')}`];
}

function summaryOf(events: readonly EventResult[], settled: readonly SettledEnd[]): string {
  return [
    `closed ${String(countOf(events, 'closed'))} events`,
    `${String(countOf(events, 'not-happened'))} not happened`,
    `${String(countOf(events, 'no-check'))} have no check`,
    `left for the owner: ${String(countOf(events, 'owner'))}`,
    ...listOf(events, 'question', 'question'),
    ...listOf(events, 'text', 'text of a person'),
    ...listOf(events, 'untrusted', 'untrusted author'),
    ...extraOf(events),
    `closed ${String(settled.filter((end) => end === 'closed').length)} settled issues`,
    ...leftOf(settled),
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
    return { kind: 'done', summary: summaryOf(events, settled) } as const;
  });
}

export const closeFinishedJob: JobPlugin = Object.freeze({
  name: 'close-finished',
  fallbackMinutes: 30,
  prepare: closeFinishedPass,
});
