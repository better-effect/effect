import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { sayOnce } from '@better-effect/zf-job-contract';
import type { JobFault, JobPass, JobPassPorts, JobPlugin } from '@better-effect/zf-job-contract';
import { attempt, isoOf } from '@better-effect/zf-model';
import type { TrackerError } from '@better-effect/zf-model';
import { OWNER_LABEL, freeVerdictOf, replyLine } from './free-verdict.ts';
import type { FreeVerdict } from './free-verdict.ts';
import { queueBodyOf, sameQueue } from './queue-body.ts';
import type { QueuePart } from './queue-body.ts';
import { storeOf } from './store.ts';
import { inputOf, readWaits } from './waits.ts';
import type { WaitFacts } from './waits.ts';

const GITHUB_BODY_MAX = 65_536;
const TOO_LONG =
  'queue not written: the text in it that is not from the job is too long, so make it shorter';
export const FREE_RIGHT = 'take-wait-off';

function current(ports: JobPassPorts, n: number): Op<FreeVerdict | undefined, TrackerError> {
  return op<{ errors: TrackerError }>('questions-current')(async (ctx) => {
    const { tracker } = ports;
    const issue = await ctx.use(tracker.issue(n));
    if (issue.state !== 'open' || !issue.labels.includes(OWNER_LABEL)) return undefined;
    const comments = await ctx.use(tracker.comments(n));
    const times = await ctx.use(tracker.labelTimes(n, OWNER_LABEL));
    return freeVerdictOf(inputOf(issue, comments, times, ports));
  });
}
function freeWait(ports: JobPassPorts, n: number): Op<boolean, TrackerError> {
  return op<{ errors: TrackerError }>('questions-free')(async (ctx) => {
    const proof = await ctx.use(current(ports, n));
    if (proof?.kind !== 'free') return false;
    const firstLine = replyLine(proof);
    const lines = [
      'I take the label off, because each question since the label was set has its reply.',
      'When an act of a person is still left, set the label again.',
      'Written by the job `questions` of the runner, not by the owner.',
    ];
    await ctx.use(sayOnce(ports, { item: n, firstLine, lines }));
    const fresh = await ctx.use(current(ports, n));
    if (fresh?.kind !== 'free' || replyLine(fresh) !== firstLine) return false;
    await ctx.use(ports.tracker.removeLabel(n, OWNER_LABEL));
    return true;
  });
}
function freeReady(ports: JobPassPorts, ready: readonly number[]): Op<readonly number[]> {
  return op('questions-free-ready')(async (ctx): Promise<readonly number[]> => {
    const freed: number[] = [];
    if (!ports.setup.may(FREE_RIGHT)) return freed;
    for (const n of ready) {
      const result = await ctx.use(attempt(freeWait(ports, n)));
      if (result.kind === 'ok' && result.value) freed.push(n);
    }
    return freed;
  });
}

function writeQueue(ports: JobPassPorts, waits: readonly WaitFacts[]): Op<string, TrackerError> {
  return op<{ errors: TrackerError }>('questions-queue')(async (ctx): Promise<string> => {
    const { questionQueue, localGates } = ports.setup.config;
    const gates = [...new Set([...(localGates?.red ?? []), ...(localGates?.green ?? [])])];
    const { body: old } = await ctx.use(ports.tracker.issue(questionQueue));
    const build = (at: string): string => queueBodyOf({ at, waits, gates, old });
    if (sameQueue(old, build)) return 'queue unchanged';
    const body = build(isoOf(ports.clock.now()));
    if (body.length > GITHUB_BODY_MAX) return TOO_LONG;
    await ctx.use(ports.tracker.editIssueBody(questionQueue, body));
    return 'queue written';
  });
}

function summaryOf(waits: readonly WaitFacts[], freed: number, written: string): string {
  const count = (part: QueuePart) => String(waits.filter((w) => w.part === part).length);
  return `${String(waits.length)} wait: ${count('Questions')} questions, ${count('A person acts')} acts, ${count('Merges')} merges; ${String(freed)} freed; ${written}`;
}
function questionsPass(
  ports: JobPassPorts,
  pass: JobPass,
): Op<{ readonly kind: 'done'; readonly summary: string }, JobFault> {
  return op<{ errors: JobFault }>('questions-pass')(async (ctx) => {
    const { board } = await ctx.use(ports.board(ports.clock.now()));
    const stored = storeOf(await ctx.use(ports.store.read()));
    const read = await ctx.use(readWaits(ports, pass, board, stored));
    const freed = read.complete ? await ctx.use(freeReady(ports, read.ready)) : [];
    const waits = read.waits.filter((w) => !freed.includes(w.number));
    const kept = Object.fromEntries(
      Object.entries(read.kept).filter(([n]) => !freed.includes(Number(n))),
    );
    await ctx.use(ports.store.write({ version: 1, waits: kept }));
    const written = read.complete
      ? await ctx.use(writeQueue(ports, waits))
      : 'the pass ended before all issues were read';
    return { kind: 'done', summary: summaryOf(waits, freed.length, written) } as const;
  });
}
export const questionsJob: JobPlugin = Object.freeze({
  name: 'questions',
  fallbackMinutes: 15,
  prepare: questionsPass,
});
