import { describe, expect, it } from '@rstest/core';
import { ok, run } from '@better-effect/kernel';
import type { ResultEffect } from '@better-effect/zf-model';
import { SAMPLE_ISSUE, SAMPLE_RUN_DIR } from '@better-effect/zf-testkit';
import { QUESTION_IDS_FILE } from '../src/question-number.ts';
import { finishBench, prepareFiles, runFinish } from '../src/testkit/finish-bench.ts';
import type { FinishBench } from '../src/testkit/finish-bench.ts';

const BODY = 'bodies/q.md';
const QUESTION: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'question',
  bodyFile: BODY,
};
const WAIT: ResultEffect = { kind: 'add-label', label: 'wait:owner' };
const TEXT = '## Q<n>: Pick the cache\n\n- `a`: one\n- `b`: two\n\nReply: Q<n> a\n';

interface Case {
  readonly text?: string;
  readonly given?: readonly (number | undefined)[];
  readonly files?: Readonly<Record<string, string>>;
  readonly off?: boolean;
  readonly effects?: readonly ResultEffect[];
}

async function finished(input: Case = {}): Promise<{ bench: FinishBench; takes: number }> {
  const seed = {
    state: 'plan',
    effects: input.effects ?? [QUESTION, WAIT],
    result: { outcome: 'blocked', releaseReason: 'blocked', cause: 'asks' },
  } as const;
  const bench = finishBench(seed);
  await prepareFiles(bench, seed, { [BODY]: input.text ?? TEXT, ...input.files });
  const given = [...(input.given ?? [515, 516])];
  let takes = 0;
  const take = () => async () => {
    takes += 1;
    return Promise.resolve(ok(given.shift()));
  };
  const deps = input.off === true ? bench.deps : { ...bench.deps, questionNumbers: { take } };
  await runFinish({ ...bench, deps });
  return { bench, takes };
}

async function textOf(bench: FinishBench, name: string): Promise<string | undefined> {
  const read = await run(bench.files.runs.readSafe(SAMPLE_RUN_DIR, name, 1_000_000));
  return read.kind === 'ok' && read.value.kind === 'text' ? read.value.text : undefined;
}

function posted(bench: FinishBench): string {
  return bench.tracker
    .commentsOf(SAMPLE_ISSUE)
    .map((comment) => comment.body)
    .join('\n');
}

describe('the number of a question: unit tests generated from this BDD description: Given a result with a question comment and the config key decide.numberQuestions, When the director takes the result, Then it writes one new number in the title and in the reply line and keeps it in the run folder (QNR-01), a later result of the run keeps that number (QNR-02), a number that the worker chose is replaced (QNR-03), a read that fails gives an id with the issue number (QNR-04), and with the key off or with no question nothing is read or written (QNR-05); When the kept file is broken, Then a new number is taken (QNR-06)', () => {
  it('[QNR-01] the posted question holds the number in each place, and the run folder keeps it (valid)', async () => {
    const { bench } = await finished();
    expect(posted(bench)).toContain('## Q515: Pick the cache');
    expect(posted(bench)).toContain('Reply: Q515 a');
    expect(await textOf(bench, QUESTION_IDS_FILE)).toBe('["Q515"]');
  });

  it('[QNR-02] a run that holds a number uses it again and takes no new one (valid)', async () => {
    const { bench, takes } = await finished({ files: { [QUESTION_IDS_FILE]: '["Q400"]' } });
    expect(posted(bench)).toContain('## Q400: Pick the cache');
    expect(takes).toBe(0);
  });

  it('[QNR-03] a number that the worker chose is replaced (invalid)', async () => {
    const { bench } = await finished({ text: TEXT.replaceAll('Q<n>', 'Q3') });
    expect(posted(bench)).toContain('Reply: Q515 a');
    expect(posted(bench)).not.toMatch(/\bQ3\b/u);
  });

  it('[QNR-04] with no number the id names the issue, and the question is still posted (exceptional)', async () => {
    const { bench } = await finished({ given: [undefined] });
    expect(posted(bench)).toContain(`## Q#${String(SAMPLE_ISSUE)}: Pick the cache`);
  });

  it('[QNR-05] with the key off, or with no question, nothing is taken and no file is written (valid)', async () => {
    const off = await finished({ off: true, text: TEXT.replaceAll('Q<n>', 'Q3') });
    expect(posted(off.bench)).toContain('## Q3: Pick the cache');
    const none = await finished({ effects: [WAIT] });
    for (const { bench, takes } of [off, none]) {
      expect(takes).toBe(0);
      expect(await textOf(bench, QUESTION_IDS_FILE)).toBeUndefined();
    }
  });

  it('[QNR-06] a broken file of kept numbers is not used (exceptional)', async () => {
    for (const broken of ['{', '{"a":1}', '["no id"]']) {
      const { bench } = await finished({ files: { [QUESTION_IDS_FILE]: broken } });
      expect(posted(bench)).toContain('## Q515: Pick the cache');
    }
  });
});
