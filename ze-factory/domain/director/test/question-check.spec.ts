import { describe, expect, it } from '@rstest/core';
import { ok, run } from '@better-effect/kernel';
import type { ResultEffect } from '@better-effect/zf-model';
import { heldOf } from '../src/finish-common.ts';
import { SAMPLE_ISSUE, SAMPLE_RUN_DIR, SAMPLE_SLOT } from '@better-effect/zf-testkit';
import { finishBench, prepareFiles, runFinish } from '../src/testkit/finish-bench.ts';
import type { FinishBench } from '../src/testkit/finish-bench.ts';
import type { FinishResult } from '../src/finish-types.ts';

const MERGED = 'd'.repeat(40);
const FAULTS = { retryWaitsSeconds: [], requeues: 0, requeueSeconds: 60, mergeMainInRun: true };
const EFFECTS: readonly ResultEffect[] = [
  { kind: 'comment', on: 'issue', marker: 'question', bodyFile: 'bodies/q.md' },
  { kind: 'add-label', label: 'wait:owner' },
];
const OPTIONS = '## Q731: Pick the cache\n\n- `map`: a Map\n- `weak-map`: a WeakMap\n';
const NO_OPTIONS = 'QUESTION\n\nCan the director merge main?\n';
const ABOUT_MAIN = 'gate not mine: main-merge: the conflict is on line 3';

interface Case {
  readonly cause?: string;
  readonly text?: string;
  readonly state?: 'plan' | 'red' | 'green';
  readonly on?: boolean;
  readonly behind?: number;
  readonly conflicts?: readonly string[];
  readonly stuck?: boolean;
  readonly merged?: boolean;
}
interface Made {
  readonly bench: FinishBench;
  readonly ended: FinishResult;
  readonly told: string;
}

async function finished(input: Case = {}): Promise<Made> {
  const { cause = 'waits for a choice', text = OPTIONS, state = 'plan', on = true } = input;
  const { behind = 0, conflicts = [], stuck = false } = input;
  const seed = {
    state,
    effects: EFFECTS,
    result: { outcome: 'blocked', releaseReason: 'blocked', cause },
    questionsToQuorum: true,
    ...(input.merged === true ? { run: { mainMerge: MERGED } } : {}),
  } as const;
  const bench = finishBench(seed);
  await prepareFiles(bench, seed, { 'bodies/q.md': text });
  const ended = await runFinish({
    ...bench,
    deps: {
      ...bench.deps,
      checkQuestions: on,
      faults: FAULTS,
      git: {
        ...bench.deps.git,
        countCommits: () => async () => Promise.resolve(ok(behind)),
        operationIn: () => async () => Promise.resolve(ok(stuck ? 'merge' : undefined)),
        mergedCommit: () => async () => Promise.resolve(ok({ sha: MERGED, conflicts })),
        merge: () => async () => Promise.resolve(ok('merged' as const)),
      },
    },
  });
  return { bench, ended, told: bench.followUps.flatMap((each) => each.lines).join('\n') };
}

function written(bench: FinishBench): readonly string[] {
  return bench.tracker.calls
    .map((call) => call.method)
    .filter((name) => ['fileIssue', 'postComment', 'addDependency', 'addLabel'].includes(name));
}

