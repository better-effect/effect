import { describe, expect, it } from '@rstest/core';
import { ok, panic, run } from '@better-effect/kernel';
import type { GeneratorConfig, GeneratorRun } from '@better-effect/zf-model';
import type { ExecRule } from '@better-effect/zf-testkit';
import { heldOf } from '../src/finish-common.ts';
import type { ActInput } from '../src/finish-stage.ts';
import {
  MAX_GENERATED,
  isOutput,
  knownRun,
  madeRun,
  memoryGenerated,
} from '../src/generate-memory.ts';
import type { GeneratorMemory, SeenTree } from '../src/generate-memory.ts';
import { regenerated } from '../src/proposal-generate.ts';
import type { GenerateInput } from '../src/proposal-generate.ts';
import { WORKTREE, finishBench } from '../src/testkit/finish-bench.ts';

const SOURCE = 'packages/kernel/src/op.ts';
const REPORT = 'packages/kernel/etc/kernel.api.md';
const PAGE = 'packages/kernel/docs/op.md';
const FILES = [SOURCE];
const TASKS = ['kernel:api-report'];
const WRITE = 'pnpm nx run kernel:api-report-write';
const PAGES = 'pnpm nx run tools:doc-pages';
const GENERATORS = [
  {
    when: '^packages/([a-z-]+)/src/',
    repairs: '^([a-z-]+):api-report$',
    writes: 'packages/$1/etc/$1.api.md',
    command: ['pnpm', 'nx', 'run', '$1:api-report-write'],
  },
  {
    when: '^packages/([a-z-]+)/src/',
    writes: 'packages/$1/docs/',
    command: PAGES.split(' '),
  },
];

type Tree = Record<string, string>;

function entriesText(tree: Tree): string {
  return Object.entries(tree)
    .map(([file, blob]) => `100644 ${blob.repeat(40)} 0\t${file}\0`)
    .join('');
}

interface Script {
  readonly generated?: GeneratorMemory | undefined;
  readonly rules?: readonly ExecRule[];
  readonly status?: readonly string[];
  readonly tags?: string;
  readonly modules?: string;
  readonly generators?: readonly GeneratorConfig[];
}

function seededBench(script: Script) {
  const { rules = [], status = [], tags = '', modules = 'layout: a' } = script;
  return finishBench({
    state: 'green',
    rules: [...rules, { match: ['pnpm'] }],
    git: { status, tags },
    texts: { [`${WORKTREE}/node_modules/.modules.yaml`]: modules },
  });
}

function memoryOf(script: Script): { readonly generated?: GeneratorMemory } {
  if (!Object.hasOwn(script, 'generated')) return { generated: memoryGenerated() };
  return script.generated === undefined ? {} : { generated: script.generated };
}

function benchOf(script: Script = {}) {
  const tree: Tree = { [SOURCE]: 'a', [REPORT]: 'a', [PAGE]: 'a' };
  const bench = seededBench(script);
  const d = {
    ...bench.deps,
    generators: script.generators ?? GENERATORS,
    exists: () => async () => Promise.resolve(ok(true)),
    git: {
      ...bench.deps.git,
      indexEntries: () => async () => Promise.resolve(ok(entriesText(tree))),
    },
    gating: { ...bench.deps.gating, ...memoryOf(script) },
  };
  const held =
    heldOf(d, bench.cell.get().slots[0]?.slot ?? '') ?? panic(new Error('the slot holds no run'));
  const a: ActInput = {
    d,
    r: { slot: held.slot.slot, from: 'result', stopping: 'drain' },
    order: bench.input.order,
    result: bench.input.result,
  };
  const go = async (input: Partial<GenerateInput> = {}) => {
    const from = bench.exec.calls.length;
    const made = await run(regenerated(a, held, { path: WORKTREE, files: FILES, ...input }));
    return {
      made: made.kind === 'ok' ? made.value : undefined,
      ran: bench.exec.calls.slice(from).map((call) => [call.command, ...call.args].join(' ')),
    };
  };
  return { bench, tree, go };
}

const BROKEN: ExecRule = {
  match: ['pnpm', 'nx', 'run', 'kernel:api-report-write'],
  output: { code: 1, stderr: 'no doc block' },
};

const RUN: GeneratorRun = { writes: REPORT, command: WRITE.split(' ') };

function seen(blobs: Tree, modules = 'm'): SeenTree {
  return {
    modules,
    entries: Object.entries(blobs).map(([file, blob]) => ({ file, line: `${blob} ${file}` })),
  };
}

