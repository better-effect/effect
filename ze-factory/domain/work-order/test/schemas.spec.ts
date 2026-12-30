import { describe, expect, it } from '@rstest/core';
import type { EffectKind, ResultEffect, ResultRequest } from '@better-effect/zf-model';
import {
  checkSchema,
  answerProblems,
  isAnswer,
  isDirectorState,
  stateProblems,
} from '@better-effect/zf-model';
import {
  isJobResult,
  isWorkOrder,
  jobResultProblems,
  workOrderProblems,
} from '../src/order-schema.ts';
import { isResultFile, resultProblems } from '../src/result-schema.ts';
import {
  sampleAnswer,
  sampleOrder,
  sampleResult,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';

const EFFECTS: Readonly<Record<EffectKind, ResultEffect>> = Object.freeze({
  push: { kind: 'push' },
  comment: { kind: 'comment', on: 'issue', marker: 'plan-ready', bodyFile: 'bodies/a.md' },
  'swap-state-label': { kind: 'swap-state-label', from: 'a', to: 'b', row: 'plan-to-review' },
  'add-label': { kind: 'add-label', label: 'picked-by:claude', issue: 7 },
  'remove-label': { kind: 'remove-label', label: 'x', issue: { fromEffect: 'new-issue' } },
  'edit-issue-body': { kind: 'edit-issue-body', bodyFile: 'bodies/b.md' },
  'edit-pr-body': { kind: 'edit-pr-body', bodyFile: 'bodies/c.md' },
  'open-pr': { kind: 'open-pr', draft: true, bodyFile: 'bodies/d.md' },
  'mark-pr-ready': { kind: 'mark-pr-ready' },
  'queue-pr': { kind: 'queue-pr' },
  'enqueue-pr': { kind: 'enqueue-pr' },
  'update-branch': { kind: 'update-branch' },
  'rerun-verdict': { kind: 'rerun-verdict' },
  review: { kind: 'review', file: 'bodies/review.json' },
  'verdict-status': { kind: 'verdict-status', state: 'success', description: 'ok' },
  'file-issue': {
    kind: 'file-issue',
    id: 'child',
    title: 'A child',
    bodyFile: 'bodies/e.md',
    labels: ['kind:task'],
    parent: 3562,
  },
  'add-dependency': { kind: 'add-dependency', blocker: 12 },
  'remove-dependency': { kind: 'remove-dependency', blocker: { fromEffect: 'child' } },
  'close-issue': { kind: 'close-issue', reason: 'not planned', comment: 'no' },
  'rerun-failed-jobs': { kind: 'rerun-failed-jobs', run: 99 },
  'dismiss-review': { kind: 'dismiss-review', review: 5, message: 'stale' },
  'convert-pr-to-draft': { kind: 'convert-pr-to-draft' },
  'reply-thread': {
    kind: 'reply-thread',
    pr: 12,
    thread: 'PRRT_kwDOabc',
    bodyFile: 'bodies/reply-1.md',
  },
  'resolve-thread': { kind: 'resolve-thread', pr: 12, thread: 'PRRT_kwDOabc' },
  'reopen-thread': { kind: 'reopen-thread', pr: 12, thread: 'PRRT_kwDOabc' },
});

const REQUESTS: Readonly<Record<ResultRequest['kind'], ResultRequest>> = Object.freeze({
  issue: { kind: 'issue', number: 1 },
  pr: { kind: 'pr', number: 2 },
  search: { kind: 'search', query: 'label:x' },
  'failed-log': { kind: 'failed-log', run: 3 },
  'scratch-worktree': { kind: 'scratch-worktree', base: 'issue-branch' },
  'run-tests': { kind: 'run-tests', specs: ['packages/kernel/test/a.spec.ts'], at: 'abcdef1' },
  'run-target': { kind: 'run-target', target: 'lint', project: 'kernel' },
});

const TWO_MATCHES = Object.freeze({
  oneOf: [{ type: 'integer' }, { type: 'number' }],
});

describe('schemas: unit tests generated from this BDD description: Given a state, answer, work order or result document, When it is checked, Then a valid one passes and each wrong field is named by its pointer', () => {
  it('[ADS-01] the sample state passes, with a free slot and with a slot that holds a run', () => {
    expect(stateProblems(sampleState())).toStrictEqual([]);
    const busy = sampleState({ slots: [sampleSlot({ phase: 'running', run: sampleRun() })] });
    expect(stateProblems(busy)).toStrictEqual([]);
    expect(isDirectorState(busy)).toBe(true);
  });

  it('[ADS-02] a slot named Bad is refused and the problem names the slot field', () => {
    const problems = stateProblems(sampleState({ slots: [sampleSlot({ slot: 'Bad' })] }));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('#/slots/0/slot');
  });

  it('[ADS-03] an extra field is refused and named by its pointer', () => {
    const problems = stateProblems({ ...sampleState(), extra: 1 });
    expect(problems).toStrictEqual(['#/extra: unknown property']);
    expect(isDirectorState({ ...sampleState(), extra: 1 })).toBe(false);
  });

  it('[ADS-04] the sample answer passes', () => {
    expect(answerProblems(sampleAnswer())).toStrictEqual([]);
    expect(isAnswer(sampleAnswer())).toBe(true);
  });

  it('[ADS-05] an answer of version 2 is refused at its version', () => {
    const problems = answerProblems({ ...sampleAnswer(), version: 2 });
    expect(problems).toStrictEqual(['#/version: expected 1']);
  });

  it('[ADS-06] the sample work order passes, and a limit of another count passes, a wrong limit type or a missing field is named', () => {
    expect(workOrderProblems(sampleOrder())).toStrictEqual([]);
    expect(isWorkOrder(sampleOrder())).toBe(true);
    const otherLimit = { ...sampleOrder(), limits: { inputRounds: 7, gateRounds: 4 } };
    expect(workOrderProblems(otherLimit)).toStrictEqual([]);
    const wrongLimit = { ...sampleOrder(), limits: { inputRounds: 'x', gateRounds: 3 } };
    expect(workOrderProblems(wrongLimit)).toStrictEqual([
      '#/limits/inputRounds: expected type integer',
    ]);
    const missing = Object.fromEntries(
      Object.entries(sampleOrder()).filter(([name]) => name !== 'rules'),
    );
    expect(workOrderProblems(missing)).toStrictEqual(['#: missing required property rules']);
  });

  it('[ADS-07] a result passes with each effect kind, each request kind and a job result', () => {
    for (const effect of Object.values(EFFECTS)) {
      const result = sampleResult({ effects: [effect] });
      expect(resultProblems(result)).toStrictEqual([]);
    }
    for (const request of Object.values(REQUESTS)) {
      const result = sampleResult({ outcome: 'needs-input', requests: [request] });
      expect(resultProblems(result)).toStrictEqual([]);
    }
    expect(isResultFile(sampleResult({ effects: Object.values(EFFECTS) }))).toBe(true);
    const job = { version: 1, runId: 'r', outcome: 'failed', summary: 's', note: 'n' };
    expect(jobResultProblems(job)).toStrictEqual([]);
    expect(isJobResult(job)).toBe(true);
  });

  it('[ADS-08] an effect of the kind claim is refused', () => {
    const problems = resultProblems({ ...sampleResult(), effects: [{ kind: 'claim' }] });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('#/effects/0: matches 0 of');
  });

  it('[ADS-09] a summary of 501 characters is refused and 500 passes', () => {
    const long = resultProblems(sampleResult({ summary: 'x'.repeat(501) }));
    expect(long).toStrictEqual(['#/summary: longer than 500 characters']);
    expect(resultProblems(sampleResult({ summary: 'x'.repeat(500) }))).toStrictEqual([]);
  });

  it('[ADS-10] a oneOf with two matches is a problem', () => {
    const problems = checkSchema(TWO_MATCHES, 4);
    expect(problems).toStrictEqual(['#: matches 2 of 2 alternatives of oneOf, expected exactly 1']);
    expect(checkSchema(TWO_MATCHES, 1.5)).toStrictEqual([]);
  });

  it('[ADS-11] an unknown keyword is a problem', () => {
    expect(checkSchema({ type: 'string', frobnicate: 1 }, 'a')).toStrictEqual([
      '#: unknown keyword frobnicate',
    ]);
  });

  it('[ADS-12] a result with a wrong outcome, a wrong step and a missing trace names each field', () => {
    const rest = Object.fromEntries(
      Object.entries(sampleResult()).filter(([name]) => name !== 'trace'),
    );
    const problems = resultProblems({ ...rest, outcome: 'won', step: 'Bad Step' });
    expect(problems).toHaveLength(3);
    expect(problems.join('\n')).toContain('#/outcome');
    expect(problems.join('\n')).toContain('#/step');
    expect(problems.join('\n')).toContain('#: missing required property trace');
  });

  it('[ADS-13] a type mismatch, an unresolvable reference and a non-object schema are named', () => {
    expect(checkSchema({ type: ['string', 'null'] }, 3)).toStrictEqual([
      '#: expected type string or null',
    ]);
    expect(checkSchema({ $ref: '#/$defs/none' }, 1)).toStrictEqual([
      '#: cannot resolve $ref #/$defs/none',
    ]);
    expect(checkSchema({ items: 5 }, [1])).toStrictEqual(['#/0: the schema is not an object']);
    expect(checkSchema({ type: 'array', maxItems: 1 }, [1, 2])).toStrictEqual([
      '#: more than 1 items',
    ]);
  });

  it('[ADS-14] a pattern, an enum and a nested null are checked, and a non-record value is no state', () => {
    expect(checkSchema({ pattern: '^a+$' }, 'b')).toStrictEqual([
      '#: does not match the pattern ^a+$',
    ]);
    expect(checkSchema({ enum: ['a', null] }, null)).toStrictEqual([]);
    expect(checkSchema({ enum: ['a'] }, 'b')).toHaveLength(1);
    expect(stateProblems(null)).toStrictEqual(['#: expected type object']);
    expect(isDirectorState('text')).toBe(false);
  });

  it('[ADS-15] a state slot with an open harness id passes, and an id that is not a slug fails with the pointer of the field (valid, invalid)', () => {
    const withHarness = (harness: string): ReturnType<typeof stateProblems> =>
      stateProblems(sampleState({ slots: [sampleSlot({ harness })] }));
    expect(withHarness('pi')).toStrictEqual([]);
    expect(withHarness('claude')).toStrictEqual([]);
    expect(withHarness('a'.repeat(32))).toStrictEqual([]);
    for (const bad of ['Pi', '1x', '', 'a'.repeat(33), 'pi_x', 'pi x']) {
      const problems = withHarness(bad);
      expect(problems).toHaveLength(1);
      expect(problems[0]).toContain('#/slots/0/harness');
    }
  });

  it('[ADS-16] a run that holds timing passes the state check (valid)', () => {
    const timed = sampleRun({
      timing: {
        stageSince: '2026-12-21T17:58:40Z',
        round: 2,
        roundSentAt: null,
        agentMs: 1_210_000,
        gatesMs: 244_000,
        heavyWaitMs: 95_000,
        waits: [{ from: 1_797_588_000_000, to: 1_797_588_095_000 }],
        refusedGate: 'clean-room',
        steps: [
          { step: 'claim-an-item', at: '2026-12-21T18:15:02.000Z' },
          { step: 'write-the-code', at: '2026-12-21T18:15:11.000Z' },
        ],
      },
    });
    expect(
      stateProblems(sampleState({ slots: [sampleSlot({ phase: 'running', run: timed })] })),
    ).toStrictEqual([]);
  });

  it('[ADS-17] a run with no timing passes, and a sum that is no whole number or a key that the timing does not know fails (invalid)', () => {
    expect(
      stateProblems(sampleState({ slots: [sampleSlot({ phase: 'running', run: sampleRun() })] })),
    ).toStrictEqual([]);
    const timing = {
      stageSince: null,
      round: null,
      roundSentAt: null,
      agentMs: 0,
      gatesMs: 0,
      heavyWaitMs: 0,
      refusedGate: null,
      steps: [],
    };
    const wrong = { ...timing, agentMs: 1.5 };
    const negative = sampleRun({ timing: wrong });
    expect(
      stateProblems(sampleState({ slots: [sampleSlot({ phase: 'running', run: negative })] })),
    ).not.toStrictEqual([]);
    const unknown = { ...timing, extra: 1 };
    const extra = sampleRun({ timing: unknown });
    expect(
      stateProblems(sampleState({ slots: [sampleSlot({ phase: 'running', run: extra })] })),
    ).not.toStrictEqual([]);
  });
});
