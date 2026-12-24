import { asResult, causeOf, op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { parseJson } from '@better-effect/tools-io';
import type { AuthorTrust } from '@better-effect/tools-pick';
import { TrackerError } from '@better-effect/zf-model';
import type { TrackerComment } from '@better-effect/zf-model';
import type { CallPriority } from '@better-effect/zf-ports';
import { toComment } from './author-decode.ts';
import type { GhPurpose } from './gh-kind.ts';
import { decodeAll, linesOf, unreadable } from './tracker-decode.ts';

export const BODY_FILE = '{body-file}';

export interface GhRunOptions {
  readonly write: boolean;
  readonly body?: string;
  readonly pageRows?: number;
  readonly priority?: CallPriority;
  readonly partial?: boolean;
  readonly purpose?: GhPurpose;
}
export type GhRun = (args: readonly string[], options: GhRunOptions) => Op<string, TrackerError>;

export interface GhContext {
  readonly run: GhRun;
  readonly repository: string;
  readonly trust: AuthorTrust;
}

export interface GhTools {
  readonly api: string;
  readonly owner: string;
  readonly name: string;
  readonly read: (args: readonly string[]) => Op<string, TrackerError>;
  readonly call: (args: readonly string[]) => Op<string, TrackerError>;
  readonly withBody: (args: readonly string[], body: string) => Op<string, TrackerError>;
  readonly done: (made: Op<string, TrackerError>) => Op<void, TrackerError>;
  readonly text: (what: string, args: readonly string[]) => Op<string, TrackerError>;
  readonly decoded: <A>(
    what: string,
    args: readonly string[],
    decode: (value: unknown) => A | undefined,
  ) => Op<A, TrackerError>;
  readonly rows: <A>(
    what: string,
    args: readonly string[],
    decode: (lines: readonly unknown[]) => readonly A[] | undefined,
    refuse?: (lines: readonly unknown[]) => string | undefined,
    pageRows?: number,
  ) => Op<readonly A[], TrackerError>;
  readonly pagedRows: <A>(
    what: string,
    path: string,
    decode: (lines: readonly unknown[]) => readonly A[] | undefined,
    filter?: string,
    pageRows?: number,
  ) => Op<readonly A[], TrackerError>;
  readonly commentsOf: (
    n: number,
    since: string | undefined,
  ) => Op<readonly TrackerComment[], TrackerError>;
  readonly headOf: (pr: number) => Op<string, TrackerError>;
}

interface Recovered<A> {
  readonly value: A;
}

const NUMBER_AT_END: Readonly<RegExp> = Object.freeze(/\/(\d+)\s*$/u);
const MILLIS: Readonly<RegExp> = Object.freeze(/\.\d+Z$/u);
export const COMMENT_PAGE = 100;
export const PAGE_LIMIT = 1000;
export const SINCE_STEP_MS = 300_000;

export function steppedSince(since: string | undefined): string | undefined {
  if (since === undefined) return undefined;
  const at = Date.parse(since);
  if (!Number.isFinite(at)) return since;
  const stepped = new Date(at - (at % SINCE_STEP_MS)).toISOString().replace(MILLIS, 'Z');
  return Date.parse(stepped) === at ? since : stepped;
}

export function updatedSince(
  comments: readonly TrackerComment[],
  since: string | undefined,
): readonly TrackerComment[] {
  const at = since === undefined ? Number.NaN : Date.parse(since);
  if (!Number.isFinite(at)) return comments;
  return comments.filter((comment) => Date.parse(comment.updatedAt) >= at);
}

export function pagePath(path: string, page: number): string {
  return page === 1 ? path : `${path}&page=${String(page)}`;
}

export function trimmed(output: string): string {
  return output.trim();
}

export function numberAtEnd(output: string): number | undefined {
  const found = NUMBER_AT_END.exec(output.trim())?.[1];
  return found === undefined ? undefined : Number(found);
}

export function restIDOf(output: string): number | undefined {
  const value = Number(output.trim());
  return Number.isInteger(value) && value > 0 ? value : undefined;
}

export function recovering<A, B>(
  made: Op<unknown, TrackerError>,
  value: A,
  recover: (error: TrackerError) => Recovered<B> | undefined,
): Op<A | B, TrackerError> {
  return op<{ errors: TrackerError }>('tracker-recover')(async (ctx) => {
    const result = await ctx.use(asResult(made));
    if (result.kind === 'ok') return value;
    if (result.kind !== 'failure') return panic(causeOf(result));
    const saved = recover(result.error);
    return saved === undefined ? ctx.fail(result.error) : saved.value;
  });
}

export function afterWrite<A>(made: Op<A, TrackerError>): Op<A, TrackerError> {
  return op<{ errors: TrackerError }>('tracker-after-write')(async (ctx) => {
    const result = await ctx.use(asResult(made));
    if (result.kind === 'ok') return result.value;
    if (result.kind !== 'failure') return panic(causeOf(result));
    const { message, status, retryAfterMs } = result.error;
    return ctx.fail(
      new TrackerError({
        message,
        class: 'ambiguous-write',
        status,
        write: true,
        ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
      }),
    );
  });
}

export function purposed(run: GhRun, read: GhPurpose, write: GhPurpose = read): GhRun {
  return (args, options) =>
    run(
      args,
      options.purpose === undefined
        ? { ...options, purpose: options.write ? write : read }
        : options,
    );
}

export function ghTools(context: GhContext): GhTools {
  const { run, repository, trust } = context;
  const api = `repos/${repository}`;
  const [owner = '', name = ''] = repository.split('/');
  const read = (args: readonly string[]): Op<string, TrackerError> => run(args, { write: false });
  const text: GhTools['text'] = (what, args) =>
    op<{ errors: TrackerError }>('tracker-text')(async (ctx) => {
      const value = trimmed(await ctx.use(read(args)));
      return value === '' ? ctx.fail(unreadable(what, false)) : value;
    });
  const decoded: GhTools['decoded'] = (what, args, decode) =>
    op<{ errors: TrackerError }>('tracker-read')(async (ctx) => {
      const parsed = parseJson(await ctx.use(read(args)));
      const value = parsed.kind === 'ok' ? decode(parsed.value) : undefined;
      return value === undefined ? ctx.fail(unreadable(what, false)) : value;
    });
  const rows: GhTools['rows'] = (what, args, decode, refuse, pageRows) =>
    op<{ errors: TrackerError }>('tracker-rows')(async (ctx) => {
      const options = pageRows === undefined ? { write: false } : { write: false, pageRows };
      const lines = linesOf(await ctx.use(run(args, options)));
      const refused = lines === undefined ? undefined : refuse?.(lines);
      if (refused !== undefined) {
        return ctx.fail(
          new TrackerError({
            message: refused,
            class: 'unrecognized',
            status: undefined,
            write: false,
          }),
        );
      }
      const value = lines === undefined ? undefined : decode(lines);
      return value ?? ctx.fail(unreadable(what, false));
    });
  const pagedRows: GhTools['pagedRows'] = (what, path, decode, filter, pageRows) =>
    rows(what, ['api', '--paginate', path, '--jq', filter ?? '.[]'], decode, undefined, pageRows);
  const commentsOf: GhTools['commentsOf'] = (n, since) =>
    op<{ errors: TrackerError }>('comments-of')(async (ctx) => {
      const step = steppedSince(since);
      const from = step === undefined ? '' : `since=${step}&`;
      const path = `${api}/issues/${String(n)}/comments?${from}per_page=${String(COMMENT_PAGE)}`;
      const comments: TrackerComment[] = [];
      for (let page = 1; page <= PAGE_LIMIT; page += 1) {
        const rowsOfPage = await ctx.use(
          rows('comments', ['api', pagePath(path, page), '--jq', '.[]'], (lines) =>
            decodeAll(lines, (row) => toComment(row, trust)),
          ),
        );
        comments.push(...rowsOfPage);
        if (rowsOfPage.length < COMMENT_PAGE) {
          return since === step ? comments : updatedSince(comments, since);
        }
      }
      return ctx.fail(
        unreadable(`comments of ${String(n)}: more than ${String(PAGE_LIMIT)} pages`, false),
      );
    });
  const headOf: GhTools['headOf'] = (pr) =>
    op<{ errors: TrackerError }>('head-of')(async (ctx) => {
      const sha = (
        await ctx.use(read(['api', `${api}/pulls/${String(pr)}`, '--jq', '.head.sha']))
      ).trim();
      return sha === '' ? ctx.fail(unreadable(`head of pull ${String(pr)}`, true)) : sha;
    });
  return {
    api,
    owner,
    name,
    read,
    call: (args) => run(args, { write: true }),
    withBody: (args, body) => run(args, { write: true, body }),
    done: (made) =>
      op<{ errors: TrackerError }>('tracker-write')(async (ctx) => {
        await ctx.use(made);
      }),
    text,
    decoded,
    rows,
    pagedRows,
    commentsOf,
    headOf,
  };
}
