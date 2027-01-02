import { optionProblems } from './options.ts';
import { askModel, localGatesOf, currentStuck } from './model-pass.ts';
import { afterModelPass } from './model-tries.ts';
import type { PassPlan } from '@better-effect/zf-job-contract';
import { readIdle } from './idle-read.ts';
import { idleStoreOf } from './idle-store.ts';
import { sayMorning, freedAfter } from './morning-report.ts';
import { runnerNotices, readSweepLogs } from './silent-machines.ts';
import { closeDecisions } from './decisions.ts';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { sayOnce } from '@better-effect/zf-job-contract';
import type { JobFault, JobPass, JobPassPorts, JobPlugin } from '@better-effect/zf-job-contract';
import { attempt, isoOf } from '@better-effect/zf-model';
import type { TrackerError } from '@better-effect/zf-model';
import { OWNER_LABEL, freeVerdictOf, replyLine } from './free-verdict.ts';
import type { FreeVerdict } from './free-verdict.ts';
import { queueBodyOf, sameQueue } from './queue-body.ts';
import type { QueuePart, QueueNotice } from './queue-body.ts';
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
function freeWait(ports: JobPassPorts, pass: JobPass, n: number): Op<boolean, TrackerError> {
  return op<{ errors: TrackerError }>('questions-free')(async (ctx) => {
    const proof = await ctx.use(current(ports, n));
    if (!pass.mayGoOn() || proof?.kind !== 'free') return false;
    const firstLine = replyLine(proof);
    const lines = [
      'I take the label off, because each question since the label was set has its reply.',
      'When an act of a person is still left, set the label again.',
      'Written by the job `questions` of the runner, not by the owner.',
    ];
    await ctx.use(sayOnce(ports, { item: n, firstLine, lines }));
    if (!pass.mayGoOn()) return false;
    const fresh = await ctx.use(current(ports, n));
    if (!pass.mayGoOn() || fresh?.kind !== 'free' || replyLine(fresh) !== firstLine) return false;
    await ctx.use(ports.tracker.removeLabel(n, OWNER_LABEL));
    return true;
  });
}
interface Releases {
  readonly freed: ReadonlySet<number>;
  readonly retry: ReadonlySet<number>;
}
function freeReady(ports: JobPassPorts, pass: JobPass, ready: readonly number[]): Op<Releases> {
  return op('questions-free-ready')(async (ctx): Promise<Releases> => {
    const freed = new Set<number>();
    const retry = new Set<number>();
    if (ports.setup.may(FREE_RIGHT)) {
      for (const n of ready) {
        if (!pass.mayGoOn()) break;
        const result = await ctx.use(attempt(freeWait(ports, pass, n)));
        if (result.kind === 'ok' && result.value) freed.add(n);
        else retry.add(n);
      }
    }
    return { freed, retry };
  });
}
const CUT = 'the pass ended before all issues were read';
function writeQueue(
  ports: JobPassPorts,
  pass: JobPass,
  waits: readonly WaitFacts[],
  notices: readonly QueueNotice[],
): Op<string, TrackerError> {
  return op<{ errors: TrackerError }>('questions-queue')(async (ctx): Promise<string> => {
    const { questionQueue } = ports.setup.config;
    const gates = localGatesOf(ports);
    const { body: old } = await ctx.use(ports.tracker.issue(questionQueue));
    const build = (at: string): string => queueBodyOf({ at, waits, gates, old, notices });
    if (sameQueue(old, build)) return 'queue unchanged';
    const body = build(isoOf(ports.clock.now()));
    if (body.length > GITHUB_BODY_MAX) return TOO_LONG;
    if (!pass.mayGoOn()) return CUT;
    await ctx.use(ports.tracker.editIssueBody(questionQueue, body));
    return 'queue written';
  });
}

function summaryOf(waits: readonly WaitFacts[], freed: number, written: string): string {
  const count = (part: QueuePart) => String(waits.filter((w) => w.part === part).length);
  return `${String(waits.length)} wait: ${count('Questions')} questions, ${count('A person acts')} acts, ${count('Merges')} merges; ${String(freed)} freed; ${written}`;
}
function closeSummary(count: number): string {
  return count === 0 ? '' : `; ${String(count)} ${count === 1 ? 'decision' : 'decisions'} closed`;
}
function canRoute(complete: boolean, waits: readonly WaitFacts[]): boolean {
  return complete && waits.every((w) => w.model !== undefined && w.unread !== true);
}
function questionsPass(ports: JobPassPorts, pass: JobPass): Op<PassPlan, JobFault> {
  return op<{ errors: JobFault }>('questions-pass')(async (ctx) => {
    const { board, details } = await ctx.use(ports.board(ports.clock.now()));
    const raw = await ctx.use(ports.store.read());
    const stored = storeOf(raw);
    const read = await ctx.use(readWaits(ports, pass, board, stored));
    const { freed, retry } = await ctx.use(freeReady(ports, pass, read.complete ? read.ready : []));
    const waits = read.waits
      .filter((w) => !freed.has(w.number))
      .map((w) => (retry.has(w.number) ? { ...w, unread: true } : w));
    const kept = Object.fromEntries(
      Object.entries(read.kept).filter(([n]) => !freed.has(Number(n))),
    );
    const idle = await ctx.use(readIdle(ports, pass, board, idleStoreOf(raw)));
    const completed =
      stored.sent !== undefined && (await ctx.use(ports.completed(stored.sent.runId)));
    const currentStore = afterModelPass(stored, completed, waits, board.issues);
    const links = freedAfter(stored.freed ?? [], read.waits, freed, ports.clock.now());
    await ctx.use(
      ports.store.write({ ...currentStore, waits: kept, idle: idle.kept, freed: links }),
    );
    const waiting = { board: { ...board, issues: idle.waiting }, details };
    const logs = pass.mayGoOn() ? await ctx.use(readSweepLogs(ports)) : undefined;
    const runners = pass.mayGoOn() ? await ctx.use(runnerNotices(ports, pass, waiting, logs)) : [];
    const notices = [
      ...runners,
      ...idle.notices,
      ...currentStuck(ports, currentStore, board.issues, waits),
    ];
    const written =
      read.complete && pass.mayGoOn()
        ? await ctx.use(writeQueue(ports, pass, waits, notices))
        : CUT;
    const decisions = await ctx.use(closeDecisions(ports, pass, board));
    if (read.complete) await ctx.use(sayMorning(ports, { pass, board, waits, logs, decisions }));
    const summary = summaryOf(waits, freed.size, written) + closeSummary(decisions.closed.length);
    if (!canRoute(read.complete, waits)) return { kind: 'done', summary } as const;
    return ctx.use(
      askModel(ports, pass, { waits, issues: board.issues, answers: decisions.answers, summary }),
    );
  });
}
export const questionsJob: JobPlugin = Object.freeze({
  name: 'questions',
  fallbackMinutes: 15,
  model: Object.freeze({ phrase: 'route the open questions' }),
  optionProblems,
  prepare: questionsPass,
});
