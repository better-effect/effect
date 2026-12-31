import { describe, expect, it } from '@rstest/core';
import { err, ok, run, scope, settle, yieldNow } from '@better-effect/kernel';
import type { Clock, Op } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { TrackerError } from '@better-effect/zf-model';
import { batchedEdits, editedIn, editsPayload } from '../src/edit-batch.ts';
import type { GhRun, GhRunOptions } from '../src/gh-tools.ts';

function answer(ids: readonly (string | null)[], errors?: unknown): string {
  const data = Object.fromEntries(
    ids.map((id, at) => [`e${String(at)}`, id === null ? null : { issueComment: { id } }]),
  );
  return JSON.stringify({ data, ...(errors === undefined ? {} : { errors }) });
}

function bodyIn(text: string | undefined): Readonly<Record<string, unknown>> {
  const parsed = parseJson(text ?? '');
  return parsed.kind === 'ok' && isRecord(parsed.value) ? parsed.value : {};
}

function failure(name: TrackerError['class']): TrackerError {
  return new TrackerError({ message: name, class: name, status: undefined, write: true });
}

function rigOf(reply: () => string | TrackerError, gap: () => Promise<unknown> = yieldNow) {
  const sent: { readonly args: readonly string[]; readonly options: GhRunOptions }[] = [];
  const rested: number[] = [];
  const send: GhRun = (args, options) => {
    sent.push({ args, options });
    const said = reply();
    return async () => Promise.resolve(typeof said === 'string' ? ok(said) : err(said));
  };
  const rest = (id: number): Op<void, TrackerError> => {
    rested.push(id);
    return async () => Promise.resolve(ok(undefined));
  };
  const nodeOf = (id: number): string | undefined => (id < 90 ? `IC_${String(id)}` : undefined);
  const clock: Clock = {
    now: () => 0,
    sleep: async () => {
      await gap();
    },
  };
  const edit = batchedEdits({ run: send, nodeOf, rest, gapMs: 1000 });
  const done = async (id: number, body: string): Promise<string> => {
    const got = await edit(id, body)({}, { clock });
    return got.kind === 'failure' ? got.error.class : got.kind;
  };
  return { sent, rested, done, edit, clock };
}

describe('the beats of many slots in one write: unit tests generated from this BDD description: Given comment edits that come inside one short gap, When their node ids are known, Then one GraphQL request edits them all and each caller learns its own result, an edit that the answer does not confirm goes through REST alone, a comment with no known node goes through REST, a rate limit fails every caller with no second write, and an edit whose caller stopped before the send is left out', () => {
  it('[GHE-01] three edits give one request with three aliases, sent as a write with a body file (valid)', async () => {
    const rig = rigOf(() => answer(['IC_1', 'IC_2', 'IC_3']));
    const got = await Promise.all([rig.done(1, 'a'), rig.done(2, 'b'), rig.done(3, 'c')]);
    expect(got).toStrictEqual(['ok', 'ok', 'ok']);
    expect(rig.sent).toHaveLength(1);
    expect(rig.sent[0]?.args).toStrictEqual(['api', 'graphql', '--input', '{body-file}']);
    expect(rig.sent[0]?.options).toMatchObject({ write: true, partial: true });
    expect(bodyIn(rig.sent[0]?.options.body)).toMatchObject({
      variables: { i0: 'IC_1', b0: 'a', i2: 'IC_3', b2: 'c' },
    });
    expect(rig.rested).toStrictEqual([]);
  });

  it('[GHE-02] an edit that the answer does not confirm goes through REST alone, and so does an unknown comment (invalid)', async () => {
    const rig = rigOf(() => answer(['IC_1', null], [{ message: 'gone', path: ['e1'] }]));
    await Promise.all([rig.done(1, 'a'), rig.done(2, 'b'), rig.done(95, 'c')]);
    expect(rig.sent).toHaveLength(1);
    expect(rig.rested.toSorted((a, b) => a - b)).toStrictEqual([2, 95]);
  });

  it('[GHE-03] a rate limit fails each caller with no REST write, an unclear failure asks REST (exceptional)', async () => {
    const limited = rigOf(() => failure('rate-limited'));
    const got = await Promise.all([limited.done(1, 'a'), limited.done(2, 'b')]);
    expect(got).toStrictEqual(['rate-limited', 'rate-limited']);
    expect(limited.rested).toStrictEqual([]);
    const unclear = rigOf(() => failure('ambiguous-write'));
    expect(await unclear.done(1, 'a')).toBe('ok');
    expect(unclear.rested).toStrictEqual([1]);
  });

  it('[GHE-04] an edit whose caller stopped in the gap is not sent, so a released claim is not written again (exceptional)', async () => {
    let open: () => void = () => undefined;
    const gap = new Promise<void>((resolve) => {
      open = resolve;
    });
    const rig = rigOf(
      () => answer(['IC_2']),
      async () => gap,
    );
    const stopped = run(
      scope<undefined, never, object>(async (tasks) => {
        tasks.spawn(settle(rig.edit(1, 'late')));
        await yieldNow();
        await tasks.abort('released');
        return undefined;
      }),
      {},
      { clock: rig.clock },
    );
    const other = rig.done(2, 'b');
    await stopped;
    open();
    expect(await other).toBe('ok');
    expect(rig.sent).toHaveLength(1);
    expect(bodyIn(rig.sent[0]?.options.body)).toMatchObject({ variables: { i0: 'IC_2', b0: 'b' } });
    expect(rig.rested).not.toContain(1);
  });

  it('[GHE-05] a body never becomes a part of the query text, and an odd answer confirms nothing (invalid)', () => {
    const text = editsPayload([{ node: 'IC_1', body: '"}) evil' }]);
    const query = bodyIn(text)['query'];
    expect(String(query)).not.toContain('evil');
    expect(editedIn('odd', 0)).toBe(false);
    expect(editedIn(answer(['IC_1']), 1)).toBe(false);
  });
});
