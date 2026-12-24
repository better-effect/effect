import { describe, expect, it } from '@rstest/core';
import { err, ok } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import type { FailureClass } from '@better-effect/zf-model';
import type { LabelChange } from '@better-effect/zf-ports';
import { graphLabels } from '../src/graph-labels.ts';
import type { ChangeLabels } from '../src/graph-labels.ts';
import type { GhRun } from '../src/gh-tools.ts';

type Answer = { readonly body: string } | { readonly fails: FailureClass };

function bodyOf(data: object): Answer {
  return { body: JSON.stringify(data) };
}

const SWAP: LabelChange = { add: ['stage:green'], remove: ['stage:red'] };
const IDS = bodyOf({
  data: { repository: { item: { id: 'I_7' }, l0: { id: 'L_green' }, l1: { id: 'L_red' } } },
});
const NO_LABEL = bodyOf({
  data: { repository: { item: { id: 'I_7' }, l0: null, l1: { id: 'L_red' } } },
});
const SAME = { n0: { id: 'L_green' } };

function landed(
  added: object,
  removed: object | null,
  before: readonly string[] = ['L_red'],
): Answer {
  const labels = { nodes: before.map((id) => ({ id })) };
  return bodyOf({
    data: {
      add: { labelable: { labels, repository: added } },
      remove: removed === null ? null : { labelable: { labels, repository: removed } },
    },
  });
}

const DONE = landed(SAME, { n0: { id: 'L_red' } });
const HALF = landed(SAME, null);

interface Bench {
  readonly sent: { readonly args: readonly string[]; readonly write: boolean }[];
  readonly rest: number[];
  readonly change: (n: number, change: LabelChange) => Promise<string>;
}

function resultOf(answer: Answer | undefined): Result<string, TrackerError> {
  if (answer !== undefined && 'body' in answer) return ok(answer.body);
  const cls = answer?.fails ?? 'unrecognized';
  return err(new TrackerError({ message: cls, class: cls, status: undefined, write: true }));
}

function benchOf(answers: Answer[]): Bench {
  const sent: Bench['sent'] = [];
  const rest: number[] = [];
  const run: GhRun = (args, options) => async () => {
    sent.push({ args, write: options.write });
    return Promise.resolve(resultOf(answers.shift()));
  };
  const old: ChangeLabels = (n) => async () => {
    rest.push(n);
    return Promise.resolve(ok(undefined));
  };
  const labels = graphLabels(run, 'o/r')(old);
  const change: Bench['change'] = async (n, asked) => {
    const got = await labels(n, asked)({});
    return got.kind === 'failure' ? got.error.class : got.kind;
  };
  return { sent, rest, change };
}

