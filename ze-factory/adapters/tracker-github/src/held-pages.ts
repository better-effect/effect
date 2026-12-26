import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import type { AuthorTrust } from '@better-effect/tools-pick';
import type { TrackerComment } from '@better-effect/zf-model';
import type { HeldItem, HeldItems } from '@better-effect/zf-ports';
import { HELD_COMMENTS, commentRowsOf } from './held-decode.ts';
import type { Learn } from './held-decode.ts';
import { errorPathsOf, repositoryOf, touches } from './graph-ids.ts';
import { numberField, recordField, textField } from './row-fields.ts';
import type { Row } from './row-fields.ts';

export const HELD_PAGES = 10;
const CURSOR: Readonly<RegExp> = Object.freeze(/^[\w+/=:.-]{1,500}$/u);

export const COMMENT_FIELDS = `totalCount pageInfo{hasPreviousPage startCursor} nodes{id fullDatabaseId url author{login __typename} authorAssociation createdAt updatedAt body}`;

export interface CommentPages {
  readonly send: (query: string) => Op<string, Error>;
  readonly trust: AuthorTrust;
  readonly learn: Learn;
}

interface Thread {
  readonly number: number;
  readonly total: number;
  readonly before: string | undefined;
  readonly comments: readonly TrackerComment[];
}

function connectionIn(output: string, n: number): Row | undefined {
  const alias = `i${String(n)}`;
  if (touches(errorPathsOf(output), ['repository', alias])) return undefined;
  const repository = repositoryOf(output);
  const row = repository === undefined ? undefined : recordField(repository, alias);
  return row === undefined ? undefined : recordField(row, 'comments');
}

function beforeOf(connection: Row): string | undefined {
  const info = recordField(connection, 'pageInfo');
  if (!isRecord(info) || info['hasPreviousPage'] !== true) return undefined;
  const cursor = textField(info, 'startCursor');
  return cursor !== undefined && CURSOR.test(cursor) ? cursor : undefined;
}

function threadOf(pages: CommentPages, output: string, n: number): Thread | undefined {
  const connection = connectionIn(output, n);
  if (connection === undefined) return undefined;
  const total = numberField(connection, 'totalCount');
  const comments = commentRowsOf(connection, pages.trust, pages.learn);
  if (total === undefined || comments === undefined) return undefined;
  return { number: n, total, before: beforeOf(connection), comments };
}

function joined(newer: Thread, older: Thread | undefined): Thread | undefined {
  if (older?.total !== newer.total) return undefined;
  return { ...older, comments: [...older.comments, ...newer.comments] };
}

export function itemAlias(n: number, issueFields: string, pullFields = issueFields): string {
  const number = String(n);
  return `i${number}:issueOrPullRequest(number:${number}){...on Issue{${issueFields}} ...on PullRequest{${pullFields}}}`;
}

export function olderQuery(
  threads: readonly { readonly number: number; readonly before: string }[],
): string {
  const aliases = threads.map(({ number, before }) =>
    itemAlias(
      number,
      `comments(last:${String(HELD_COMMENTS)},before:${JSON.stringify(before)}){${COMMENT_FIELDS}}`,
    ),
  );
  return `query($o:String!,$r:String!){repository(owner:$o,name:$r){${aliases.join(' ')}}}`;
}

function wanting(threads: readonly Thread[]): readonly (Thread & { readonly before: string })[] {
  return threads.flatMap((thread) => {
    const { before, total } = thread;
    const fits = total <= HELD_PAGES * HELD_COMMENTS;
    return before === undefined || !fits ? [] : [{ ...thread, before }];
  });
}

function wholeOf(threads: readonly Thread[]): readonly Thread[] {
  return threads.filter(
    (thread) => thread.before === undefined && thread.comments.length === thread.total,
  );
}

export function withOlderComments(
  pages: CommentPages,
  first: string,
  items: HeldItems,
): Op<HeldItems> {
  return op('held-older-comments')(async (ctx) => {
    const found = new Map<number, HeldItem>(items);
    let threads = wanting(
      [...items].flatMap(([n, item]) => {
        const thread = item.comments === undefined ? threadOf(pages, first, n) : undefined;
        return thread === undefined ? [] : [thread];
      }),
    );
    for (let page = 1; page < HELD_PAGES && threads.length > 0; page += 1) {
      const got = await ctx.use(settle(pages.send(olderQuery(threads))));
      if (got.kind !== 'ok') return found;
      const next = threads.flatMap((thread) => {
        const more = joined(thread, threadOf(pages, got.value, thread.number));
        return more === undefined ? [] : [more];
      });
      for (const { number, comments } of wholeOf(next)) {
        const item = found.get(number);
        if (item !== undefined) found.set(number, { ...item, comments });
      }
      threads = wanting(next);
    }
    return found;
  });
}
