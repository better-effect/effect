import { describe, expect, it } from '@rstest/core';
import type { ResultEffect, WorkState } from '@better-effect/zf-model';
import { NO_EVIDENCE } from '@better-effect/zf-process-rules';
import type { EvidenceFacts, MarkerKey, RowRule, Stage } from '@better-effect/zf-process-rules';
import { checkClose, checkSwap, eventMarkersOf, rowRules, tableOf } from '../src/transitions.ts';
import type { RowCheck, SwapFacts } from '../src/transitions.ts';

const TABLE = tableOf();
const HEAD = 'a'.repeat(40);
const STATES: readonly WorkState[] = [
  'plan',
  'plan-review',
  'red',
  'red-review',
  'green',
  'code-review',
  'merge',
  'decide',
];
const STAGE_TARGETS: readonly string[] = [...STATES, 'approval'];

function workState(stage: Stage): WorkState {
  return STATES.find((name) => name === stage) ?? 'plan';
}

function markersOf(row: RowRule): readonly MarkerKey[] {
  if (row.events.kind === 'none') return [];
  return row.events.kind === 'one-of' ? row.events.markers.slice(0, 1) : row.events.markers;
}

function newestOf(row: RowRule): EvidenceFacts['newest'] {
  if (row.evidence?.includes('verdict-approved') === true) {
    const stage = row.key === 'approval-swap-repair' ? 'code-review' : 'plan-review';
    return { key: 'verdict-approved', stage, sha: HEAD, reviewer: 'other' };
  }
  if (row.evidence?.includes('verdict-changes-requested') === true) {
    const key = 'verdict-changes-requested';
    return { key, stage: 'code-review', sha: HEAD, reviewer: 'other' };
  }
  return row.evidence?.includes('implementation-ready') === true
    ? { key: 'implementation-ready', stage: undefined, sha: HEAD, reviewer: undefined }
    : undefined;
}

function evidenceOf(row: RowRule): EvidenceFacts {
  return {
    ...NO_EVIDENCE,
    agentId: 'me',
    prHead: HEAD,
    planNoRedFiles: true,
    greenAfterRed: true,
    redApprovedOnReady: true,
    codeApprovedOnHead: true,
    newest: newestOf(row),
  };
}

function factsOf(row: RowRule, label: Stage): SwapFacts {
  return {
    label,
    newestStageMarker: row.evidence?.[0],
    claimStageBeforeFrozenLine: 'green',
    postedMarkers: markersOf(row),
    evidence: evidenceOf(row),
  };
}

function targetOf(row: RowRule, from: Stage): string {
  const target = row.to.find((item) => STAGE_TARGETS.includes(item));
  if (target !== undefined) return target;
  if (row.to.includes('before-frozen-line')) return 'green';
  return from === 'red-review' ? 'plan-review' : 'code-review';
}

function swapOf(row: RowRule, from: Stage): ResultEffect {
  return { kind: 'swap-state-label', from, to: targetOf(row, from), row: row.key };
}

function checkOf(row: RowRule): RowCheck {
  const from = row.from[0] ?? 'plan';
  const state = workState(from);
  const facts = factsOf(row, from);
  if (row.to.includes('closed-completed') || row.to.includes('closed-not-planned')) {
    const reason = row.to.includes('closed-completed') ? 'completed' : 'not planned';
    return checkClose({ kind: 'close-issue', reason, comment: 'bodies/0.md' }, state, TABLE, facts);
  }
  const effect = swapOf(row, from);
  return effect.kind === 'swap-state-label'
    ? checkSwap(effect, state, TABLE, facts)
    : { kind: 'refused', why: 'no swap', invalidTransition: false };
}

const ROWS = rowRules();
const STAYING = ROWS.filter((row) => row.to.every((target) => target === 'same'));
const MOVING = ROWS.filter((row) => !STAYING.includes(row));

describe('transition rows: unit tests generated from this BDD description: Given each worker row of the transition table, When its events are posted, its evidence is the newest stage marker and the label is its from stage, Then the swap or the close of the row is accepted (ROW-01 and the next numbers, one for each row that moves the item); a row that only stays is a known event marker of its stage (one case for each such row); a row with a missing required event is refused', () => {
  for (const [index, row] of MOVING.entries()) {
    const number = String(index + 1).padStart(2, '0');
    it(`[ROW-${number}] ${row.key} is accepted with its events, its evidence and its from label (valid)`, () => {
      const check = checkOf(row);
      expect(check.kind === 'ok' ? check.row.key : check).toBe(row.key);
    });
  }

  for (const [index, row] of STAYING.entries()) {
    const number = String(MOVING.length + index + 1).padStart(2, '0');
    it(`[ROW-${number}] ${row.key} stays in its stage: its event markers are known in each from stage (valid)`, () => {
      for (const stage of row.from) {
        const known = eventMarkersOf(workState(stage), TABLE);
        expect(markersOf(row).filter((marker) => !known.has(marker))).toStrictEqual([]);
      }
    });
  }

  it(`[ROW-${String(ROWS.length + 1).padStart(2, '0')}] a row with a missing required event is refused and names the event (invalid)`, () => {
    const row = ROWS.find((item) => item.key === 'plan-handoff');
    expect(row).toBeDefined();
    if (row === undefined) return;
    const check = checkSwap(
      { kind: 'swap-state-label', from: 'plan', to: 'plan-review', row: 'plan-handoff' },
      'plan',
      TABLE,
      { ...factsOf(row, 'plan'), postedMarkers: [] },
    );
    expect(check).toStrictEqual({
      kind: 'refused',
      why: 'plan-handoff needs the event plan-ready first',
      invalidTransition: false,
    });
  });
});
