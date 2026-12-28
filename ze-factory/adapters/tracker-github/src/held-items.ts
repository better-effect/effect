import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import type { AuthorTrust } from '@better-effect/tools-pick';
import { afterSent, isUnsent } from '@better-effect/zf-model';
import type { TrackerError } from '@better-effect/zf-model';
import type { HeldItem, HeldItems, ItemsOptions } from '@better-effect/zf-ports';
import { HELD_BLOCKERS, HELD_COMMENTS, heldItemsOf } from './held-decode.ts';
import { COMMENT_FIELDS, itemAlias, withOlderComments } from './held-pages.ts';
import { graphDataOf } from './graph-ids.ts';
import { recordField, textField } from './row-fields.ts';
import { BODY_FILE } from './gh-tools.ts';
import type { GhRun } from './gh-tools.ts';
import { unreadable } from './tracker-decode.ts';

export { HELD_COMMENTS, heldItemOf, heldItemsOf } from './held-decode.ts';
export const NODE_IDS_LIMIT = 20_000;
const ITEM_FIELDS = `number fullDatabaseId url title body createdAt labels(first:50){totalCount nodes{name}} assignees(first:20){totalCount nodes{login}} comments(last:${String(HELD_COMMENTS)}){${COMMENT_FIELDS}}`;
const BLOCKER_FIELDS = ` blockedBy(first:${String(HELD_BLOCKERS)}){totalCount nodes{number state labels(first:20){totalCount nodes{name}}}}`;
const EDIT_MUTATION =
  'mutation($id:ID!,$body:String!){updateIssueComment(input:{id:$id,body:$body}){issueComment{id}}}';

export type EditComment = (id: number, body: string) => Op<void, TrackerError>;

export interface HeldReader {
  readonly heldItems: (
    numbers: readonly number[],
    options?: ItemsOptions,
  ) => Op<HeldItems, TrackerError>;
  readonly nodeOf: (id: number) => string | undefined;
  readonly editArgs: (node: string) => readonly string[];
}

export function heldQuery(numbers: readonly number[], blockers: readonly number[] = []): string {
  const aliases = numbers.map((n) => {
    const extra = blockers.includes(n) ? BLOCKER_FIELDS : '';
    return itemAlias(n, `${ITEM_FIELDS} state${extra}`, `${ITEM_FIELDS} pullState:state`);
  });
  return `query($o:String!,$r:String!){repository(owner:$o,name:$r){${aliases.join(' ')}}}`;
}

function wantedOf(numbers: readonly number[]): readonly number[] {
  return [...new Set(numbers)].filter((n) => Number.isInteger(n) && n > 0);
}

export function heldReader(run: GhRun, repository: string, trust: AuthorTrust): HeldReader {
  const [owner = '', name = ''] = repository.split('/');
  const nodes = new Map<number, string>();
  const learn = (id: number, node: string): void => {
    if (nodes.size > NODE_IDS_LIMIT) nodes.clear();
    nodes.set(id, node);
  };
  const send = (query: string): Op<string, TrackerError> =>
    run(['api', 'graphql', '-f', `query=${query}`, '-f', `o=${owner}`, '-f', `r=${name}`], {
      write: false,
      partial: true,
      priority: 'first',
    });
  return {
    heldItems: (numbers, options) =>
      op<{ errors: TrackerError }>('held-items')(async (ctx) => {
        const wanted = wantedOf(numbers);
        if (wanted.length === 0) return new Map<number, HeldItem>();
        const output = await ctx.use(send(heldQuery(wanted, options?.blockers ?? [])));
        const items =
          heldItemsOf(output, wanted, trust, learn) ?? ctx.fail(unreadable('held items', false));
        return ctx.use(withOlderComments({ send, trust, learn }, output, items));
      }),
    nodeOf: (id) => nodes.get(id),
    editArgs: (node) => [
      'api',
      'graphql',
      '-f',
      `query=${EDIT_MUTATION}`,
      '-f',
      `id=${node}`,
      '-F',
      `body=@${BODY_FILE}`,
    ],
  };
}

function editedByGraph(output: string): boolean {
  const data = graphDataOf(output);
  const update = data === undefined ? undefined : recordField(data, 'updateIssueComment');
  const comment = update === undefined ? undefined : recordField(update, 'issueComment');
  return comment !== undefined && isRecord(comment) && textField(comment, 'id') !== undefined;
}

function endsEdit(error: TrackerError): boolean {
  return error.class === 'rate-limited' || isUnsent(error);
}

export function graphEdit(run: GhRun, held: HeldReader, rest: EditComment): EditComment {
  return (id, body) =>
    op<{ errors: TrackerError }>('edit-comment-graph')(async (ctx) => {
      const node = held.nodeOf(id);
      if (node === undefined) return ctx.use(rest(id, body));
      const tried = await ctx.use(settle(run(held.editArgs(node), { write: true, body })));
      if (tried.kind === 'ok' && editedByGraph(tried.value)) return undefined;
      if (tried.kind === 'failure' && endsEdit(tried.error)) return ctx.fail(tried.error);
      return ctx.use(afterSent(rest(id, body)));
    });
}
