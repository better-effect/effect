import { all } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Blocker, Candidate, Comment, Details, PullRequest } from './model.ts';

export const WARM_LIMIT = 40;
export const WARM_CONCURRENCY = 8;

type WithPull = Candidate & { readonly pull: PullRequest };

function hasOpenPull(candidate: Candidate): candidate is WithPull {
  return candidate.pull !== undefined && !candidate.pull.draft;
}

export function conflictedAmong(
  listed: readonly Candidate[],
  details: Details,
): Op<ReadonlySet<Candidate>> {
  return op('conflicted-among')(async (ctx) => {
    const open = listed.filter(hasOpenPull);
    const known = open.filter((candidate) => candidate.pull.signals?.conflict === true);
    const check = details.conflicted;
    if (check === undefined) return new Set(known);
    const pending = open.filter((candidate) => candidate.pull.signals?.conflict === undefined);
    const answers = await ctx.use(
      all(
        pending.map((candidate) => check(candidate.pull)),
        { concurrency: WARM_CONCURRENCY },
      ),
    );
    return new Set([...known, ...pending.filter((_, index) => answers[index] === true)]);
  });
}

function resolved<A>(value: A): Op<A> {
  return op('warmed')(async () => Promise.resolve(value));
}

function commentsKey(issue: number, pull: number | undefined): string {
  return `${String(issue)}:${String(pull)}`;
}

export function warmDetails(
  claimed: readonly Candidate[],
  listed: readonly Candidate[],
  details: Details,
  width: number = WARM_CONCURRENCY,
): Op<Details> {
  return op('warm-details')(async (ctx) => {
    const wanted = [...new Set([...claimed, ...listed.slice(0, WARM_LIMIT)])];
    const blockers = new Map<number, readonly Blocker[]>();
    const comments = new Map<string, readonly Comment[]>();
    await ctx.use(
      all(
        wanted.map((candidate) =>
          op('warm-candidate')(async (inner) => {
            const issue = candidate.issue.number;
            const pull = candidate.pull?.number;
            const [said, blocking] = await inner.use(
              all([
                details.comments(issue, pull),
                candidate.issue.blockedBy === 0 ? resolved(undefined) : details.blockers(issue),
              ]),
            );
            comments.set(commentsKey(issue, pull), said);
            if (blocking !== undefined) blockers.set(issue, blocking);
          }),
        ),
        { concurrency: width },
      ),
    );
    return {
      ...details,
      blockers: (issue) => {
        const known = blockers.get(issue);
        return known === undefined ? details.blockers(issue) : resolved(known);
      },
      comments: (issue, pull, fresh = false) => {
        const known = fresh ? undefined : comments.get(commentsKey(issue, pull));
        return known === undefined ? details.comments(issue, pull, fresh) : resolved(known);
      },
    };
  });
}
