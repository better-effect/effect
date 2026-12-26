import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import type { ResultEffect, ResultFile } from '@better-effect/zf-model';
import { SAMPLE_RUN, sampleResult } from '@better-effect/zf-testkit';
import { blockedProblems } from '../src/result-blocked.ts';
import {
  NEVER_IDS,
  QUORUM_BODY_FILE,
  QUORUM_ISSUE_ID,
  isDecisionIssue,
  neverLineOf,
  optionIdsOf,
  optionsProblemOf,
  questionOf,
  quorumRewriteOf,
} from '../src/question-to-quorum.ts';
import type { QuorumInput } from '../src/question-to-quorum.ts';

const ISSUE = 42;
const NEVER_FILE = path.resolve(
  import.meta.dirname,
  '../../../../ai-sdlc/common-knowledge/decisions/what-models-never-decide.md',
);
const QUESTION: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'question',
  bodyFile: 'bodies/q.md',
};
const WAIT: ResultEffect = { kind: 'add-label', label: 'wait:owner' };
const NOTE: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'none',
  bodyFile: 'bodies/n.md',
};
const TEXT =
  '## Q731: Pick the cache (#42, PR, P2)\n\nIn plain words:\n- the cache is slow\n\n- `A`: a Map\n- `B`: a WeakMap\n\nAsker-vendor: claude\nQ731 A';

function resultOf(effects: readonly ResultEffect[], patch: Partial<ResultFile> = {}): ResultFile {
  return sampleResult({
    runId: SAMPLE_RUN,
    outcome: 'blocked',
    releaseReason: 'blocked',
    cause: 'waits',
    effects,
    ...patch,
  });
}

function inputOf(patch: Partial<QuorumInput> = {}): QuorumInput {
  return {
    result: resultOf([QUESTION, WAIT]),
    state: 'plan',
    issue: ISSUE,
    vendor: 'claude',
    runId: SAMPLE_RUN,
    effectsDone: 0,
    questionBody: TEXT,
    ...patch,
  };
}

function rewritten(patch: Partial<QuorumInput> = {}) {
  const found = quorumRewriteOf(inputOf(patch));
  expect(found.kind).toBe('rewrite');
  return found.kind === 'rewrite' ? found : { result: resultOf([]), body: '' };
}

function titleOf(effects: readonly ResultEffect[]): string | undefined {
  const filed = effects.find((effect) => effect.kind === 'file-issue');
  return filed?.kind === 'file-issue' ? filed.title : undefined;
}