describe('labels in one request: unit tests generated from this BDD description: Given a change that adds and removes labels of an item, When the change is sent, Then one lookup finds the ids once and one mutation adds and removes, a missing label or a refused or half answer falls back to the old calls, a label that was renamed since its id was kept is found in the answer and the wrong change is undone, and a rate limit, an outage or an unsure write fails with no second write', () => {
  it('[GLB-01] a swap is one lookup and one write, and the next swap with known ids is one write only (valid)', async () => {
    const bench = benchOf([IDS, DONE, DONE]);
    expect(await bench.change(7, SWAP)).toBe('ok');
    expect(await bench.change(7, SWAP)).toBe('ok');
    expect(bench.sent.map((each) => each.write)).toStrictEqual([false, true, true]);
    const text = bench.sent[1]?.args.join(' ') ?? '';
    expect(text).toContain('addLabelsToLabelable');
    expect(text).toContain('removeLabelsFromLabelable');
    expect(bench.sent[1]?.args).toContain('id=I_7');
    expect(bench.sent[1]?.args).toContain('add0=L_green');
    expect(bench.sent[1]?.args).toContain('remove0=L_red');
    expect(bench.rest).toStrictEqual([]);
  });

  it('[GLB-02] an empty change sends nothing, and a change that only adds sends no remove (valid)', async () => {
    const bench = benchOf([IDS, DONE]);
    expect(await bench.change(7, { add: [], remove: [] })).toBe('ok');
    expect(bench.sent).toHaveLength(0);
    expect(await bench.change(7, { add: ['stage:green'], remove: [] })).toBe('ok');
    expect(bench.sent[1]?.args.join(' ')).not.toContain('removeLabelsFromLabelable');
  });

  it('[GLB-03] a label that the repository does not have goes to the old calls with no mutation (invalid)', async () => {
    const bench = benchOf([NO_LABEL]);
    expect(await bench.change(7, SWAP)).toBe('ok');
    expect(bench.sent.map((each) => each.write)).toStrictEqual([false]);
    expect(bench.rest).toStrictEqual([7]);
  });

  it('[GLB-04] a half answer or a refused mutation forgets the ids and goes to the old calls (invalid)', async () => {
    const bench = benchOf([IDS, HALF, IDS, { fails: 'invalid-transition' }]);
    expect(await bench.change(7, SWAP)).toBe('ok');
    expect(await bench.change(7, SWAP)).toBe('ok');
    expect(bench.sent.map((each) => each.write)).toStrictEqual([false, true, false, true]);
    expect(bench.rest).toStrictEqual([7, 7]);
  });

  it('[GLB-06] a kept id whose label has another name now is seen in the answer, the wrong change is undone, and the change goes by name (exceptional)', async () => {
    const renamed = landed({ n0: { id: 'L_new' } }, { n0: null }, ['L_green', 'L_red']);
    const bench = benchOf([IDS, DONE, renamed, DONE, IDS, DONE]);
    expect(await bench.change(7, SWAP)).toBe('ok');
    expect(await bench.change(7, SWAP)).toBe('ok');
    expect(bench.sent.map((each) => each.write)).toStrictEqual([false, true, true, true]);
    expect(bench.sent[3]?.args).toContain('add0=L_red');
    expect(bench.sent[3]?.args).toContain('remove0=L_green');
    expect(bench.rest).toStrictEqual([7]);
    expect(await bench.change(7, SWAP)).toBe('ok');
    expect(bench.sent[4]?.write).toBe(false);
  });

  it('[GLB-07] a renamed label that the item did not have before the removal is not added back (invalid)', async () => {
    const gone = landed(SAME, { n0: null }, ['L_green']);
    const bench = benchOf([IDS, gone]);
    expect(await bench.change(7, SWAP)).toBe('ok');
    expect(bench.sent).toHaveLength(2);
    expect(bench.rest).toStrictEqual([7]);
  });

  it('[GLB-08] a change that only removes looks its ids up each time, for its answer cannot show the state before (valid)', async () => {
    const only: LabelChange = { add: [], remove: ['stage:red'] };
    const found = bodyOf({
      data: { repository: { item: { id: 'I_7' }, l0: { id: 'L_red' } } },
    });
    const bench = benchOf([found, DONE, found, DONE]);
    expect(await bench.change(7, only)).toBe('ok');
    expect(await bench.change(7, only)).toBe('ok');
    expect(bench.sent.map((each) => each.write)).toStrictEqual([false, true, false, true]);
  });

  it('[GLB-10] an answer that does not say the names of now is no rename: nothing is undone and the change goes by name (exceptional)', async () => {
    const mute = bodyOf({ data: { add: { labelable: {} }, remove: { labelable: {} } } });
    const bench = benchOf([IDS, mute]);
    expect(await bench.change(7, SWAP)).toBe('ok');
    expect(bench.sent).toHaveLength(2);
    expect(bench.rest).toStrictEqual([7]);
  });

  it('[GLB-09] an undo that a rate limit refuses fails with its class and makes no change by name (exceptional)', async () => {
    const renamed = landed({ n0: null }, { n0: { id: 'L_red' } });
    const bench = benchOf([IDS, renamed, { fails: 'rate-limited' }]);
    expect(await bench.change(7, SWAP)).toBe('rate-limited');
    expect(bench.rest).toStrictEqual([]);
  });

  it('[GLB-05] a rate limit, an outage and an unsure write fail with their class and make no second write (exceptional)', async () => {
    for (const cls of ['rate-limited', 'outage', 'ambiguous-write'] as const) {
      const bench = benchOf([IDS, { fails: cls }]);
      expect(await bench.change(7, SWAP)).toBe(cls);
      expect(bench.rest).toStrictEqual([]);
    }
  });
});
