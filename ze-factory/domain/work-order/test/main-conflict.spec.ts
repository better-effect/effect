import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder } from '@better-effect/zf-state/testkit';
import { fakeGit, fakeLog, sampleOrder } from '@better-effect/zf-testkit';
import type { FakeGit } from '@better-effect/zf-testkit';
import type { WorkOrder, WorkState } from '@better-effect/zf-model';
import { gateExitsText } from '../src/follow-up-text.ts';
import {
  CONFLICT_FILE,
  MAIN_CLEARED_CAUSE,
  mainConflictInputs,
  mainConflictLines,
  refreshMainConflicts,
  MAIN_SIDES_MAX,
} from '../src/main-conflict.ts';
import { madeTreeOf, orderTreeOf } from '../src/tree-facts.ts';
import { orderProblems } from '../src/work-order-schema.ts';
import { renderOrder } from '../src/work-order-text.ts';

const RUN_DIR = '/runs/r';
const SIDES = `${RUN_DIR}/inputs/main-side`;
const RECORD = Object.freeze({
  path: '/main/.worktrees/red-12',
  name: 'red-12',
  branch: null,
  detached: true,
  scratch: false,
  madeByThisRun: false,
});

function orderOf(state: WorkState, conflicts: readonly string[]): WorkOrder {
  const order = sampleOrder();
  const tree = order.worktree;
  return {
    ...order,
    state,
    worktree: tree === null ? null : { ...tree, behindMain: 5, mainConflicts: conflicts },
  };
}

async function textOf(
  git: FakeGit,
  conflicts: readonly string[],
): Promise<{ readonly text: string; readonly files: ReturnType<typeof memoryFolder> }> {
  const files = memoryFolder();
  const made = valueOf(await run(mainConflictInputs({ git, files }, RUN_DIR, conflicts)));
  expect(made.map((item) => item.name)).toStrictEqual([CONFLICT_FILE]);
  return { text: made[0]?.text ?? '', files };
}

