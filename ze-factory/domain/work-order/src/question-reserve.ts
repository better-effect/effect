import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt, readOf } from '@better-effect/zf-model';
import type { ClaimRefsPort, GitPort, IssueTrackerPort } from '@better-effect/zf-ports';
import { newestIn } from './next-question.ts';
import type { QuestionNumbers } from './next-question.ts';

const QUESTION_TRIES = 20;
const REF_SPAN = 10;
const DROPS_AT_ONCE = 5;
const REF: Readonly<RegExp> = Object.freeze(/^refs\/heads\/question\/(\d+)$/u);

export interface QuestionDesk {
  readonly tracker: IssueTrackerPort & ClaimRefsPort;
  readonly git: Pick<GitPort, 'remoteHead'>;
  readonly queue: number;
  readonly waitMs: number;
}

interface Seen {
  readonly newest: number;
  readonly reserved: readonly number[];
}

function refOf(n: number): string {
  return `question/${String(n)}`;
}

function seenNow(desk: QuestionDesk): Op<Seen | undefined> {
  return op('question-seen')(async (ctx): Promise<Seen | undefined> => {
    const newest = await ctx.use(newestIn(desk.tracker, desk.queue, desk.waitMs));
    const refs = await ctx.use(readOf(desk.tracker.questionRefs()));
    if (newest.ok !== true || !refs.ok) return undefined;
    const reserved = refs.value.flatMap((ref) => {
      const n = Number(REF.exec(ref)?.[1]);
      return Number.isSafeInteger(n) ? [n] : [];
    });
    return { newest: newest.value, reserved };
  });
}

function isOwn(seen: Seen, n: number): boolean {
  return seen.newest < n && seen.reserved.includes(n) && Math.max(...seen.reserved) < n + REF_SPAN;
}

function oldRefsDropped(desk: QuestionDesk, old: readonly number[]): Op<void> {
  return op('question-old-refs')(async (ctx) => {
    const lowest = old.toSorted((a, b) => a - b).slice(0, DROPS_AT_ONCE);
    for (const n of lowest) await ctx.use(readOf(desk.tracker.deleteRef(refOf(n))));
  });
}

function reservedFrom(desk: QuestionDesk, sha: string): Op<number | undefined> {
  return op('question-reserved')(async (ctx): Promise<number | undefined> => {
    const before = await ctx.use(seenNow(desk));
    if (before === undefined) return undefined;
    let next = Math.max(before.newest, ...before.reserved) + 1;
    for (let tries = 0; tries < QUESTION_TRIES; tries += 1) {
      const now = next;
      const made = await ctx.use(readOf(desk.tracker.createRef(refOf(now), sha, 1)));
      if (!made.ok) return undefined;
      next = now + 1;
      if (made.value === 'exists') continue;
      const after = await ctx.use(seenNow(desk));
      if (after === undefined) return undefined;
      if (isOwn(after, now)) {
        const old = after.reserved.filter((n) => n <= now - REF_SPAN);
        await ctx.use(oldRefsDropped(desk, old));
        return now;
      }
      next = Math.max(now, after.newest, ...after.reserved) + 1;
    }
    return undefined;
  });
}

export function reservedNumbersOf(desk: QuestionDesk): QuestionNumbers {
  return Object.freeze({
    take: () =>
      op('question-number')(async (ctx): Promise<number | undefined> => {
        const main = await ctx.use(attempt(desk.git.remoteHead('main')));
        const sha = main.kind === 'ok' ? main.value : undefined;
        return sha === undefined ? undefined : ctx.use(reservedFrom(desk, sha));
      }),
  });
}
