import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { TrackerError } from '@better-effect/zf-model';
import type { IssueTrackerPort } from '@better-effect/zf-ports';
import { toComment } from './author-decode.ts';
import { oneFirst } from './first-scan.ts';
import type { GhTools } from './gh-tools.ts';
import type { GhContext } from './gh-tools.ts';
import { decodeAll } from './tracker-decode.ts';

export const QUESTION_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;
export const QUESTION_TTL_MS = 30_000;
export const QUESTION_MARGIN_MS = 60_000;
const questionNumber = (): RegExp => /\bQ(\d+)/gu;
const QUESTION_COMMENTS =
  '.[] | select(.body | startswith("QUESTION") or startswith("ANSWER") or startswith("## Q"))';

interface Seen {
  readonly queue: number;
  readonly sourcesMax: number;
  readonly sourcesAt: number;
  readonly commentsMax: number;
  readonly scannedAt: number;
}

function isoOf(ms: number): string {
  return new Date(ms).toISOString().replace(/\.\d+Z$/u, 'Z');
}

function highest(outputs: readonly string[]): number {
  return Math.max(
    0,
    ...outputs.flatMap((output) =>
      Array.from(output.matchAll(questionNumber()), (match) => Number(match[1])),
    ),
  );
}

export function newestQuestionOf(
  context: GhContext,
  tools: Pick<GhTools, 'api' | 'read' | 'pagedRows'>,
): IssueTrackerPort['newestQuestion'] {
  const { repository, trust } = context;
  const { api, read, pagedRows } = tools;
  let seen: Seen | undefined;
  const sourcesOf = (queue: number): Op<number, TrackerError> =>
    op<{ errors: TrackerError }>('question-sources')(async (ctx) => {
      const queueText = await ctx.use(
        read(['issue', 'view', String(queue), '-R', repository, '--json', 'body', '-q', '.body']),
      );
      const titles = await ctx.use(
        read([
          'issue',
          'list',
          '-R',
          repository,
          '--state',
          'all',
          '--label',
          'kind:decision',
          '--limit',
          '100',
          '--json',
          'title',
          '-q',
          '.[].title',
        ]),
      );
      return highest([queueText, titles]);
    });
  const commentsSince = (from: number): Op<number, TrackerError> =>
    op<{ errors: TrackerError }>('question-comments')(async (ctx) => {
      const comments = await ctx.use(
        pagedRows(
          'question comments',
          `${api}/issues/comments?since=${isoOf(from)}&per_page=100`,
          (lines) => decodeAll(lines, (row) => toComment(row, trust)),
          QUESTION_COMMENTS,
        ),
      );
      return highest(comments.filter((comment) => comment.trusted).map((comment) => comment.body));
    });
  const newest = (queue: number): Op<number, TrackerError> =>
    op<{ errors: TrackerError }>('newest-question')(async (ctx) => {
      const now = ctx.now();
      const known = seen?.queue === queue ? seen : undefined;
      const windowStart = now - QUESTION_WINDOW_MS;
      const from =
        known === undefined
          ? windowStart
          : Math.max(windowStart, known.scannedAt - QUESTION_MARGIN_MS);
      const fresh = known !== undefined && now - known.sourcesAt < QUESTION_TTL_MS;
      const sourcesMax = fresh ? known.sourcesMax : await ctx.use(sourcesOf(queue));
      const commentsMax = Math.max(known?.commentsMax ?? 0, await ctx.use(commentsSince(from)));
      seen = {
        queue,
        sourcesMax,
        sourcesAt: fresh ? known.sourcesAt : now,
        commentsMax,
        scannedAt: now,
      };
      return Math.max(sourcesMax, commentsMax);
    });
  return oneFirst({ known: (queue) => seen?.queue === queue, read: newest });
}