describe('conflict with main in the order: unit tests generated from this BDD description: Given a gate that a frozen test can stop, When green reads its exits, Then the dispute without a push is one of them (MCF-11); Given a branch whose merge with main has a conflict and a session that may run no git command, When the order is made, Then the order names the files, an input says how the conflict is cleared with file tools and holds the text of main for each file, a file that main deleted is to be named in remove, one that cannot be read is named as such, and a gate on a moved remote branch names one exit that needs no person', () => {
  it('[MCF-01] each file gets a copy of the text of main in the run folder, and the input names it (valid)', async () => {
    const git = fakeGit({ files: { 'origin/main:tools/project.json': '{"main":true}\n' } });
    const { text, files } = await textOf(git, ['tools/project.json']);
    expect(text).toContain(
      `- \`tools/project.json\`: the copy of main is \`${SIDES}/tools/project.json\`.`,
    );
    expect(text).toContain('Change no line that main changed, and no line next to one.');
    expect(text).toContain('the cause `environment: the conflict with main is cleared');
    expect(valueOf(await run(files.readText(`${SIDES}/tools/project.json`)))).toBe(
      '{"main":true}\n',
    );
  });

  it('[MCF-02] no conflict writes no input and adds no line (valid)', async () => {
    const files = memoryFolder();
    expect(
      valueOf(await run(mainConflictInputs({ git: fakeGit(), files }, RUN_DIR, []))),
    ).toStrictEqual([]);
    expect(mainConflictLines(sampleOrder())).toStrictEqual([]);
    expect(mainConflictLines({ ...sampleOrder(), worktree: null })).toStrictEqual([]);
  });

  it('[MCF-03] a file that main deleted is cleared with remove, and a path that leaves the repository and a read that fails are named with no copy (valid, invalid, exceptional)', async () => {
    const gone = await textOf(fakeGit(), ['a.ts', '../b.ts']);
    expect(gone.text).toContain(
      '- `a.ts`: main deleted this file. Name it in `remove` of your `change`',
    );
    expect(gone.text).not.toContain('cannot clear');
    expect(gone.text).toContain('- `../b.ts`: the text of main could not be read');
    const git = fakeGit();
    git.failNext('showFile', 'fatal: broken');
    const { text } = await textOf(git, ['a.ts']);
    expect(text).toContain('- `a.ts`: the text of main could not be read: fatal: broken');
  });

  it('[MCF-04] a long list holds a bounded number of copies and says how many files are left (invalid)', async () => {
    const names = Array.from({ length: MAIN_SIDES_MAX + 2 }, (_, at) => `f${String(at)}.ts`);
    const git = fakeGit();
    const { text } = await textOf(git, names);
    expect(git.calls.filter((call) => call.method === 'showFile')).toHaveLength(MAIN_SIDES_MAX);
    expect(text).toContain('- 2 more files, with no copy here.');
  });

  it('[MCF-05] the orders of red and of green say that the push is refused, and neither tells the session to merge (valid)', () => {
    const red = renderOrder(orderOf('red', ['a.ts', 'b.ts']));
    expect(red).toContain('5 commits behind origin/main, and a merge conflicts in: a.ts, b.ts.');
    expect(red).toContain('The gate main-merge refuses the push while the conflict is there');
    expect(red).not.toContain('this is no sign of a conflict');
    const green = renderOrder(orderOf('green', ['a.ts']));
    expect(green).toContain('The gate main-merge refuses the push while the conflict is there');
    const many = Array.from({ length: 12 }, (_, at) => `f${String(at)}.ts`);
    expect(mainConflictLines(orderOf('red', many))[0]).toContain('f9.ts and 2 more.');
  });

  it('[MCF-06] the files go from the made worktree into the event and into a valid order (valid)', () => {
    const log = fakeLog();
    const made = madeTreeOf(
      { log },
      { slot: 'w-1', runId: 'o/m/w-1@20261224T100000Z' },
      {
        record: RECORD,
        baseSha: 'a'.repeat(40),
        behindMain: 5,
        catchUpRefused: 'origin/main',
        mainConflicts: ['a.ts'],
      },
    );
    expect(log.events[0]).toMatchObject({
      event: 'catch-up-refused',
      detail: { path: RECORD.path, base: 'origin/main', behind: 5, conflicts: 1 },
    });
    expect(orderTreeOf(made)).toMatchObject({ behindMain: 5, mainConflicts: ['a.ts'] });
    expect(orderProblems(orderOf('red', ['a.ts']))).toStrictEqual([]);
  });

  it('[MCF-08] a refresh writes the copies and the input again from the newer main and names its commit, and an unknown commit falls back to the branch (valid, exceptional)', async () => {
    const files = memoryFolder();
    const shas = ['1'.repeat(40), '2'.repeat(40)];
    for (const sha of shas) {
      const git = fakeGit({
        remote: { 'origin/main': sha },
        files: { [`${sha}:a.ts`]: `${sha}\n` },
      });
      valueOf(await run(refreshMainConflicts({ git, files }, RUN_DIR, ['a.ts'])));
      expect(valueOf(await run(files.readText(`${SIDES}/a.ts`)))).toBe(`${sha}\n`);
      expect(valueOf(await run(files.readText(`${RUN_DIR}/inputs/${CONFLICT_FILE}`)))).toContain(
        `The copies hold the text of main at \`${sha}\`.`,
      );
    }
    const broken = fakeGit({ files: { 'origin/main:a.ts': 'main\n' } });
    broken.failNext('revParse', 'fatal: broken');
    expect((await textOf(broken, ['a.ts'])).text).toContain('the text of main at `origin/main`.');
  });

  it('[MCF-12] the input asks for no request that runs a generator and says that the director runs a listed one after the merge (valid)', async () => {
    const git = fakeGit({ files: { 'origin/main:a.json': '{}\n' } });
    for (const mergeInRun of [true, false]) {
      const context = { git, files: memoryFolder(), mergeInRun };
      const made = valueOf(await run(mainConflictInputs(context, RUN_DIR, ['a.json'])));
      const text = made[0]?.text ?? '';
      expect(text).not.toContain('run-target');
      expect(text.split('\n').filter((line) => line.startsWith('3. '))).toStrictEqual([
        '3. A generated file: write the text of main only. No request runs a generator. When the config of the agent-director lists the generator, the agent-director runs it after main is merged.',
      ]);
    }
  });

  it('[MCF-09] a leftover that was left aside while the worktree was made is logged as kept with its reason (invalid)', () => {
    const log = fakeLog();
    const claimed = { slot: 'w-1', runId: 'o/m/w-1@20261224T100000Z' };
    const aside = { path: '/w/red-12', name: 'red-12', why: 'git refused the merge' };
    const facts = {
      record: RECORD,
      baseSha: 'a'.repeat(40),
      behindMain: 0,
      catchUpRefused: undefined,
    };
    madeTreeOf({ log }, claimed, { ...facts, aside });
    expect(log.events).toStrictEqual([{ ...claimed, event: 'leftover-kept', detail: aside }]);
  });

  it('[MCF-07] the exit of the gate remote-moved is one failed end with no wait for a person, and another gate keeps its exits (valid)', () => {
    const text = gateExitsText('remote-moved', true);
    expect(text).toContain('end with the outcome `failed`');
    expect(text).toContain('`environment: remote-moved`');
    expect(text).not.toContain('gate not mine');
    expect(gateExitsText('main-merge', true)).toContain('gate not mine: main-merge:');
  });

  it('[MCF-10] with the merge in the same run the input says so, and it still names the cause for a merge that was not made (valid)', async () => {
    const files = memoryFolder();
    const git = fakeGit({ files: { 'origin/main:a.ts': 'text\n' } });
    const inputOf = async (mergeInRun?: boolean): Promise<string | undefined> => {
      const context = mergeInRun === undefined ? { git, files } : { git, files, mergeInRun };
      valueOf(await run(refreshMainConflicts(context, RUN_DIR, ['a.ts'])));
      return valueOf(await run(files.readText(`${RUN_DIR}/inputs/${CONFLICT_FILE}`)));
    };
    const inRun = await inputOf(true);
    expect(inRun).toContain('merges main into your worktree in this same run');
    expect(inRun).toContain('Do not end the run for the merge.');
    expect(inRun).toContain(MAIN_CLEARED_CAUSE);
    expect(inRun).toContain('take two steps');
    expect(inRun).not.toContain('end with the outcome `blocked`');
    for (const off of [await inputOf(false), await inputOf()]) {
      expect(off).toContain('The next run of this item merges main before it starts.');
      expect(off).not.toContain('in this same run');
      expect(off).toContain('end with the outcome `blocked`');
    }
  });

  it('[MCF-11] the exits of main-merge and frozen-paths offer green the dispute without a push, and no other gate or stage gets it (valid, invalid)', () => {
    for (const gate of ['main-merge', 'frozen-paths']) {
      expect(gateExitsText(gate, true, true)).toContain('without the effect `push`');
      expect(gateExitsText(gate, true)).not.toContain('green-dispute');
    }
    expect(gateExitsText('clean-room', true, true)).not.toContain('green-dispute');
  });
});
