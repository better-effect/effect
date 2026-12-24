import { asResult, causeOf, op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { FailureClass, TrackerError } from '@better-effect/zf-model';
import type { LabelChange } from '@better-effect/zf-ports';
import { graphDataOf, repositoryOf } from './graph-ids.ts';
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

function idsQuery(labels: readonly string[]): string {
  const names = labels.map((_name, at) => `,$l${String(at)}:String!`).join('');
  const rows = labels
    .map((_name, at) => ` l${String(at)}:label(name:$l${String(at)}){id}`)
    .join('');
  return `query($o:String!,$r:String!,$n:Int!${names}){repository(owner:$o,name:$r){item:issueOrPullRequest(number:$n){... on Issue{id} ... on PullRequest{id}}${rows}}}`;
}

function partOf(alias: string, mutation: string, ids: readonly string[]): string {
  if (ids.length === 0) return '';
  const refs = ids.map((_id, at) => `$${alias}${String(at)}`).join(',');
  return ` ${alias}:${mutation}(input:{labelableId:$id,labelIds:[${refs}]}){labelable{__typename}}`;
}

function changeArgs(ids: IDs): readonly string[] {
  const named = [
    ...ids.add.map((id, at) => [`add${String(at)}`, id] as const),
    ...ids.remove.map((id, at) => [`remove${String(at)}`, id] as const),
  ];
  const variables = named.map(([name]) => `,$${name}:ID!`).join('');
  const parts = `${partOf('add', 'addLabelsToLabelable', ids.add)}${partOf('remove', 'removeLabelsFromLabelable', ids.remove)}`;
  return [
    'api',
    'graphql',
    '-f',
    `query=mutation($id:ID!${variables}){${parts} }`,
    '-f',
    `id=${ids.item}`,
    ...named.flatMap(([name, id]) => ['-f', `${name}=${id}`]),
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

function changed(output: string, ids: IDs): boolean {
  const data = graphDataOf(output);
  const landed = (alias: string, asked: readonly string[]): boolean =>
    asked.length === 0 || (data !== undefined && recordField(data, alias) !== undefined);
  return landed('add', ids.add) && landed('remove', ids.remove);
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
  const sent = (n: number, change: LabelChange): Op<boolean, TrackerError> =>
    op<{ errors: TrackerError }>('graph-labels-sent')(async (ctx) => {
      const labels = [...change.add, ...change.remove];
      if (knownIDs(known, n, change) === undefined) {
        learn(known, await ctx.use(lookUp(n, labels)), n, labels);
      }
      const ids = knownIDs(known, n, change);
      return (
        ids !== undefined && changed(await ctx.use(run(changeArgs(ids), { write: true })), ids)
      );
    });
  return (rest: ChangeLabels): ChangeLabels =>
    (n, change) =>
      op<{ errors: TrackerError }>('graph-labels')(async (ctx) => {
        if (change.add.length + change.remove.length === 0) return;
        const got = await ctx.use(asResult(sent(n, change)));
        if (got.kind === 'ok' && got.value) return;
        if (got.kind === 'defect' || got.kind === 'aborted') return panic(causeOf(got));
        known.items.delete(n);
        for (const label of [...change.add, ...change.remove]) known.labels.delete(label);
        if (got.kind === 'failure' && !FALL_BACK.includes(got.error.class)) {
          return ctx.fail(got.error);
        }
        await ctx.use(rest(n, change));
      });
}
