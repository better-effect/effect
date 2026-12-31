import { describe, expect, it } from '@rstest/core';
import type { Answer, AnswerLine } from '@better-effect/zf-model';
import { sampleAnswer, sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { ensureSlots } from '../src/sessions.ts';
import { teamChangeOf } from '../src/team-change.ts';
import { drive, SERVER, valueOf } from '../src/testkit/session-kit.ts';
import { dialogRig } from './support/dialog-rig.ts';

const SONNET = 'claude-sonnet-5-5';
const OPUS = 'claude-opus-5-5';
const LINE: AnswerLine = { harness: 'claude', model: SONNET, workers: 1 };
const BUSY = sampleSlot({ slot: 'mbp-worker-1', model: SONNET, run: sampleRun() });
const FREE = sampleSlot({ slot: 'mbp-worker-2', model: SONNET });

function answerOf(lines: readonly AnswerLine[]): Answer {
  return { ...sampleAnswer({ machine: 'mbp', prefix: 'mbp' }), lines };
}

function changeOf(lines: readonly AnswerLine[], known = true) {
  const change = teamChangeOf(
    { answer: answerOf(lines), vendorOf: () => (known ? 'Anthropic' : undefined) },
    [BUSY, FREE],
  );
  return change.kind === 'ok' ? change.value : change.error.message;
}

describe('change of a team: unit tests generated from this BDD description: Given a busy slot, a free slot and a new answer, When the change is computed, Then a new slot and a changed free slot change now, a changed busy slot changes later, a removed busy slot retires, an equal answer changes nothing and a model with no vendor is refused; When the slots are ensured for a set of names, Then no other slot is touched', () => {
  it('[ADTC-01] a new slot changes now and the slots of an equal line do not (valid)', () => {
    expect(changeOf([{ ...LINE, workers: 2 }])).toMatchObject({ now: [], retiring: [] });
    expect(changeOf([{ ...LINE, workers: 3 }])).toMatchObject({ now: ['mbp-worker-3'] });
  });

  it('[ADTC-02] another model changes the free slot now and the busy slot later (valid)', () => {
    expect(changeOf([{ ...LINE, model: OPUS, workers: 2 }])).toStrictEqual({
      now: ['mbp-worker-2'],
      pending: new Map([['mbp-worker-1', { harness: 'claude', model: OPUS, vendor: 'Anthropic' }]]),
      retiring: [],
    });
  });

  it('[ADTC-03] with no line left the free slot goes now and the busy slot retires (exceptional)', () => {
    expect(changeOf([])).toMatchObject({ now: ['mbp-worker-2'], retiring: ['mbp-worker-1'] });
  });

  it('[ADTC-04] a model with no vendor is refused (invalid)', () => {
    expect(changeOf([LINE], false)).toBe(`${SONNET} has no vendor: mbp-worker-1 cannot start`);
  });

  it('[ADTC-05] ensure for one name opens that slot and leaves a slot that is gone from the answer and a free slot alone (valid)', async () => {
    const rig = dialogRig({ state: sampleState({ slots: [BUSY, FREE] }) });
    const input = {
      answer: answerOf([{ ...LINE, workers: 3 }]),
      coreId: SERVER,
      only: new Set(['mbp-worker-3']),
    };
    const report = valueOf(await drive(ensureSlots(rig.deps, input)({}), rig.clock));
    expect(report?.reports.map((each) => each.slot)).toStrictEqual(['mbp-worker-3']);
    expect(rig.deps.book.get().slots.slice(0, 2)).toStrictEqual([BUSY, FREE]);
  });
});
