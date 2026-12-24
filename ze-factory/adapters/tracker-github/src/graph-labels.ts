import { asResult, causeOf, op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { FailureClass, TrackerError } from '@better-effect/zf-model';
import type { LabelChange } from '@better-effect/zf-ports';
import { graphDataOf, repositoryOf } from './graph-ids.ts';
import { recordField, textField } from './row-fields.ts';
import type { Row } from './row-fields.ts';
import type { GhRun } from './gh-tools.ts';

const FALL_BACK: readonly FailureClass[] = Object.freeze(['invalid-transition', 'unrecognized']);

export type ChangeLabels = (n: number, change: LabelChange) => Op<void, TrackerError>;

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

function idsArgs(repository: string, n: number, labels: readonly string[]): readonly string[] {
  const [owner = '', name = ''] = repository.split('/');
  return [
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
  ];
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

function idsOf(output: string, change: LabelChange): IDs | undefined {
  const row = repositoryOf(output);
  const item = idIn(row, 'item');
  const labels = [...change.add, ...change.remove].flatMap(
    (_name, at) => idIn(row, `l${String(at)}`) ?? [],
  );
  const whole = labels.length === change.add.length + change.remove.length;
  if (item === undefined || !whole) return undefined;
  const cut = change.add.length;
  return { item, add: labels.slice(0, cut), remove: labels.slice(cut) };
}

function changed(output: string, ids: IDs): boolean {
  const data = graphDataOf(output);
  const landed = (alias: string, asked: readonly string[]): boolean =>
    asked.length === 0 || (data !== undefined && recordField(data, alias) !== undefined);
  return landed('add', ids.add) && landed('remove', ids.remove);
}

export function graphLabels(run: GhRun, repository: string): (rest: ChangeLabels) => ChangeLabels {
  const sent = (n: number, change: LabelChange): Op<boolean, TrackerError> =>
    op<{ errors: TrackerError }>('graph-labels-sent')(async (ctx) => {
      const labels = [...change.add, ...change.remove];
      const found = await ctx.use(run(idsArgs(repository, n, labels), { write: false }));
      const ids = idsOf(found, change);
      if (ids === undefined) return false;
      return changed(await ctx.use(run(changeArgs(ids), { write: true })), ids);
    });
  return (rest: ChangeLabels): ChangeLabels =>
    (n, change) =>
      op<{ errors: TrackerError }>('graph-labels')(async (ctx) => {
        if (change.add.length + change.remove.length === 0) return;
        const got = await ctx.use(asResult(sent(n, change)));
        if (got.kind === 'ok' && got.value) return;
        if (got.kind === 'defect' || got.kind === 'aborted') return panic(causeOf(got));
        if (got.kind === 'failure' && !FALL_BACK.includes(got.error.class)) {
          return ctx.fail(got.error);
        }
        await ctx.use(rest(n, change));
      });
}
