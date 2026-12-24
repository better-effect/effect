import { describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import type { Answer, CheckFailed, StateError } from '@better-effect/zf-model';
import { fakeFiles, fakePrompter, sampleAnswer, SAMPLE_TIME } from '@better-effect/zf-testkit';
import { fakeHarness } from '@better-effect/zf-harness-contract/testkit';
import type { UsableHarness } from '../src/checks.ts';
import { familyOf, replacementFor, versionOf } from '../src/model-family.ts';
import { readForRestart } from '../src/restart-answer.ts';

function claudeOffering(models: readonly string[]): UsableHarness {
  return {
    harness: fakeHarness('claude'),
    version: '2.1.352',
    offer: { kept: models.map((model) => ({ model, vendor: 'Anthropic' })), dropped: [] },
  };
}

interface Restarted {
  readonly result: Result<Answer, CheckFailed | StateError>;
  readonly said: readonly string[];
  readonly events: string[];
  readonly files: ReturnType<typeof fakeFiles>;
}

async function restarted(
  lines: readonly { harness: 'claude' | 'codex'; model: string; workers: number }[],
  usable: readonly UsableHarness[],
): Promise<Restarted> {
  const prompter = fakePrompter([]);
  const files = fakeFiles({
    answer: JSON.stringify(sampleAnswer({ machine: 'mbp', prefix: 'mbp', lines })),
  });
  const events: string[] = [];
  const result = await run(
    readForRestart(
      { login: 'octo', usable },
      {
        answers: files.answers,
        prompter,
        now: () => SAMPLE_TIME,
        event: (line) =>
          op('fake-event')(async () => {
            events.push(line);
            return Promise.resolve();
          }),
      },
    ),
  );
  return { result, said: prompter.said, events, files };
}

describe('restart model replace: unit tests generated from this BDD description: Given a saved answer whose model is renamed or replaced by a newer version in the offer, When the runner restarts, Then each line moves to the newest offered model of the same harness and family with the same workers, a model-replaced event is written and the answer file is saved again, a line with no such model is dropped as before, and a restart fails only when no line can run', () => {
  it('[AD-RMR-01] a model replaced by a newer version keeps its workers, writes an event and saves the answer (valid)', async () => {
    const found = await restarted(
      [
        { harness: 'claude', model: 'claude-opus-5-5', workers: 10 },
        { harness: 'claude', model: 'claude-sonnet-5-5', workers: 2 },
      ],
      [claudeOffering(['claude-opus-5-6', 'claude-sonnet-5-5', 'claude-opus-5-7'])],
    );
    const answer = found.result.kind === 'ok' ? found.result.value : undefined;
    expect(answer?.lines).toStrictEqual([
      { harness: 'claude', model: 'claude-opus-5-7', workers: 10 },
      { harness: 'claude', model: 'claude-sonnet-5-5', workers: 2 },
    ]);
    expect(found.events.map((line): unknown => JSON.parse(line))).toMatchObject([
      {
        event: 'model-replaced',
        detail: { harness: 'claude', from: 'claude-opus-5-5', to: 'claude-opus-5-7', workers: 10 },
      },
    ]);
    expect(found.said.some((line) => line.includes('moves to claude-opus-5-7'))).toBe(true);
    const saved = await run(found.files.answers.read());
    expect(saved.kind === 'ok' ? saved.value : '').toContain('claude-opus-5-7');
  });

  it('[AD-RMR-02] a line with no model of its family is dropped with model-gone, and the file is not saved (invalid)', async () => {
    const found = await restarted(
      [
        { harness: 'claude', model: 'claude-haiku-5-5', workers: 1 },
        { harness: 'claude', model: 'claude-sonnet-5-5', workers: 2 },
      ],
      [claudeOffering(['claude-sonnet-5-5'])],
    );
    expect(found.result.kind).toBe('ok');
    expect(found.events.map((line): unknown => JSON.parse(line))).toMatchObject([
      { event: 'model-gone', detail: { model: 'claude-haiku-5-5' } },
    ]);
    const saved = await run(found.files.answers.read());
    expect(saved.kind === 'ok' ? saved.value : '').toContain('claude-haiku-5-5');
  });

  it('[AD-RMR-03] when every model is renamed to the next version the restart runs instead of failing (exceptional)', async () => {
    const found = await restarted(
      [{ harness: 'claude', model: 'claude-opus-5-5', workers: 3 }],
      [claudeOffering(['claude-opus-6-0'])],
    );
    expect(found.result.kind).toBe('ok');
  });

  it('[AD-RMR-04] a restart fails when no line can run and the family has no replacement (exceptional)', async () => {
    const found = await restarted(
      [{ harness: 'claude', model: 'claude-opus-5-5', workers: 3 }],
      [claudeOffering(['claude-sonnet-5-5'])],
    );
    expect(found.result.kind).toBe('failure');
  });

  it('[AD-RMR-05] a replacement never takes a model that another line of the harness already uses (invalid)', async () => {
    const found = await restarted(
      [
        { harness: 'claude', model: 'claude-opus-5-5', workers: 3 },
        { harness: 'claude', model: 'claude-opus-5-7', workers: 1 },
      ],
      [claudeOffering(['claude-opus-5-7'])],
    );
    expect(found.events.map((line): unknown => JSON.parse(line))).toMatchObject([
      { event: 'model-gone', detail: { model: 'claude-opus-5-5' } },
    ]);
  });

  it('[AD-RMR-06] the family drops the numbers, the version compares part by part, and gpt variants do not mix (valid, invalid)', () => {
    expect(familyOf('claude-opus-5-5')).toBe('claude-opus');
    expect(familyOf('gpt-6-luna')).toBe('gpt-luna');
    expect(familyOf('5-5')).toBe('');
    expect(versionOf('claude-opus-5-10')).toStrictEqual([5, 10]);
    const offer = [
      { model: 'gpt-6-sol', vendor: 'OpenAI' },
      { model: 'gpt-6-luna', vendor: 'OpenAI' },
      { model: 'gpt-7-luna', vendor: 'OpenAI' },
      { model: 'claude-opus-5-9', vendor: 'Anthropic' },
      { model: 'claude-opus-5-10', vendor: 'Anthropic' },
    ];
    const line = { harness: 'codex', model: 'gpt-5-luna', workers: 1 } as const;
    expect(replacementFor(line, offer, [])?.model).toBe('gpt-7-luna');
    expect(replacementFor(line, offer, ['gpt-7-luna'])?.model).toBe('gpt-6-luna');
    expect(replacementFor({ ...line, model: 'gpt-5-gone' }, offer, [])).toBeUndefined();
    expect(replacementFor({ ...line, model: 'claude-opus-4-0' }, offer, [])?.model).toBe(
      'claude-opus-5-10',
    );
    expect(replacementFor({ ...line, model: '7' }, offer, [])).toBeUndefined();
  });
});