describe('generators once for one tree: unit tests generated from this BDD description: Given a runner that remembers in its memory what a generator made of a tree, When the director writes the generated files again in the same run, Then the same tree runs no generator (GNM-01), a changed source or a changed output runs it again (GNM-02, GNM-03), a failure of the same tree gives the same note with no run (GNM-04) and runs again when the model asks for it (GNM-05), a timeout is not remembered (GNM-06), an unstaged file, a hidden file or no memory runs every generator (GNM-07, GNM-08), a source that moved during the run is not remembered (GNM-09), and the memory keeps the newest run of a command and is bounded (GNM-10)', () => {
  it('[GNM-01] the second pass over the same tree runs no generator and logs one event for each (valid)', async () => {
    const { bench, go } = benchOf();
    expect((await go()).ran).toStrictEqual([WRITE, PAGES]);
    const second = await go();
    expect(second.ran).toStrictEqual([]);
    expect(second.made).toStrictEqual({ kind: 'done', written: [], notes: [] });
    expect(
      bench.log.events
        .filter((event) => event.event === 'generate-reused')
        .map((event) => event.detail),
    ).toStrictEqual([
      { command: WRITE, failed: false },
      { command: PAGES, failed: false },
    ]);
  });

  it('[GNM-02] a changed source runs both generators again (valid)', async () => {
    const { tree, go } = benchOf();
    await go();
    tree[SOURCE] = 'b';
    expect((await go()).ran).toStrictEqual([WRITE, PAGES]);
  });

  it('[GNM-03] an output that somebody changed after the run is written again, and the output of a later generator does not count for an earlier one (invalid)', async () => {
    const { tree, go } = benchOf();
    await go();
    tree[PAGE] = 'b';
    expect((await go()).ran).toStrictEqual([PAGES]);
    tree[REPORT] = 'c';
    expect((await go()).ran).toStrictEqual([WRITE, PAGES]);
  });

  it('[GNM-04] a generator that failed on this tree is not run again after the gate names its task, and the note is the same (invalid)', async () => {
    const { go } = benchOf({ rules: [BROKEN] });
    const first = await go();
    const second = await go({ files: [], failedTasks: TASKS });
    expect(second.ran).toStrictEqual([]);
    expect(second.made).toStrictEqual(first.made);
    expect(second.made).toMatchObject({ notes: [expect.stringContaining('no doc block')] });
  });

  it('[GNM-05] a fresh pass, which the model asks for with a change of no file, runs the generators again (valid)', async () => {
    const { go } = benchOf({ rules: [BROKEN] });
    await go();
    expect((await go({ fresh: true })).ran).toStrictEqual([WRITE, PAGES]);
  });

  it('[GNM-06] a generator that ran too long is not remembered (exceptional)', async () => {
    const { go } = benchOf({ rules: [{ match: WRITE.split(' '), error: 'timeout' }] });
    await go();
    expect((await go()).ran).toStrictEqual([WRITE]);
  });

  it('[GNM-07] an unstaged file and a file that the index hides turn the memory off (invalid)', async () => {
    for (const script of [{ status: [` M ${SOURCE}`] }, { tags: `h ${SOURCE}\0` }]) {
      const { go } = benchOf(script);
      await go();
      expect((await go()).ran).toStrictEqual([WRITE, PAGES]);
    }
    const staged = benchOf({ status: [`M  ${SOURCE}`] });
    await staged.go();
    expect((await staged.go()).ran).toStrictEqual([]);
  });

  it('[GNM-08] a runner with no memory runs every generator each time (valid)', async () => {
    const { go } = benchOf({ generated: undefined });
    await go();
    expect((await go()).ran).toStrictEqual([WRITE, PAGES]);
  });

  it('[GNM-09] a source or an install that changed during the run gives no record, and another run, install or command finds none (exceptional)', () => {
    const before = seen({ [SOURCE]: 'a', [REPORT]: 'a' });
    const base = { runID: 'r1', run: RUN, later: [REPORT], before, note: undefined };
    const after = seen({ [SOURCE]: 'a', [REPORT]: 'b' });
    expect(madeRun({ ...base, after: seen({ [SOURCE]: 'b' }) })).toBeUndefined();
    expect(madeRun({ ...base, after: { ...after, modules: 'n' } })).toBeUndefined();
    expect(madeRun({ ...base, before: seen({}), after: seen({}) })).toBeUndefined();
    const memory = memoryGenerated();
    const made = madeRun({ ...base, after });
    if (made !== undefined) memory.save(made);
    expect(knownRun(memory, { runID: 'r1', run: RUN, tree: after })).toBe(made);
    expect(knownRun(memory, { runID: 'r1', run: RUN, tree: before })).toBeUndefined();
    expect(knownRun(memory, { runID: 'r2', run: RUN, tree: after })).toBeUndefined();
    expect(
      knownRun(memory, { runID: 'r1', run: RUN, tree: { ...after, modules: 'n' } }),
    ).toBeUndefined();
    expect(
      knownRun(memory, { runID: 'r1', run: { ...RUN, command: ['x'] }, tree: after }),
    ).toBeUndefined();
  });

  it('[GNM-10] the memory keeps the newest record of one command of one run and at most 300 records (valid)', () => {
    const memory = memoryGenerated();
    const one = { runID: 'r', command: 'c', modules: 'm', later: [], inputs: 'i', outputs: 'o' };
    memory.save(one);
    memory.save({ ...one, inputs: 'j' });
    expect(memory.read().map((held) => held.inputs)).toStrictEqual(['j']);
    for (let at = 0; at < MAX_GENERATED; at += 1) memory.save({ ...one, runID: String(at) });
    expect(memory.read()).toHaveLength(MAX_GENERATED);
    expect(memory.read()[0]?.runID).toBe('0');
    expect(isOutput('packages/kernel/docs/', PAGE)).toBe(true);
    expect(isOutput(REPORT, PAGE)).toBe(false);
  });

  it('[GNM-11] a generator with two outputs is not run again on the same tree, and a change of either output runs it again (valid, invalid)', async () => {
    const generators = [
      { when: '^packages/kernel/src/', writes: [REPORT, PAGE], command: WRITE.split(' ') },
    ];
    for (const output of [REPORT, PAGE]) {
      const { tree, go } = benchOf({ generators });
      expect((await go()).ran).toStrictEqual([WRITE]);
      expect((await go()).ran).toStrictEqual([]);
      tree[output] = 'b';
      expect((await go()).ran).toStrictEqual([WRITE]);
    }
  });
});
