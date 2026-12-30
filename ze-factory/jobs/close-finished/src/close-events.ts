import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { JobFault, JobPass, JobPassPorts } from '@better-effect/zf-job-contract';
import { attempt } from '@better-effect/zf-model';
import type { BoardIssue, PullSnapshot } from '@better-effect/zf-model';
import { isEventTitle } from '@better-effect/zf-process-rules';
import { closeWithEvidence } from './close-issue.ts';
import type { CloseEnd } from './close-issue.ts';
import { eventCheckOf, judgeEvent, visibleLinesOf } from './event-checks.ts';
import type { EventCheck, EventFacts, Happened } from './event-checks.ts';
import { leavesCloseToSweep } from './person-text.ts';

export const OWNER_LABEL = 'wait:owner';
export const OWNER_RIGHT = 'close-owner-wait';
const BLOCKED_LABEL = 'blocked';

export interface Board {
  readonly issues: readonly BoardIssue[];
  readonly claimRefs: ReadonlySet<string>;
}

export type EventEnd =
  | CloseEnd
  | 'not-happened'
  | 'no-check'
  | 'unclear'
  | 'untrusted'
  | 'owner'
  | 'blocked'
  | 'failed';

export interface EventResult {
  readonly number: number;
  readonly end: EventEnd;
}

export const isBlocked = ({
  labels,
  blockedBy,
}: Pick<BoardIssue, 'labels' | 'blockedBy'>): boolean =>
  blockedBy > 0 || labels.includes(BLOCKED_LABEL);

export const isClaimed = ({ claimRefs }: Board, issue: number): boolean =>
  [...claimRefs].some((ref) => ref.endsWith(`-${String(issue)}`));

interface Reads {
  readonly pull: (pr: number) => Op<PullSnapshot, JobFault>;
  readonly main: (file: string) => Op<EventFacts, JobFault>;
}

function readsOf(ports: JobPassPorts): Reads {
  const pulls = new Map<number, PullSnapshot>();
  let fetched = false;
  return {
    pull: (pr) =>
      op<{ errors: JobFault }>('close-finished-pull')(async (ctx) => {
        const known = pulls.get(pr) ?? (await ctx.use(ports.tracker.pull(pr)));
        pulls.set(pr, known);
        return known;
      }),
    main: (file) =>
      op<{ errors: JobFault }>('close-finished-main')(async (ctx): Promise<EventFacts> => {
        if (!fetched) await ctx.use(ports.git.fetch());
        fetched = true;
        const commit = (await ctx.use(ports.git.revParse('origin/main'))) ?? '';
        const text = await ctx.use(ports.git.showFile('origin/main', file));
        return { kind: 'main', commit, text };
      }),
  };
}

function happenedOf(reads: Reads, check: EventCheck): Op<Happened | undefined, JobFault> {
  return op<{ errors: JobFault }>('close-finished-check')(async (ctx) => {
    if (check.kind === 'main-holds') {
      return judgeEvent(check, await ctx.use(reads.main(check.file)));
    }
    const { headSha, checks } = await ctx.use(reads.pull(check.pr));
    return judgeEvent(check, { kind: 'pull', headSha, checks });
  });
}

function eventEnd(ports: JobPassPorts, reads: Reads, issue: BoardIssue): Op<EventEnd, JobFault> {
  return op<{ errors: JobFault }>('close-finished-event')(async (ctx): Promise<EventEnd> => {
    const check = eventCheckOf(issue);
    if (check === 'none') return 'no-check';
    if (check === 'unclear') return 'unclear';
    if (isBlocked(issue)) return 'blocked';
    const happened = await ctx.use(happenedOf(reads, check));
    if (happened === undefined) return 'not-happened';
    const { trusted } = await ctx.use(ports.tracker.issueStanding(issue.number));
    if (!trusted) return 'untrusted';
    if (!leavesCloseToSweep(visibleLinesOf(issue.body).join('\n'))) return 'sentence';
    if (issue.labels.includes(OWNER_LABEL) && !ports.setup.may(OWNER_RIGHT)) return 'owner';
    const { number, title, body, labels } = issue;
    const { said, lines } = happened;
    return await ctx.use(
      closeWithEvidence(ports, {
        number,
        title,
        body,
        labels,
        said,
        lines,
        word: 'Happened',
        reason: 'completed',
      }),
    );
  });
}

function byAge(a: BoardIssue, b: BoardIssue): number {
  const apart = Date.parse(a.createdAt) - Date.parse(b.createdAt);
  return apart === 0 ? a.number - b.number : apart;
}

export function closeEvents(
  ports: JobPassPorts,
  pass: JobPass,
  board: Board,
): Op<readonly EventResult[], JobFault> {
  return op<{ errors: JobFault }>('close-finished-events')(async (ctx) => {
    const reads = readsOf(ports);
    const events = board.issues
      .filter(({ title, number }) => isEventTitle(title) && !isClaimed(board, number))
      .toSorted(byAge);
    const results: EventResult[] = [];
    for (const issue of events) {
      if (!pass.mayGoOn()) break;
      const tried = await ctx.use(attempt(eventEnd(ports, reads, issue)));
      results.push({ number: issue.number, end: tried.kind === 'ok' ? tried.value : 'failed' });
    }
    return results;
  });
}