describe('the check of a question before it is posted: unit tests generated from this BDD description: Given a blocked result with a question and the config key decide.checkQuestions, When the question is a real choice with options, Then it is filed as before (QCK-01); When the decision has no options, Then nothing is posted and the follow-up names the missing part (QCK-02); When the cause is a fault of the machine, Then the follow-up asks for the environment end (QCK-03), but a named act of a person goes on (QCK-04); When the cause is main, Then the director merges main in the run (QCK-05), a conflict in a frozen file at green is a dispute (QCK-06), another conflict is cleared in two steps (QCK-07), a merge that cannot be made names the way (QCK-08), and a branch that holds main keeps its question (QCK-09); When the key is off, Then nothing is checked (QCK-10)', () => {
  it('[QCK-01] a choice with two options is filed and nothing is refused (valid)', async () => {
    const { bench, ended } = await finished();
    expect(ended.kind).toBe('finished');
    expect(written(bench)).toContain('fileIssue');
    expect(bench.followUps).toStrictEqual([]);
  });

  it('[QCK-02] a decision with no option is refused before the first write, with the missing part (invalid)', async () => {
    const { bench, ended, told } = await finished({ text: NO_OPTIONS });
    expect(ended.kind).toBe('follow-up');
    expect(written(bench)).toStrictEqual([]);
    expect(told).toContain('holds no option with an id');
    expect(bench.log.events.map((each) => each.event)).toContain('question-refused');
  });

  it('[QCK-03] a fault of the machine is no question, for each form of the cause (invalid)', async () => {
    for (const cause of [
      'environment: the network is down',
      'gate not mine: preflight: a.spec.ts timed out after 60019 ms',
      'gate not mine: remote-moved: ORIG_HEAD.lock (Operation not permitted)',
      'gate not mine: api-report: HTTP 403 rate limit',
    ]) {
      const { bench, ended, told } = await finished({ cause });
      expect(ended.kind).toBe('follow-up');
      expect(written(bench)).toStrictEqual([]);
      expect(told).toContain('a cause that starts with `environment:`');
    }
  });

  it('[QCK-04] a question that names an act of a person goes to that person, also after a refused permission (exceptional)', async () => {
    const { bench, ended } = await finished({
      cause: 'gate not mine: red-scope: HTTP 403',
      text: `${NO_OPTIONS}Never: person-acts\n`,
    });
    expect(ended.kind).toBe('finished');
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toContain('wait:owner');
  });

  it('[QCK-05] a question for a merge of main gets the merge in the same run and is not posted (valid)', async () => {
    const { bench, ended, told } = await finished({
      state: 'red',
      cause: 'The plan needs a merge of origin/main in RED',
      behind: 3,
    });
    expect(ended.kind).toBe('follow-up');
    expect(written(bench)).toStrictEqual([]);
    expect(told).toContain(`The head is now ${MERGED}`);
    expect(bench.log.events.map((each) => each.event)).toContain('main-merged');
  });

  it('[QCK-06] at green a conflict in a frozen file is sent to the dispute, not to a person (invalid)', async () => {
    const { bench, told } = await finished({
      state: 'green',
      cause: ABOUT_MAIN,
      behind: 3,
      conflicts: ['src/a.ts', 'test/a.spec.ts'],
    });
    expect(written(bench)).toStrictEqual([]);
    expect(told).toContain('These files are frozen: test/a.spec.ts.');
    expect(told).toContain('without the effect `push`');
  });

  it('[QCK-07] a conflict in a file that the stage may edit names the two steps, gets the new text of main and may be merged again (invalid)', async () => {
    for (const [state, file] of [
      ['green', 'src/a.ts'],
      ['red', 'test/a.spec.ts'],
    ] as const) {
      const { bench, told } = await finished({
        state,
        cause: ABOUT_MAIN,
        behind: 3,
        conflicts: [file],
        merged: true,
      });
      expect(told).toContain('Clear the conflict in two steps');
      expect(told).not.toContain('frozen');
      expect(heldOf(bench.deps, SAMPLE_SLOT)?.run.mainMerge).toBeUndefined();
      const name = 'inputs/main-conflicts.md';
      const read = await run(bench.files.runs.readSafe(SAMPLE_RUN_DIR, name, 1_000_000));
      expect(read.kind === 'ok' && read.value.kind === 'text' ? read.value.text : '').toContain(
        file,
      );
    }
  });

  it('[QCK-08] a merge that git cannot make now names the cause that starts it later (exceptional)', async () => {
    const { bench, told } = await finished({
      state: 'red',
      cause: ABOUT_MAIN,
      behind: 3,
      stuck: true,
    });
    expect(written(bench)).toStrictEqual([]);
    expect(told).toContain('environment: the conflict with main is cleared');
  });

  it('[QCK-09] when the branch holds main already, or the stage has no branch of code, the question goes on (valid)', async () => {
    for (const input of [{ state: 'red' }, { state: 'plan', behind: 3 }] as const) {
      const { bench } = await finished({ ...input, cause: ABOUT_MAIN });
      expect(written(bench)).toContain('fileIssue');
    }
  });

  it('[QCK-10] with the key off a question with no option is filed as before (valid)', async () => {
    const { bench } = await finished({ on: false, text: NO_OPTIONS });
    expect(written(bench)).toContain('fileIssue');
    const read = await run(bench.files.runs.readSafe(SAMPLE_RUN_DIR, 'result.json', 1_000_000));
    expect(read.kind).toBe('ok');
  });
});
