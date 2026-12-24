import { asResult, causeOf, op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import type { FailureClass, TrackerError } from '@better-effect/zf-model';
import type { LabelChange } from '@better-effect/zf-ports';
import { graphDataOf, nodesOf, repositoryOf } from './graph-ids.ts';
import { recordField, textField } from './row-fields.ts';
import type { Row } from './row-fields.ts';
import type { GhRun } from './gh-tools.ts';

export const LABEL_IDS_LIMIT = 5000;
const FALL_BACK: readonly FailureClass[] = Object.freeze(['invalid-transition', 'unrecognized']);

export type ChangeLabels = (n: number, change: LabelChange) => Op<void, TrackerError>;

interface Known {
  readonly items: Map<number, string>;
  readonly labels: Map<string, string>;
}

interface IDs {
  readonly item: string;
  readonly add: readonly string[];
  readonly remove: readonly string[];
}

interface Part {
  readonly alias: 'add' | 'remove';
  readonly mutation: string;
  readonly ids: readonly string[];
  readonly names: readonly string[];
}

interface Undo {
  readonly add: readonly string[];
  readonly remove: readonly string[];
}

type Verdict =
  | { readonly kind: 'done' }
  | { readonly kind: 'unsure' }
  | { readonly kind: 'renamed'; readonly undo: Undo };

function idsQuery(labels: readonly string[]): string {
  const names = labels.map((_name, at) => `,$l${String(at)}:String!`).join('');
  const rows = labels
    .map((_name, at) => ` l${String(at)}:label(name:$l${String(at)}){id}`)
    .join('');
  return `query($o:String!,$r:String!,$n:Int!${names}){repository(owner:$o,name:$r){item:issueOrPullRequest(number:$n){... on Issue{id} ... on PullRequest{id}}${rows}}}`;
}

function partOf(part: Part): string {
  const { alias, mutation, ids } = part;
  if (ids.length === 0) return '';
  const refs = ids.map((_id, at) => `$${alias}${String(at)}`).join(',');
  const names = ids
    .map((_id, at) => ` n${String(at)}:label(name:$${alias}Name${String(at)}){id}`)
    .join('');
  return ` ${alias}:${mutation}(input:{labelableId:$id,labelIds:[${refs}]}){labelable{labels(first:100){nodes{id}} ... on RepositoryNode{repository{${names}}}}}`;
}

function partsOf(ids: IDs, change: LabelChange): readonly Part[] {
  return [
    { alias: 'add', mutation: 'addLabelsToLabelable', ids: ids.add, names: change.add },
    {
      alias: 'remove',
      mutation: 'removeLabelsFromLabelable',
      ids: ids.remove,
      names: change.remove,
    },
  ];
}

function changeArgs(item: string, parts: readonly Part[]): readonly string[] {
  const listed = parts.flatMap(({ alias, ids, names }) =>
    ids.map((id, at) => ({ id, name: names[at] ?? '', key: alias, at: String(at) })),
  );
  const variables = listed
    .map(({ key, at }) => `,$${key}${at}:ID!,$${key}Name${at}:String!`)
    .join('');
  return [
    'api',
    'graphql',
    '-f',
    `query=mutation($id:ID!${variables}){${parts.map(partOf).join('')} }`,
    '-f',
    `id=${item}`,
    ...listed.flatMap(({ id, name, key, at }) => [
      '-f',
      `${key}${at}=${id}`,
      '-f',
      `${key}Name${at}=${name}`,
    ]),
  ];
}

function idIn(row: Row | undefined, key: string): string | undefined {
  const found = row === undefined ? undefined : recordField(row, key);
  return found === undefined ? undefined : textField(found, 'id');
}

function learn(known: Known, output: string, n: number, labels: readonly string[]): void {
  const row = repositoryOf(output);
  if (known.items.size + known.labels.size > LABEL_IDS_LIMIT) {
    known.items.clear();
    known.labels.clear();
  }
  const item = idIn(row, 'item');
  if (item !== undefined) known.items.set(n, item);
  for (const [at, label] of labels.entries()) {
    const id = idIn(row, `l${String(at)}`);
    if (id !== undefined) known.labels.set(label, id);
  }
}

function knownIDs(known: Known, n: number, change: LabelChange): IDs | undefined {
  const item = known.items.get(n);
  const idsOf = (names: readonly string[]): readonly string[] =>
    names.flatMap((name) => known.labels.get(name) ?? []);
  const add = idsOf(change.add);
  const remove = idsOf(change.remove);
  const whole = add.length === change.add.length && remove.length === change.remove.length;
  return item === undefined || !whole ? undefined : { item, add, remove };
}

function answerOf(output: string, part: Part): Row | undefined {
  const data = graphDataOf(output);
  const sent = data === undefined ? undefined : recordField(data, part.alias);
  return sent === undefined ? undefined : recordField(sent, 'labelable');
}

function namesNow(labelable: Row | undefined): Row | undefined {
  return labelable === undefined ? undefined : recordField(labelable, 'repository');
}

function renamedIDs(labelable: Row | undefined, part: Part): readonly string[] {
  const names = namesNow(labelable);
  return part.ids.filter((id, at) => idIn(names, `n${String(at)}`) !== id);
}

function heldIDs(labelable: Row | undefined): readonly string[] {
  const labels = labelable === undefined ? undefined : recordField(labelable, 'labels');
  return nodesOf(labels).flatMap((node) => (isRecord(node) ? (textField(node, 'id') ?? []) : []));
}

function verdictOf(output: string, parts: readonly Part[]): Verdict {
  const sent = parts.filter((part) => part.ids.length > 0);
  if (sent.some((part) => namesNow(answerOf(output, part)) === undefined)) {
    return { kind: 'unsure' };
  }
  const [added, removed] = parts.map((part) => renamedIDs(answerOf(output, part), part));
  const wrongAdds = added ?? [];
  const wrongRemoves = removed ?? [];
  if (wrongAdds.length + wrongRemoves.length === 0) return { kind: 'done' };
  const before = parts.flatMap((part) =>
    part.alias === 'add' ? heldIDs(answerOf(output, part)) : [],
  );
  return {
    kind: 'renamed',
    undo: { add: wrongRemoves.filter((id) => before.includes(id)), remove: wrongAdds },
  };
}

function undoParts(undo: Undo): readonly Part[] {
  const named = (ids: readonly string[]) => ({ ids, names: ids });
  return [
    { alias: 'add', mutation: 'addLabelsToLabelable', ...named(undo.add) },
    { alias: 'remove', mutation: 'removeLabelsFromLabelable', ...named(undo.remove) },
  ];
}

export function graphLabels(run: GhRun, repository: string): (rest: ChangeLabels) => ChangeLabels {
  const known: Known = { items: new Map(), labels: new Map() };
  const [owner = '', name = ''] = repository.split('/');
  const lookUp = (n: number, labels: readonly string[]): Op<string, TrackerError> =>
    run(
      [
        'api',
        'graphql',
        '-f',
        `query=${idsQuery(labels)}`,
        '-f',
        `o=${owner}`,
        '-f',
        `r=${name}`,
        '-F',
        `n=${String(n)}`,
        ...labels.flatMap((label, at) => ['-f', `l${String(at)}=${label}`]),
      ],
      { write: false },
    );
  const forget = (n: number, change: LabelChange): void => {
    known.items.delete(n);
    for (const label of [...change.add, ...change.remove]) known.labels.delete(label);
  };
  const sent = (n: number, change: LabelChange): Op<boolean, TrackerError> =>
    op<{ errors: TrackerError }>('graph-labels-sent')(async (ctx) => {
      const labels = [...change.add, ...change.remove];
      if (change.add.length === 0) forget(n, change);
      if (knownIDs(known, n, change) === undefined) {
        learn(known, await ctx.use(lookUp(n, labels)), n, labels);
      }
      const ids = knownIDs(known, n, change);
      if (ids === undefined) return false;
      const parts = partsOf(ids, change);
      const output = await ctx.use(run(changeArgs(ids.item, parts), { write: true }));
      const verdict = verdictOf(output, parts);
      if (verdict.kind !== 'renamed') return verdict.kind === 'done';
      forget(n, change);
      const undo = undoParts(verdict.undo);
      if (undo.some((part) => part.ids.length > 0)) {
        await ctx.use(run(changeArgs(ids.item, undo), { write: true }));
      }
      return false;
    });
  return (rest: ChangeLabels): ChangeLabels =>
    (n, change) =>
      op<{ errors: TrackerError }>('graph-labels')(async (ctx) => {
        if (change.add.length + change.remove.length === 0) return;
        const got = await ctx.use(asResult(sent(n, change)));
        if (got.kind === 'ok' && got.value) return;
        if (got.kind === 'defect' || got.kind === 'aborted') return panic(causeOf(got));
        forget(n, change);
        if (got.kind === 'failure' && !FALL_BACK.includes(got.error.class)) {
          return ctx.fail(got.error);
        }
        await ctx.use(rest(n, change));
      });
}
