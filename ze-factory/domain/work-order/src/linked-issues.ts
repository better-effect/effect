import { all } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { ItemSnapshot } from '@better-effect/zf-model';
import type { IssueTrackerPort } from '@better-effect/zf-ports';
import { STAGE_PREFIX } from './route.ts';
import { cutText } from './input-bounds.ts';
import { LINKED_TEXT_MAX } from './input-cut.ts';
import { commentMarkersOf, SKIPPED_KEYS } from '@better-effect/zf-process-rules';
import type { MarkerText } from '@better-effect/zf-process-rules';
import { errorText } from '@better-effect/zf-model';
import { readTwice } from './read-twice.ts';
import { prefetchItems, watchedOf } from '@better-effect/zf-ports';

export type LinkSource = 'blocker' | 'body' | 'comment';
export interface LinkedRef {
  readonly number: number;
  readonly source: LinkSource;
}
export interface LinkedMarker {
  readonly key: string;
  readonly firstLine: string;
  readonly createdAt: string;
  readonly url: string;
}
export type LinkedIssue =
  | {
      readonly number: number;
      readonly source: LinkSource;
      readonly title: string;
      readonly state: 'open' | 'closed';
      readonly stateLabel: string | null;
      readonly lastMarker: LinkedMarker | null;
      readonly lastMarkerError: string | null;
    }
  | { readonly number: number; readonly source: LinkSource; readonly error: string };

export const LINKED_FILE = 'linked-issues.json';
export const LINKED_WHAT =
  'The issues that the item names (its blockers, and the numbers in its body and comments): number, title, state, stage label and newest marker line of each, or the error of its read.';
export const LINKED_LIMIT = 20;
export const LINKED_CONCURRENCY = 4;
const referencePattern = (): RegExp => /(?<![\w&/#])#(\d{1,6})\b/gu;
const JSON_INDENT = 2;

function numbersIn(text: string): readonly number[] {
  return [...text.matchAll(referencePattern())].map((match) => Number(match[1]));
}

const VERDICT_PREFIX = 'verdict-';

function lastVerdictBody(texts: readonly MarkerText[], snapshot: ItemSnapshot): string {
  const verdict = commentMarkersOf(
    texts,
    snapshot.issueComments.filter((comment) => comment.trusted),
  ).findLast((marker) => marker.key.startsWith(VERDICT_PREFIX));
  return verdict === undefined ? '' : verdict.body;
}

export function linkedRefsOf(
  snapshot: ItemSnapshot,
  texts: readonly MarkerText[] = [],
): readonly LinkedRef[] {
  const own = new Set<number>([snapshot.issue.number, snapshot.pull?.number ?? 0]);
  const seen = new Set<number>(own);
  const found: LinkedRef[] = [];
  const add = (numbers: readonly number[], source: LinkSource): void => {
    for (const number of numbers) {
      if (seen.has(number)) continue;
      seen.add(number);
      found.push({ number, source });
    }
  };
  add(
    snapshot.blockers.map((blocker) => blocker.number),
    'blocker',
  );
  add(numbersIn(lastVerdictBody(texts, snapshot)), 'comment');
  add(numbersIn(snapshot.issue.body), 'body');
  const newestFirst = snapshot.issueComments.toSorted((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );
  for (const comment of newestFirst) add(numbersIn(comment.body), 'comment');
  return found.slice(0, LINKED_LIMIT);
}

function readOne(
  tracker: IssueTrackerPort,
  texts: readonly MarkerText[],
  ref: LinkedRef,
): Op<LinkedIssue> {
  return op('read-linked-issue')(async (ctx) => {
    const { issue, comments } = await ctx.use(
      all({
        issue: readTwice(watchedOf(tracker).issue(ref.number)),
        comments: readTwice(watchedOf(tracker).comments(ref.number)),
      }),
    );
    if (!issue.ok) return { number: ref.number, source: ref.source, error: errorText(issue.error) };
    const last = comments.ok
      ? commentMarkersOf(
          texts,
          comments.value.filter((comment) => comment.trusted),
        ).findLast((marker) => !SKIPPED_KEYS.includes(marker.key))
      : undefined;
    return {
      number: ref.number,
      source: ref.source,
      title: cutText(issue.value.title, LINKED_TEXT_MAX),
      state: issue.value.state,
      stateLabel: issue.value.labels.find((label) => label.startsWith(STAGE_PREFIX)) ?? null,
      lastMarker:
        last === undefined
          ? null
          : {
              key: last.key,
              firstLine: cutText(last.firstLine, LINKED_TEXT_MAX),
              createdAt: last.createdAt,
              url: last.url,
            },
      lastMarkerError: comments.ok ? null : errorText(comments.error),
    };
  });
}

export function linkedIssuesText(
  tracker: IssueTrackerPort,
  texts: readonly MarkerText[],
  snapshot: ItemSnapshot,
): Op<string | undefined> {
  return op('linked-issues')(async (ctx) => {
    const refs = linkedRefsOf(snapshot, texts);
    if (refs.length === 0) return undefined;
    await ctx.use(
      prefetchItems(
        tracker,
        refs.map((ref) => ref.number),
        [],
        true,
      ),
    );
    const rows = await ctx.use(
      all(
        refs.map((ref) => readOne(tracker, texts, ref)),
        { concurrency: LINKED_CONCURRENCY },
      ),
    );
    return `${JSON.stringify(rows, undefined, JSON_INDENT)}\n`;
  });
}
