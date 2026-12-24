import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import type { AuthorTrust } from '@better-effect/tools-pick';
import type { TrackerComment, TrackerError } from '@better-effect/zf-model';
import type { HeldItem, HeldItems } from '@better-effect/zf-ports';
import { toComment } from './author-decode.ts';
import { numberField, recordField, textField, textOrEmpty } from './row-fields.ts';
import type { Row } from './row-fields.ts';
import { BODY_FILE } from './gh-tools.ts';
import type { GhRun } from './gh-tools.ts';
import { toIssue, unreadable } from './tracker-decode.ts';

export const HELD_COMMENTS = 100;
export const NODE_IDS_LIMIT = 20_000;
const ISSUE_FIELDS = `number databaseId url title body state createdAt labels(first:50){nodes{name}} assignees(first:20){nodes{login}} comments(last:${String(HELD_COMMENTS)}){totalCount nodes{id databaseId url author{login __typename} authorAssociation createdAt updatedAt body}}`;
const EDIT_MUTATION =
  'mutation($id:ID!,$body:String!){updateIssueComment(input:{id:$id,body:$body}){issueComment{id}}}';
const BOT_TYPE = 'Bot';
const BOT_SUFFIX = '[bot]';

export type EditComment = (id: number, body: string) => Op<void, TrackerError>;

export interface HeldReader {
  readonly heldItems: (numbers: readonly number[]) => Op<HeldItems, TrackerError>;
  readonly nodeOf: (id: number) => string | undefined;
  readonly editArgs: (node: string) => readonly string[];
}

export function heldQuery(numbers: readonly number[]): string {
  const aliases = numbers.map((n) => `i${String(n)}:issue(number:${String(n)}){${ISSUE_FIELDS}}`);
  return `query($o:String!,$r:String!){repository(owner:$o,name:$r){${aliases.join(' ')}}}`;
}

function nodesOf(row: Row | undefined): readonly unknown[] {
  const nodes = row?.['nodes'];
  return Array.isArray(nodes) ? nodes : [];
}

function namesOf(
  row: Row,
  key: string,
  field: string,
): readonly Readonly<Record<string, string>>[] {
  return nodesOf(recordField(row, key)).flatMap((node) => {
    const name = isRecord(node) ? textField(node, field) : undefined;
    return name === undefined ? [] : [{ [field]: name }];
  });
}

function loginOf(author: Row | undefined): string {
  if (author === undefined) return '';
  const login = textOrEmpty(author, 'login');
  return author['__typename'] === BOT_TYPE && login !== '' ? `${login}${BOT_SUFFIX}` : login;
}

function restComment(node: unknown): Row | undefined {
  if (!isRecord(node)) return undefined;
  return {
    id: node['databaseId'],
    html_url: node['url'],
    user: { login: loginOf(recordField(node, 'author')) },
    author_association: node['authorAssociation'],
    created_at: node['createdAt'],
    updated_at: node['updatedAt'],
    body: node['body'],
  };
}

function commentsOf(
  row: Row,
  trust: AuthorTrust,
  learn: (id: number, node: string) => void,
): readonly TrackerComment[] | undefined {
  const connection = recordField(row, 'comments');
  const total = connection === undefined ? undefined : numberField(connection, 'totalCount');
  if (total === undefined || total > HELD_COMMENTS) return undefined;
  const comments: TrackerComment[] = [];
  for (const node of nodesOf(connection)) {
    const comment = toComment(restComment(node), trust);
    if (comment === undefined) return undefined;
    const id = isRecord(node) ? textField(node, 'id') : undefined;
    if (id !== undefined) learn(comment.id, id);
    comments.push(comment);
  }
  return comments.length === total ? comments : undefined;
}

export function heldItemOf(
  row: unknown,
  trust: AuthorTrust,
  learn: (id: number, node: string) => void,
): HeldItem | undefined {
  if (!isRecord(row)) return undefined;
  const issue = toIssue({
    number: row['number'],
    id: row['databaseId'],
    title: row['title'],
    html_url: row['url'],
    state: textOrEmpty(row, 'state').toLowerCase(),
    labels: namesOf(row, 'labels', 'name'),
    body: row['body'],
    created_at: row['createdAt'],
    assignees: namesOf(row, 'assignees', 'login'),
  });
  return issue === undefined ? undefined : { issue, comments: commentsOf(row, trust, learn) };
}

export function heldItemsOf(
  output: string,
  numbers: readonly number[],
  trust: AuthorTrust,
  learn: (id: number, node: string) => void,
): HeldItems | undefined {
  const parsed = parseJson(output);
  const data = parsed.kind === 'ok' && isRecord(parsed.value) ? parsed.value['data'] : undefined;
  const repository = isRecord(data) ? recordField(data, 'repository') : undefined;
  if (repository === undefined) return undefined;
  const found = new Map<number, HeldItem>();
  for (const n of numbers) {
    const item = heldItemOf(repository[`i${String(n)}`], trust, learn);
    if (item?.issue.number === n) found.set(n, item);
  }
  return found;
}

export function heldReader(run: GhRun, repository: string, trust: AuthorTrust): HeldReader {
  const [owner = '', name = ''] = repository.split('/');
  const nodes = new Map<number, string>();
  const learn = (id: number, node: string): void => {
    if (nodes.size > NODE_IDS_LIMIT) nodes.clear();
    nodes.set(id, node);
  };
  return {
    heldItems: (numbers) =>
      op<{ errors: TrackerError }>('held-items')(async (ctx) => {
        const wanted = [...new Set(numbers)].filter((n) => Number.isInteger(n) && n > 0);
        if (wanted.length === 0) return new Map<number, HeldItem>();
        const output = await ctx.use(
          run(
            [
              'api',
              'graphql',
              '-f',
              `query=${heldQuery(wanted)}`,
              '-f',
              `o=${owner}`,
              '-f',
              `r=${name}`,
            ],
            { write: false },
          ),
        );
        return (
          heldItemsOf(output, wanted, trust, learn) ?? ctx.fail(unreadable('held items', false))
        );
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
  const parsed = parseJson(output);
  const data = parsed.kind === 'ok' && isRecord(parsed.value) ? parsed.value['data'] : undefined;
  const update = isRecord(data) ? recordField(data, 'updateIssueComment') : undefined;
  const comment = update === undefined ? undefined : recordField(update, 'issueComment');
  return comment !== undefined && textField(comment, 'id') !== undefined;
}

export function graphEdit(run: GhRun, held: HeldReader, rest: EditComment): EditComment {
  return (id, body) =>
    op<{ errors: TrackerError }>('edit-comment-graph')(async (ctx) => {
      const node = held.nodeOf(id);
      if (node === undefined) return ctx.use(rest(id, body));
      const tried = await ctx.use(settle(run(held.editArgs(node), { write: true, body })));
      if (tried.kind === 'ok' && editedByGraph(tried.value)) return undefined;
      return ctx.use(rest(id, body));
    });
}
