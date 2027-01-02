import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { oneLineOf } from '@better-effect/zf-job-contract';
import type { JobFault, JobPassPorts } from '@better-effect/zf-job-contract';
import { tried } from '@better-effect/zf-model';
import { moveOf } from './move.ts';
import type { Move } from './move.ts';
import { markerForHead, pullFactsOf, stageOf } from './pull-facts.ts';
import type { PullFacts } from './pull-facts.ts';

const MARKER_FILES = 20;
const LINE_MAX = 200;
export const WRITTEN_BY = 'Written by the job `pr-care` of the runner.';

export function markerTextOf(move: Move, facts: PullFacts): string {
  const failed = move.marker === 'failed-check';
  const files = facts.conflictFiles.slice(0, MARKER_FILES).map((f) => oneLineOf(f, LINE_MAX));
  return [
    failed ? `CI RED ${oneLineOf(facts.failedCheck ?? '', LINE_MAX)}` : 'MERGE CONFLICT',
    `Head: ${facts.headSha}`,
    `Main: ${facts.input.mainSha ?? 'unknown'}`,
    ...(failed ? [] : [`Files: ${files.join(', ')}`]),
    `Row: ${move.row}`,
    WRITTEN_BY,
  ].join('\n');
}

function claimRefsOf(ports: JobPassPorts) {
  return op<{ errors: JobFault }>('pr-care-claim-refs')(async (ctx) => {
    const refs = await ctx.use(ports.tracker.claimRefs());
    return new Set(refs);
  });
}

function freshFacts(ports: JobPassPorts, facts: PullFacts): Op<PullFacts | undefined, JobFault> {
  return op<{ errors: JobFault }>('pr-care-fresh')(async (ctx): Promise<PullFacts | undefined> => {
    const { input } = facts;
    if (input.issue === undefined) return undefined;
    const issue = await ctx.use(ports.tracker.issue(input.issue.number));
    const comments = await ctx.use(ports.tracker.comments(input.issue.number));
    const pull = await ctx.use(ports.tracker.pull(facts.number));
    const claimRefs = await ctx.use(claimRefsOf(ports));
    if (issue.state !== 'open' || pull.state !== 'open' || pull.headSha !== facts.headSha) {
      return undefined;
    }
    if (pull.body !== input.pull.body) return undefined;
    return pullFactsOf({
      ...input,
      pull: { ...input.pull, branch: pull.branch, trusted: pull.trusted },
      issue: { ...input.issue, labels: issue.labels, body: issue.body },
      comments,
      checks: pull.checks,
      claimRefs,
      now: ports.clock.now(),
    });
  });
}

function sameMove(a: Move, b: Move | undefined): boolean {
  return a.row === b?.row && a.from === b.from && a.to === b.to && a.marker === b.marker;
}

function swapStage(
  ports: JobPassPorts,
  issue: number,
  move: Move,
  fresh: PullFacts,
): Op<'moved' | 'changed', JobFault> {
  return op<{ errors: JobFault }>('pr-care-swap')(async (ctx): Promise<'moved' | 'changed'> => {
    const claimRefs = await ctx.use(claimRefsOf(ports));
    if (pullFactsOf({ ...fresh.input, claimRefs }).held) return 'changed';
    await ctx.use(ports.tracker.swapLabel(issue, `stage:${move.from}`, `stage:${move.to}`));
    const after = await ctx.use(tried(ports.tracker.issue(issue)));
    if (after.ok && stageOf(after.value.labels) === undefined) {
      const detail = { labels: [...after.value.labels] };
      ports.log.event({ event: 'pr-care-conflict', issue, detail });
    }
    return 'moved';
  });
}

type ReturnResult = 'moved' | 'changed' | 'uncertain' | 'marked';

function stillDue(facts: PullFacts, move: Move, fresh: PullFacts | undefined): fresh is PullFacts {
  return fresh !== undefined && fresh.stage === facts.stage && sameMove(move, moveOf(fresh));
}

export function returnItem(
  ports: JobPassPorts,
  move: Move,
  facts: PullFacts,
): Op<ReturnResult, JobFault> {
  return op<{ errors: JobFault }>('pr-care-return')(async (ctx): Promise<ReturnResult> => {
    const fresh = await ctx.use(freshFacts(ports, facts));
    const issue = facts.input.issue?.number;
    if (issue === undefined || !stillDue(facts, move, fresh)) return 'changed';
    const missing = markerForHead(fresh, move.marker) === undefined;
    if (missing) {
      const posted = await ctx.use(
        tried(ports.tracker.postComment(issue, markerTextOf(move, fresh))),
      );
      if (!posted.ok) return 'uncertain';
    }
    if (move.from === move.to) return 'moved';
    const result = await ctx.use(tried(swapStage(ports, issue, move, fresh)));
    if (!result.ok) return 'uncertain';
    return result.value === 'changed' && missing ? 'marked' : result.value;
  });
}
