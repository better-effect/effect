import { describe, expect, it } from '@rstest/core';
import { answerStatesProblem, lineKeyOf } from '../src/answer-lines.ts';
import { answerProblems, isAnswer } from '../src/state-schema.ts';
import type { Answer, AnswerLine } from '../src/model.ts';

const OPUS: AnswerLine = {
  harness: 'claude',
  model: 'opus',
  workers: 10,
  states: ['plan', 'plan-review'],
};

function answerOf(lines: readonly AnswerLine[]): Answer {
  return {
    version: 1,
    login: 'octo',
    machine: 'mbp',
    prefix: 'mbp',
    lines,
    jobs: [],
    savedAt: '2026-12-18T10:00:00Z',
  };
}

describe('answer lines with stages: unit tests generated from this BDD description: Given the lines of an answer file where a line may name a set of stages, When the file is checked by the schema and by the stage rules, Then a line with valid stages or with none passes, the key of a line ignores the order of its stages, an unknown stage, an empty list and a repeated stage are refused with the line and the stage named, and a states field that is no list of texts fails the schema (ANSL-01 to ANSL-07)', () => {
  it('[ANSL-01] a line with stages and a line with none pass the schema and the stage rules (valid)', () => {
    const answer = answerOf([{ harness: 'claude', model: 'opus', workers: 1 }, OPUS]);
    expect(answerProblems(answer)).toStrictEqual([]);
    expect(isAnswer(answer)).toBe(true);
    expect(answerStatesProblem(answer)).toBeUndefined();
  });

  it('[ANSL-02] all eight stages in any order pass (valid)', () => {
    const states = [
      'decide',
      'merge',
      'code-review',
      'green',
      'red-review',
      'red',
      'plan-review',
      'plan',
    ];
    expect(answerStatesProblem(answerOf([{ ...OPUS, states }]))).toBeUndefined();
  });

  it('[ANSL-03] the key of a line has the harness, the model and the stages in sorted order, and a line with none ends with a space (valid)', () => {
    expect(lineKeyOf({ ...OPUS, states: ['plan-review', 'plan'] })).toBe(
      'claude opus plan,plan-review',
    );
    expect(lineKeyOf({ harness: 'claude', model: 'opus', workers: 1 })).toBe('claude opus ');
    expect(lineKeyOf(OPUS)).toBe(lineKeyOf({ ...OPUS, workers: 3 }));
  });

  it('[ANSL-04] an unknown stage is refused with the line number, the harness, the model and the known stages (invalid)', () => {
    expect(answerStatesProblem(answerOf([OPUS, { ...OPUS, states: ['plan', 'coding'] }]))).toBe(
      'line 2 (claude opus): states names coding, which is not a stage; use plan, plan-review, red, red-review, green, code-review, merge, decide',
    );
    expect(answerStatesProblem(answerOf([{ ...OPUS, states: ['Plan'] }]))).toContain(
      'states names Plan',
    );
  });

  it('[ANSL-05] an empty list is refused (invalid)', () => {
    expect(answerStatesProblem(answerOf([{ ...OPUS, states: [] }]))).toBe(
      'line 1 (claude opus): states is empty; name at least one stage or drop it',
    );
  });

  it('[ANSL-06] a repeated stage is refused and the first bad line is the one that is named (invalid)', () => {
    expect(
      answerStatesProblem(
        answerOf([
          { ...OPUS, states: ['plan', 'merge', 'plan'] },
          { ...OPUS, states: [] },
        ]),
      ),
    ).toBe('line 1 (claude opus): states names plan twice');
  });

  it('[ANSL-07] a states field that is a text, a list of numbers or null fails the schema (exceptional)', () => {
    for (const states of ['plan', [1], null]) {
      const bad = { ...answerOf([OPUS]), lines: [{ ...OPUS, states }] };
      expect(isAnswer(bad)).toBe(false);
      expect(answerProblems(bad).length).toBeGreaterThan(0);
    }
  });
});