describe('question-to-quorum: unit tests generated from this BDD description: Given a blocked result with one question comment on the run issue, When the question names no line of the never list, Then the result is rewritten into a decision issue with the label decided-by:models and a dependency, the owner wait label and the question comment are gone and each other effect keeps its order (QTQ-01 to QTQ-04, QTQ-08, QTQ-10); When the question names a line of the never list, or the run is in decide, holds a done effect or is not blocked, Then the result is kept (QTQ-05, QTQ-06); When no single question or no body is found, Then the result is kept (QTQ-07); and the ids of the never list equal the ids of the process file (QTQ-09); When the body of a decision has fewer than two option ids, Then the exact missing part is named (QTQ-20 to QTQ-22); and the class lines of the question are kept (QTQ-23)', () => {
  it('[QTQ-01] a question and wait:owner become file-issue then add-dependency, other effects stay in order (valid)', () => {
    const result = resultOf([NOTE, QUESTION, WAIT]);
    const found = rewritten({ result });
    expect(found.result.outcome).toBe('blocked');
    expect(found.result.cause).toBe('waits');
    expect(found.result.effects).toStrictEqual([
      NOTE,
      {
        kind: 'file-issue',
        id: QUORUM_ISSUE_ID,
        title: 'Decision Q731 for #42: Pick the cache',
        bodyFile: QUORUM_BODY_FILE,
        labels: ['kind:decision', 'stage:decide', 'decided-by:models'],
      },
      { kind: 'add-dependency', blocker: { fromEffect: QUORUM_ISSUE_ID } },
    ]);
  });

  it('[QTQ-02] the body names the asker once, the used-by item and an unknown class, and drops the heading and the copied asker line (valid)', () => {
    const { body } = rewritten();
    expect(body.match(/^Asker-vendor:/gmu)).toHaveLength(1);
    expect(body).toContain('Asker-vendor: claude\n');
    expect(body).toContain('Used by:\n- #42\n');
    expect(body).toContain('Reversibility: unknown');
    expect(body).toContain('## Question (was Q731)');
    expect(body).not.toContain('## Q731:');
    expect(body).toContain('- `A`: a Map');
    expect(body).not.toContain('Asker-vendor: claude\n\n');
  });

  it('[QTQ-03] the title comes from the heading line and is cut to 200 characters (valid)', () => {
    expect(titleOf(rewritten().result.effects)).toBe('Decision Q731 for #42: Pick the cache');
    const long = `## Q9: ${'x'.repeat(300)}\n- \`A\`: one`;
    const title = titleOf(rewritten({ questionBody: long }).result.effects);
    expect(title).toHaveLength(200);
    expect(title?.startsWith('Decision Q9 for #42: xxx')).toBe(true);
    const plain = titleOf(rewritten({ questionBody: 'Which one?\n- `A`: one' }).result.effects);
    expect(plain).toBe(`Decision for #42: question of run ${SAMPLE_RUN}`);
  });

  it('[QTQ-04] a hand-filed decision issue gets decided-by:models, one that has it stays (valid)', () => {
    const hand = (labels: readonly string[]): ResultEffect => ({
      kind: 'file-issue',
      id: 'f1',
      title: 'Decision',
      bodyFile: 'bodies/d.md',
      labels,
    });
    const plain = rewritten({
      result: resultOf([hand(['kind:decision', 'stage:decide']), QUESTION, WAIT]),
    });
    expect(plain.result.effects[0]).toMatchObject({
      labels: ['kind:decision', 'stage:decide', 'decided-by:models'],
    });
    const done = hand(['kind:decision', 'stage:decide', 'decided-by:models']);
    expect(rewritten({ result: resultOf([done, QUESTION]) }).result.effects[0]).toStrictEqual(done);
    const other = hand(['priority:P2']);
    expect(rewritten({ result: resultOf([other, QUESTION]) }).result.effects[0]).toStrictEqual(
      other,
    );
  });

  it('[QTQ-05] a Never line with a known id keeps the question, an unknown id does not (invalid)', () => {
    for (const line of [
      'Never: secret-or-money',
      'Never: `process-rules` ',
      'Never: person-acts',
    ]) {
      expect(quorumRewriteOf(inputOf({ questionBody: `${TEXT}\n${line}\n` }))).toStrictEqual({
        kind: 'keep',
        why: 'never',
      });
    }
    const unknown = rewritten({ questionBody: `${TEXT}\nNever: product\n` });
    expect(unknown.body).not.toContain('Never:');
    expect(neverLineOf('Never: product')).toBeUndefined();
    expect(neverLineOf('Never: `license-or-legal`\r\n')).toBe('license-or-legal');
  });

  it('[QTQ-06] decide, a done effect, a not blocked outcome and a taken id keep the result (invalid)', () => {
    const keep = (patch: Partial<QuorumInput>) => quorumRewriteOf(inputOf(patch));
    expect(keep({ state: 'decide' })).toStrictEqual({ kind: 'keep', why: 'decide-state' });
    expect(keep({ effectsDone: 1 })).toStrictEqual({ kind: 'keep', why: 'effects-done' });
    expect(
      keep({
        result: resultOf([QUESTION, WAIT], { outcome: 'handed-off', releaseReason: 'handoff' }),
      }),
    ).toStrictEqual({ kind: 'keep', why: 'not-blocked' });
    const taken: ResultEffect = {
      kind: 'file-issue',
      id: QUORUM_ISSUE_ID,
      title: 't',
      bodyFile: 'bodies/t.md',
      labels: [],
    };
    expect(keep({ result: resultOf([taken, QUESTION]) })).toStrictEqual({
      kind: 'keep',
      why: 'id-taken',
    });
  });

  it('[QTQ-07] no question, two questions, a question on the PR or another issue, and a missing body keep the result (exceptional)', () => {
    const keep = (effects: readonly ResultEffect[], patch: Partial<QuorumInput> = {}) =>
      quorumRewriteOf(inputOf({ result: resultOf(effects), ...patch }));
    const none = { kind: 'keep', why: 'no-question' };
    expect(keep([WAIT])).toStrictEqual(none);
    expect(keep([QUESTION, QUESTION])).toStrictEqual(none);
    expect(keep([{ ...QUESTION, on: 'pr' }])).toStrictEqual(none);
    expect(keep([{ ...QUESTION, issue: 99 }])).toStrictEqual(none);
    expect(keep([QUESTION], { questionBody: undefined })).toStrictEqual({
      kind: 'keep',
      why: 'no-body',
    });
    expect(keep([QUESTION], { questionBody: '  \n' })).toStrictEqual({
      kind: 'keep',
      why: 'no-body',
    });
    expect(questionOf(resultOf([NOTE, { ...QUESTION, issue: ISSUE }]), ISSUE)).toStrictEqual({
      index: 1,
      bodyFile: 'bodies/q.md',
    });
  });

  it('[QTQ-08] a wait:owner label for another issue stays untouched (exceptional)', () => {
    const other: ResultEffect = { kind: 'add-label', label: 'wait:owner', issue: 99 };
    const found = rewritten({ result: resultOf([QUESTION, other, WAIT]) });
    expect(found.result.effects).toHaveLength(3);
    expect(found.result.effects[2]).toStrictEqual(other);
  });

  it('[QTQ-09] the ids of the never list equal the ids of the process file (valid)', () => {
    const ids = readFileSync(NEVER_FILE, 'utf8')
      .split('\n')
      .flatMap((line) => /^- `([a-z-]+)`:/u.exec(line)?.slice(1) ?? []);
    expect(NEVER_IDS).toStrictEqual(ids);
  });

  it('[QTQ-10] the rewritten result still records its blocker (valid)', () => {
    const found = rewritten({ result: resultOf([QUESTION]) });
    expect(blockedProblems(found.result)).toStrictEqual([]);
    expect(found.result.effects.map((effect) => effect.kind)).toStrictEqual([
      'file-issue',
      'add-dependency',
    ]);
  });

  it('[QTQ-20] the option ids are read from each form that the tracker holds, and two ids are enough (valid)', () => {
    for (const [body, ids] of [
      ['- `keep-it`: a\n- `drop-it`: b', ['keep-it', 'drop-it']],
      ['A. one\nB. two', ['A', 'B']],
      ['1) one\n2) two', ['1', '2']],
      ['- A: one\n- B: two', ['A', 'B']],
      ['### Option A\ntext\n### Option B\ntext', ['A', 'B']],
      ['### A `take-main`: x\n### B `ask`: y', ['take-main', 'ask']],
      ['## A \u2014 one\n## B \u2014 two', ['A', 'B']],
      ['1. fact\n\n## Options\n\n- `x-y`: a\n- `z`: b', ['x-y', 'z']],
    ] as const) {
      expect(optionIdsOf(body)).toStrictEqual(ids);
      expect(optionsProblemOf(body)).toBeUndefined();
    }
  });

  it('[QTQ-21] a body with no option and a body with one option are told what is missing (invalid)', () => {
    const none = optionsProblemOf('Which one?\n- `src/a.ts`: a file\n- `a.md`: a file');
    expect(none).toContain('holds no option with an id');
    expect(none).toContain('Write 2 to 5 options');
    expect(none).toContain('Never: person-acts');
    expect(optionsProblemOf('- `a`: one\n- `a`: again')).toContain('only one option, `a`');
  });

  it('[QTQ-22] an empty body holds no option, and only an issue with both labels is a decision (exceptional)', () => {
    expect(optionIdsOf('')).toStrictEqual([]);
    const issue = { kind: 'file-issue', id: 'x', title: 't', bodyFile: 'b.md' } as const;
    expect(isDecisionIssue({ ...issue, labels: ['kind:decision', 'stage:decide'] })).toBe(true);
    expect(isDecisionIssue({ ...issue, labels: ['kind:decision'] })).toBe(false);
    expect(isDecisionIssue(QUESTION)).toBe(false);
  });

  it('[QTQ-23] the class that the question states goes into the decision once, and an id of the fallback gives a title (valid)', () => {
    const text = TEXT.replace('Q731:', 'Q#42:');
    const { body, result } = rewritten({
      questionBody: `${text}\nReversibility: easy\nRollback: revert the PR`,
    });
    expect(body.match(/^Reversibility:.*$/gmu)).toStrictEqual(['Reversibility: easy']);
    expect(body.match(/^Rollback:.*$/gmu)).toStrictEqual(['Rollback: revert the PR']);
    expect(titleOf(result.effects)).toBe('Decision Q#42 for #42: Pick the cache');
  });
});
