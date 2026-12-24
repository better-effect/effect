import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import type { Answer, CheckFailed, StateError } from '@better-effect/zf-model';
import { slotsOf } from '@better-effect/zf-sessions';
import { fakeFiles, fakePrompter, sampleAnswer, SAMPLE_TIME } from '@better-effect/zf-testkit';
import { fakeHarness } from '@better-effect/zf-harness-contract/testkit';
import type { UsableHarness } from '../src/checks.ts';
import { answerProblem, REFUSED_PREFIX, readOrAsk } from '../src/choose.ts';

const CLAUDE: UsableHarness = {
  harness: fakeHarness('claude'),
  version: '2.1.352',
  offer: {
    kept: [
      { model: 'claude-sonnet-5-5', vendor: 'Anthropic' },
      { model: 'claude-opus-5-5', vendor: 'Anthropic' },
    ],
    dropped: [],
  },
};
const USABLE: readonly UsableHarness[] = [CLAUDE];
const SONNET = { harness: 'claude', model: 'claude-sonnet-5-5' } as const;

function savedWith(lines: readonly Record<string, unknown>[]): string {
  return JSON.stringify({ ...sampleAnswer({ machine: 'mbp', prefix: 'mbp' }), lines });
}

async function readWith(
  text: string | undefined,
  replies: readonly string[],
  over: { readonly setup?: boolean } = {},
): Promise<{
  readonly prompter: ReturnType<typeof fakePrompter>;
  readonly files: ReturnType<typeof fakeFiles>;
  readonly result: Result<Answer, CheckFailed | StateError>;
}> {
  const prompter = fakePrompter(replies);
  const files = fakeFiles(text === undefined ? {} : { answer: text });
  const result = await run(
    readOrAsk(
      { setup: over.setup ?? false, login: 'octo', usable: USABLE, host: 'mbp.local' },
      { prompter, answers: files.answers, now: () => SAMPLE_TIME },
    ),
  );
  return { prompter, files, result };
}

describe('saved answer refusal: unit tests generated from this BDD description: Given a saved answer that the start refuses, When the start reads it, Then the reason is said before any question, a start with no terminal ends with that reason and not with "the input ended", two lines of one harness and model are valid when their stages differ, and a good saved answer is used with no word', () => {
  it('[AD-SAR-01] a refused saved answer says why before the first question (valid)', async () => {
    const text = savedWith([
      { ...SONNET, workers: 1 },
      { ...SONNET, workers: 2 },
    ]);
    const found = await readWith(text, ['', 'mbp', '1', '1', '', 'n']);
    expect(found.result.kind).toBe('ok');
    expect(found.prompter.said[0]).toBe(
      `contribute: ${REFUSED_PREFIX}a harness and model appear twice`,
    );
    expect(found.prompter.asked.length).toBeGreaterThan(0);
  });

  it('[AD-SAR-02] with no terminal the end carries the reason and the fix, and nothing is written (exceptional)', async () => {
    const text = savedWith([
      { ...SONNET, workers: 1 },
      { ...SONNET, workers: 2 },
    ]);
    const found = await readWith(text, []);
    expect(found.result.kind).toBe('failure');
    const error = found.result.kind === 'failure' ? found.result.error : undefined;
    expect(error).toMatchObject({
      message: `${REFUSED_PREFIX}a harness and model appear twice`,
      fix: 'run pnpm contribute --setup',
    });
    expect(found.prompter.said).toHaveLength(1);
    expect(await run(found.files.answers.read())).toStrictEqual({ kind: 'ok', value: text });
  });

  it('[AD-SAR-03] a saved answer that is no JSON or breaks the schema names that reason (invalid)', async () => {
    const broken = await readWith('{not json', []);
    expect(broken.prompter.said[0]).toBe(`contribute: ${REFUSED_PREFIX}answer.json is not JSON`);
    const schema = await readWith(JSON.stringify({ version: 2 }), []);
    expect(schema.prompter.said[0]).toContain(`${REFUSED_PREFIX}answer.json is not valid:`);
    const other = await readWith(
      JSON.stringify(sampleAnswer({ login: 'someone', machine: 'mbp', prefix: 'mbp' })),
      [],
    );
    expect(other.prompter.said[0]).toContain('the saved answer is for someone, not octo');
  });

  it('[AD-SAR-04] two lines with one harness and model and different stages are valid, and the slots count on (valid)', async () => {
    const lines = [
      { ...SONNET, workers: 2, states: ['red', 'green'] },
      { ...SONNET, workers: 1, states: ['plan'] },
    ];
    const text = savedWith(lines);
    const found = await readWith(text, []);
    expect(found.result.kind).toBe('ok');
    expect(found.prompter.said).toStrictEqual([]);
    const answer = found.result.kind === 'ok' ? found.result.value : undefined;
    const plans = slotsOf(answer ?? sampleAnswer(), () => 'Anthropic');
    expect(answer?.lines).toHaveLength(2);
    expect(plans.kind === 'ok' ? plans.value.map((plan) => plan.slot) : []).toStrictEqual([
      'mbp-worker-1',
      'mbp-worker-2',
      'mbp-worker-3',
    ]);
  });

  it('[AD-SAR-05] the order of the stages does not make two lines differ, and a full list equals no list (invalid)', () => {
    const same = sampleAnswer({
      machine: 'mbp',
      prefix: 'mbp',
      lines: [
        { harness: 'claude', model: 'claude-sonnet-5-5', workers: 1, states: ['red', 'green'] },
        { harness: 'claude', model: 'claude-sonnet-5-5', workers: 1, states: ['green', 'red'] },
      ],
    });
    expect(answerProblem(same, 'octo', USABLE)).toBe('a harness and model appear twice');
    const full = sampleAnswer({
      machine: 'mbp',
      prefix: 'mbp',
      lines: [
        { harness: 'claude', model: 'claude-sonnet-5-5', workers: 1 },
        {
          harness: 'claude',
          model: 'claude-sonnet-5-5',
          workers: 1,
          states: [
            'plan',
            'plan-review',
            'red',
            'red-review',
            'green',
            'code-review',
            'merge',
            'decide',
          ],
        },
      ],
    });
    expect(answerProblem(full, 'octo', USABLE)).toBe('a harness and model appear twice');
  });

  it('[AD-SAR-06] a good saved answer is used with no word and no question, and --setup asks again with no refusal line (valid)', async () => {
    const text = savedWith([{ ...SONNET, workers: 1 }]);
    const used = await readWith(text, []);
    expect(used.prompter.said).toStrictEqual([]);
    expect(used.prompter.asked).toStrictEqual([]);
    const setup = await readWith(text, ['', 'mbp', '1', '1', '', 'n'], { setup: true });
    expect(setup.prompter.said.some((line) => line.includes(REFUSED_PREFIX))).toBe(false);
  });

  it('[AD-SAR-07] an answer that is wrong three times keeps its own error and not the refusal (exceptional)', async () => {
    const text = savedWith([
      { ...SONNET, workers: 1 },
      { ...SONNET, workers: 2 },
    ]);
    const found = await readWith(text, ['', 'BAD', 'BAD', 'BAD']);
    const error = found.result.kind === 'failure' ? found.result.error : undefined;
    expect(error).toMatchObject({ message: 'no valid answer' });
  });
});
