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
const RENAMED = bodyOf({
  data: { repository: { item: { id: 'I_7' }, l0: { id: 'L_green_2' }, l1: { id: 'L_red' } } },
});
const DONE = bodyOf({ data: { add: { labelable: {} }, remove: { labelable: {} } } });
const HALF = bodyOf({ data: { add: { labelable: {} }, remove: null } });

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

describe('labels in one request: unit tests generated from this BDD description: Given a change that adds and removes labels of an item, When the change is sent, Then one lookup finds the ids by name for this change alone and one mutation adds and removes, so a renamed label is never written with an old id, a missing label or a refused or half answer falls back to the old calls, and a rate limit, an outage or an unsure write fails with no second write', () => {
  it('[GLB-01] each swap is one lookup and one write, also the second swap of the same labels (valid)', async () => {
    const bench = benchOf([IDS, DONE, IDS, DONE]);
    expect(await bench.change(7, SWAP)).toBe('ok');
    expect(await bench.change(7, SWAP)).toBe('ok');
    expect(bench.sent.map((each) => each.write)).toStrictEqual([false, true, false, true]);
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

  it('[GLB-04] a half answer or a refused mutation goes to the old calls (invalid)', async () => {
    const bench = benchOf([IDS, HALF, IDS, { fails: 'invalid-transition' }]);
    expect(await bench.change(7, SWAP)).toBe('ok');
    expect(await bench.change(7, SWAP)).toBe('ok');
    expect(bench.sent.map((each) => each.write)).toStrictEqual([false, true, false, true]);
    expect(bench.rest).toStrictEqual([7, 7]);
  });

  it('[GLB-06] a label that was renamed and made again between two swaps is written with its new id, and no write names the old id (exceptional)', async () => {
    const bench = benchOf([IDS, DONE, RENAMED, DONE]);
    expect(await bench.change(7, SWAP)).toBe('ok');
    expect(await bench.change(7, SWAP)).toBe('ok');
    expect(bench.sent[3]?.args).toContain('add0=L_green_2');
    expect(bench.sent[3]?.args).not.toContain('add0=L_green');
    expect(bench.rest).toStrictEqual([]);
  });

  it('[GLB-07] a label that was renamed and not made again gets no mutation, so a label that the item has under the new name stays (exceptional)', async () => {
    const bench = benchOf([IDS, DONE, NO_LABEL]);
    expect(await bench.change(7, SWAP)).toBe('ok');
    expect(await bench.change(7, SWAP)).toBe('ok');
    expect(bench.sent.map((each) => each.write)).toStrictEqual([false, true, false]);
    expect(bench.rest).toStrictEqual([7]);
  });

  it('[GLB-08] a failed lookup of a rate limit fails with its class and writes nothing (exceptional)', async () => {
    const bench = benchOf([{ fails: 'rate-limited' }]);
    expect(await bench.change(7, SWAP)).toBe('rate-limited');
    expect(bench.sent).toHaveLength(1);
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
