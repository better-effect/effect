import { all } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord, isString } from '@better-effect/kernel/guards';
import type { TrackerError } from '@better-effect/zf-model';
import type { IssueTrackerPort } from '@better-effect/zf-ports';
import { toComment } from './author-decode.ts';
import { oneFirst } from './first-scan.ts';
import { COMMENT_PAGE, PAGE_LIMIT, pagePath } from './gh-tools.ts';
import type { GhContext, GhTools } from './gh-tools.ts';
import { createdPath, loadMark, oldestOf, pagesBack, saveMark } from './question-scan.ts';
import type { CreatedPage } from './question-scan.ts';
import { decodeAll, unreadable } from './tracker-decode.ts';

export const QUESTION_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;
export const QUESTION_TTL_MS = 30_000;
export const QUESTION_MARGIN_MS = 60_000;
const questionNumber = (): RegExp => /\bQ(\d+)/gu;
export const QUESTION_PAGES_AT_ONCE = 6;
const QUESTION_STARTS: readonly string[] = Object.freeze(['QUESTION', 'ANSWER', '## Q']);

interface Seen {
  readonly queue: number;
  readonly sourcesMax: number;
  readonly sourcesAt: number;
  readonly commentsMax: number;
  readonly scannedAt: number;
}

interface Scan {
  readonly from: number;
  readonly startedAt: number;
  readonly page: number;
  readonly max: number;
}
interface Page {
  readonly rows: number;
  readonly max: number;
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

function scanFrom(now: number, scannedAt = -Infinity): number {
  return Math.max(now - QUESTION_WINDOW_MS, scannedAt - QUESTION_MARGIN_MS);
}

function maxOf(before: Seen | undefined, found: number): number {
  return Math.max(before?.commentsMax ?? 0, found);
}

function tooMany(): TrackerError {
  return unreadable(`question comments: more than ${String(PAGE_LIMIT)} pages`, false);
}

function asksOrAnswers(row: unknown): boolean {
  if (!isRecord(row)) return true;
  const { body } = row;
  return isString(body) && QUESTION_STARTS.some((start) => body.startsWith(start));
}

export function newestQuestionOf(
  context: GhContext,
  tools: Pick<GhTools, 'api' | 'read' | 'rows'>,
): IssueTrackerPort['newestQuestion'] {
  const { repository, trust, questionScan: created } = context;
  const { api, read, rows } = tools;
  let seen: Seen | undefined;
  let scan: Scan | undefined;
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
  const highestIn = (lines: readonly unknown[]): number | undefined => {
    const comments = decodeAll(lines.filter(asksOrAnswers), (row) => toComment(row, trust));
    const bodies = comments?.filter((each) => each.trusted).map((each) => each.body);
    return bodies === undefined ? undefined : highest(bodies);
  };
  const pageOf = (from: number, page: number): Op<Page, TrackerError> =>
    op<{ errors: TrackerError }>('question-page')(async (ctx) => {
      const path = `${api}/issues/comments?since=${isoOf(from)}&per_page=${String(COMMENT_PAGE)}`;
      const [found] = await ctx.use(
        rows('question comments', ['api', pagePath(path, page), '--jq', '.[]'], (lines) => {
          const max = highestIn(lines);
          return max === undefined ? undefined : [{ rows: lines.length, max }];
        }),
      );
      return found ?? { rows: 0, max: 0 };
    });
  const scanned = (first: Scan): Op<Scan, TrackerError> =>
    op<{ errors: TrackerError }>('question-scan')(async (ctx) => {
      let at = first;
      while (at.page <= PAGE_LIMIT) {
        const { from, startedAt, page } = at;
        const width = page === 1 ? 1 : QUESTION_PAGES_AT_ONCE;
        const wave = Array.from({ length: width }, (_, index) => pageOf(from, page + index));
        const pages = await ctx.use(all(wave, { concurrency: width }));
        at = {
          from,
          startedAt,
          page: page + width,
          max: Math.max(at.max, ...pages.map((each) => each.max)),
        };
        if (pages.some((each) => each.rows < COMMENT_PAGE)) return at;
        scan = at;
      }
      scan = undefined;
      return ctx.fail(tooMany());
    });
  const createdPageOf = (page: number): Op<CreatedPage, TrackerError> =>
    op<{ errors: TrackerError }>('question-created-page')(async (ctx) => {
      const path = pagePath(createdPath(api, COMMENT_PAGE), page);
      const [found] = await ctx.use(
        rows('question comments', ['api', path, '--jq', '.[]'], (lines) => {
          const max = highestIn(lines);
          const oldest = oldestOf(lines);
          if (max === undefined || oldest === undefined) return undefined;
          return [{ rows: lines.length, max, oldest }];
        }),
      );
      return found ?? { rows: 0, max: 0, oldest: 0 };
    });
  const createdScan = (first: Scan): Op<Scan, TrackerError> =>
    op<{ errors: TrackerError }>('question-created-scan')(async (ctx) => {
      const { from, startedAt } = first;
      const max = await ctx.use(
        pagesBack({
          from,
          page: first.page,
          max: first.max,
          width: QUESTION_PAGES_AT_ONCE,
          most: PAGE_LIMIT,
          fullPage: COMMENT_PAGE,
          read: createdPageOf,
          reached: (page, found) => {
            scan = { from, startedAt, page, max: found };
          },
        }),
      );
      if (max !== undefined) return { ...first, max };
      scan = undefined;
      return ctx.fail(tooMany());
    });
  const markOf = (queue: number, now: number): Seen | undefined => {
    const mark = loadMark(created?.file, queue, { now, ms: QUESTION_WINDOW_MS });
    return mark && { ...mark, sourcesMax: 0, sourcesAt: -Infinity };
  };
  const scanOf = created === undefined ? scanned : createdScan;
  const newest = (queue: number): Op<number, TrackerError> =>
    op<{ errors: TrackerError }>('newest-question')(async (ctx) => {
      const now = ctx.now();
      const known = seen?.queue === queue ? seen : markOf(queue, now);
      const from = scanFrom(now, known?.scannedAt);
      const fresh = known !== undefined && now - known.sourcesAt < QUESTION_TTL_MS;
      const sourcesMax = fresh ? known.sourcesMax : await ctx.use(sourcesOf(queue));
      const start = scan ?? { from, startedAt: now, page: 1, max: 0 };
      const done = await ctx.use(scanOf(start));
      scan = undefined;
      const commentsMax = maxOf(seen ?? known, done.max);
      seen = {
        queue,
        sourcesMax,
        sourcesAt: fresh ? known.sourcesAt : now,
        commentsMax,
        scannedAt: done.startedAt,
      };
      saveMark(created?.file, { queue, commentsMax, scannedAt: done.startedAt });
      return Math.max(sourcesMax, commentsMax);
    });
  return oneFirst({ known: (queue) => seen?.queue === queue, read: newest });
}
