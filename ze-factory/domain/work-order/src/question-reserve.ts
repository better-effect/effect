import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt, readOf } from '@better-effect/zf-model';
import type { ClaimRefsPort, GitPort, IssueTrackerPort } from '@better-effect/zf-ports';
import { newestIn } from './next-question.ts';
import type { QuestionNumbers } from './next-question.ts';

const QUESTION_TRIES = 20;
const REF_SPAN = 10;
const DROPS_AT_ONCE = 5;
const REF: Readonly<RegExp> = Object.freeze(/^refs\/heads\/(question\/(\d+))$/u);

export interface QuestionDesk {
  readonly tracker: IssueTrackerPort & ClaimRefsPort;
  readonly git: Pick<GitPort, 'remoteHead'>;
  readonly queue: number;
  readonly waitMs: number;
}

interface Reserved {
  readonly name: string;
  readonly n: number;
}

interface Seen {
  readonly newest: number;
  readonly highest: number;
  readonly reserved: readonly Reserved[];
}

function refOf(n: number): string {
  return `question/${String(n)}`;
}

function seenOf(newest: number, refs: readonly string[]): Seen {
  const reserved: Reserved[] = [];
  let highest = 0;
  for (const ref of refs) {
    const found = REF.exec(ref);
    const name = found?.[1];
    const n = Number(found?.[2]);
    if (name === undefined || !Number.isSafeInteger(n)) continue;
    reserved.push({ name, n });
    highest = Math.max(highest, n);
  }
  return { newest, highest, reserved };
}

function seenNow(desk: QuestionDesk): Op<Seen | undefined> {
  return op('question-seen')(async (ctx): Promise<Seen | undefined> => {
    const newest = await ctx.use(newestIn(desk.tracker, desk.queue, desk.waitMs));
    const refs = await ctx.use(readOf(desk.tracker.questionRefs()));
    if (newest.ok !== true || !refs.ok) return undefined;
    return seenOf(newest.value, refs.value);
  });
}

function isOwn(seen: Seen, n: number): boolean {
  const own = refOf(n);
  return (
    seen.newest < n && seen.highest < n + REF_SPAN && seen.reserved.some((ref) => ref.name === own)
  );
}

function oldRefsDropped(desk: QuestionDesk, old: readonly Reserved[]): Op<void> {
  return op('question-old-refs')(async (ctx) => {
    const lowest = old.toSorted((a, b) => a.n - b.n).slice(0, DROPS_AT_ONCE);
    for (const { name } of lowest) await ctx.use(readOf(desk.tracker.deleteRef(name)));
  });
}

function reservedFrom(desk: QuestionDesk, sha: string): Op<number | undefined> {
  return op('question-reserved')(async (ctx): Promise<number | undefined> => {
    const before = await ctx.use(seenNow(desk));
    if (before === undefined) return undefined;
    let next = Math.max(before.newest, before.highest) + 1;
    for (let tries = 0; tries < QUESTION_TRIES; tries += 1) {
      const now = next;
      const made = await ctx.use(readOf(desk.tracker.createRef(refOf(now), sha, 1)));
      if (!made.ok) return undefined;
      next = now + 1;
      if (made.value === 'exists') continue;
      const after = await ctx.use(seenNow(desk));
      if (after === undefined) return undefined;
      if (isOwn(after, now)) {
        const old = after.reserved.filter((ref) => ref.n <= now - REF_SPAN);
        await ctx.use(oldRefsDropped(desk, old));
        return now;
      }
      next = Math.max(now, after.newest, after.highest) + 1;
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
