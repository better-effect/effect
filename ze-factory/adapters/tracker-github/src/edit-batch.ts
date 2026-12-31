import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { afterSent, isUnsent } from '@better-effect/zf-model';
import type { TrackerError } from '@better-effect/zf-model';
import { errorPathsOf, graphDataOf, touches } from './graph-ids.ts';
import { BODY_FILE } from './gh-tools.ts';
import type { GhRun } from './gh-tools.ts';
import { gatherer, heard } from './held-batch.ts';
import { recordField, textField } from './row-fields.ts';

export const BATCH_EDITS = 25;

export type EditComment = (id: number, body: string) => Op<void, TrackerError>;

interface Edit {
  readonly node: string;
  readonly body: string;
  readonly dropped: () => boolean;
}

export function editsPayload(edits: readonly Pick<Edit, 'node' | 'body'>[]): string {
  const names = edits.map((_, at) => `$i${String(at)}:ID!,$b${String(at)}:String!`);
  const parts = edits.map(
    (_, at) =>
      `e${String(at)}:updateIssueComment(input:{id:$i${String(at)},body:$b${String(at)}}){issueComment{id}}`,
  );
  const variables = Object.fromEntries(
    edits.flatMap(({ node, body }, at) => [
      [`i${String(at)}`, node],
      [`b${String(at)}`, body],
    ]),
  );
  return JSON.stringify({ query: `mutation(${names.join(',')}){${parts.join(' ')}}`, variables });
}

export function editedIn(output: string, at: number): boolean {
  const alias = `e${String(at)}`;
  const data = graphDataOf(output);
  if (data === undefined || touches(errorPathsOf(output), [alias])) return false;
  const update = recordField(data, alias);
  const comment = update === undefined ? undefined : recordField(update, 'issueComment');
  return comment !== undefined && textField(comment, 'id') !== undefined;
}

export function batchedEdits(input: {
  readonly run: GhRun;
  readonly nodeOf: (id: number) => string | undefined;
  readonly rest: EditComment;
  readonly gapMs: number;
}): EditComment {
  const { run, nodeOf, rest, gapMs } = input;
  const gather = gatherer<Edit, ReadonlySet<Edit>>({
    gapMs,
    most: BATCH_EDITS,
    send: (entries) =>
      op<{ errors: TrackerError }>('edit-comments')(async (ctx) => {
        const live = entries.filter((edit) => !edit.dropped());
        if (live.length === 0) return new Set<Edit>();
        const output = await ctx.use(
          run(['api', 'graphql', '--input', BODY_FILE], {
            write: true,
            partial: true,
            body: editsPayload(live),
          }),
        );
        return new Set(live.filter((_, at) => editedIn(output, at)));
      }),
  });
  return (id, body) =>
    op<{ errors: TrackerError }>('edit-comment-batched')(async (ctx) => {
      const node = nodeOf(id);
      if (node === undefined) return ctx.use(rest(id, body));
      const edit: Edit = { node, body, dropped: () => ctx.signal.aborted };
      const { answer } = gather(edit, ctx);
      const got = await heard(answer, ctx.signal);
      if (got.kind === 'ok' && got.value.has(edit)) return undefined;
      if (got.kind === 'failure') {
        const { error } = got;
        if (error.class === 'rate-limited' || isUnsent(error)) return ctx.fail(error);
      }
      ctx.signal.throwIfAborted();
      return ctx.use(afterSent(rest(id, body)));
    });
}
