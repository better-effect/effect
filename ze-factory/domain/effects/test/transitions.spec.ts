import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { err, ok, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { ResultEffect } from '@better-effect/zf-model';
import { StateError } from '@better-effect/zf-model';
import type { MarkerKey } from '@better-effect/zf-process-rules';
import {
  allowedEffectsOf,
  checkClose,
  checkMirror,
  checkSequence,
  checkSwap,
  eventMarkersOf,
  notWorkerRows,
  parseTable,
  parseTransitions,
  readTable,
  releasePlan,
  rowRules,
  tableOf,
} from '../src/transitions.ts';
import { NO_EVIDENCE } from '@better-effect/zf-process-rules';
import type { RowCheck, Stage, SwapFacts } from '../src/transitions.ts';

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const FILES = [
  'ai-sdlc/common-knowledge/states/transition-table.md',
  'ai-sdlc/common-knowledge/states/transition-table-green-to-merge.md',
] as const;
const TABLE = tableOf();

function realText(file: string): string {
  return readFileSync(path.join(ROOT, file), 'utf8');
}

function docRows() {
  return FILES.flatMap((file) => parseTable(realText(file), file));
}

type Swap = Extract<ResultEffect, { kind: 'swap-state-label' }>;

function swap(row: string, from: string, to: string): Swap {
  return { kind: 'swap-state-label', from, to, row };
}

function facts(patch: Partial<SwapFacts> = {}): SwapFacts {
  return {
    label: undefined,
    newestStageMarker: undefined,
    claimStageBeforeFrozenLine: undefined,
    postedMarkers: [],
    evidence: NO_EVIDENCE,
    ...patch,
  };
}

function okOf(check: RowCheck): string {
  return check.kind === 'ok' ? check.row.key : check.why;
}

function readFrom(
  texts: Readonly<Record<string, string>>,
): (file: string) => Op<string, StateError> {
  return (file) => async () => {
    const text = texts[file];
    return Promise.resolve(
      text === undefined
        ? err(new StateError({ message: 'missing', file, problems: [] }))
        : ok(text),
    );
  };
}

function realTexts(): Record<string, string> {
  return Object.fromEntries(FILES.map((file) => [file, realText(file)]));
}

describe('transitions: unit tests generated from this BDD description: Given the transition table files and the effects of a result, When a swap, a close or a whole list is checked, Then only a row that starts in the state, ends in its target, has its events and its evidence is accepted, the release order follows the row, and a table that drifts from ROW_RULES stops the start', () => {
  it('[TRN-01] parseTable on the real files gives every row', () => {
    const keys = docRows().map((row) => row.key);
    expect(keys.length).toBeGreaterThan(50);
    for (const rule of rowRules()) expect(keys).toContain(rule.key);
    for (const key of notWorkerRows()) expect(keys).toContain(key);
  });

  it('[TRN-02] checkMirror on the real files gives no problem', () => {
    expect(checkMirror(docRows())).toStrictEqual([]);
    expect(
      parseTransitions(FILES.map((file) => ({ file, text: realText(file) }))).problems,
    ).toStrictEqual([]);
  });

  it('[TRN-03] red-handoff releases before the swap with handoff', () => {
    const effects: readonly ResultEffect[] = [swap('red-handoff', 'red', 'red-review')];
    const plan = releasePlan(effects, TABLE, { outcome: 'handed-off', releaseReason: 'handoff' });
    expect(plan).toMatchObject({ at: 0, reason: 'handoff', row: { key: 'red-handoff' } });
  });

  it('[TRN-04] plan-approve releases after the swap', () => {
    const effects: readonly ResultEffect[] = [swap('plan-approve', 'plan-review', 'red')];
    const plan = releasePlan(effects, TABLE, { outcome: 'handed-off', releaseReason: 'handoff' });
    expect(plan.at).toBe(effects.length);
  });

  it('[TRN-05] code-approve releases after the swap with waiting', () => {
    const effects: readonly ResultEffect[] = [swap('code-approve', 'code-review', 'merge')];
    const plan = releasePlan(effects, TABLE, { outcome: 'handed-off' });
    expect(plan).toMatchObject({ at: 1, reason: 'waiting' });
    expect(
      checkSequence(
        effects,
        TABLE,
        { outcome: 'handed-off', releaseReason: 'waiting' },
        'code-review',
      ),
    ).toStrictEqual([]);
  });

  it('[TRN-06] plan-verdict-swap-repair from plan needs its evidence and no event', () => {
    const e = swap('plan-verdict-swap-repair', 'plan', 'red');
    const check = checkSwap(
      e,
      'plan',
      TABLE,
      facts({
        label: 'plan',
        newestStageMarker: 'verdict-approved',
        evidence: {
          ...NO_EVIDENCE,
          agentId: 'author',
          newest: { key: 'verdict-approved', stage: 'plan-review', sha: '-', reviewer: 'reviewer' },
        },
      }),
    );
    expect(okOf(check)).toBe('plan-verdict-swap-repair');
  });

  it('[TRN-07] frozen-line-restore goes back to the claim stage before FROZEN LINE MISSING', () => {
    const e = swap('frozen-line-restore', 'red-review', 'merge');
    const f = facts({ label: 'red-review', claimStageBeforeFrozenLine: 'merge' });
    expect(okOf(checkSwap(e, 'red-review', TABLE, f))).toBe('frozen-line-restore');
    expect(
      okOf(checkSwap(swap('frozen-line-restore', 'red-review', 'green'), 'red-review', TABLE, f)),
    ).toContain('returns to merge');
  });

  it('[TRN-08] code review goes back to red review by review-to-earlier-review', () => {
    const e = swap('review-to-earlier-review', 'code-review', 'red-review');
    const f = facts({ label: 'code-review', postedMarkers: ['verdict-changes-requested'] });
    expect(okOf(checkSwap(e, 'code-review', TABLE, f))).toBe('review-to-earlier-review');
    const later = swap('review-to-earlier-review', 'red-review', 'code-review');
    expect(checkSwap(later, 'red-review', TABLE, { ...f, label: 'red-review' }).kind).toBe(
      'refused',
    );
  });

  it('[TRN-09] green allows push and open-pr, never close-issue', () => {
    const green = allowedEffectsOf('green');
    expect(green).toContain('push');
    expect(green).toContain('mark-pr-ready');
    expect(green).not.toContain('close-issue');
    expect(allowedEffectsOf('plan-review')).toContain('close-issue');
    for (const state of [
      'plan',
      'red',
      'code-review',
      'merge',
      'decide',
      'red-review',
      'plan-review',
    ] as const) {
      expect(allowedEffectsOf(state)).not.toContain('remove-label');
    }
  });

  it('[TRN-10] agreed-pick passes with the pick in the posted markers', () => {
    const e = swap('agreed-pick', 'decide', 'approval');
    const f = facts({ label: 'decide', postedMarkers: ['pick', 'decided-by-models'] });
    expect(okOf(checkSwap(e, 'decide', TABLE, f))).toBe('agreed-pick');
    expect(eventMarkersOf('decide', TABLE).has('pick')).toBe(true);
  });

  it('[TRN-11] a state that is not in From is invalid-transition', () => {
    const check = checkSwap(
      swap('red-handoff', 'red', 'red-review'),
      'green',
      TABLE,
      facts({ label: 'red' }),
    );
    expect(check).toMatchObject({ kind: 'refused', invalidTransition: true });
    const wrongLabel = checkSwap(
      swap('red-handoff', 'red', 'red-review'),
      'red',
      TABLE,
      facts({ label: 'green' }),
    );
    expect(wrongLabel).toMatchObject({ kind: 'refused', invalidTransition: true });
  });

  it('[TRN-12] a to outside the row is refused', () => {
    const f = facts({ label: 'red', postedMarkers: ['tests-ready'] });
    expect(okOf(checkSwap(swap('red-handoff', 'red', 'green'), 'red', TABLE, f))).toContain(
      'does not lead to green',
    );
  });

  it('[TRN-13] no event before the swap is refused', () => {
    const check = checkSwap(
      swap('red-handoff', 'red', 'red-review'),
      'red',
      TABLE,
      facts({ label: 'red' }),
    );
    expect(okOf(check)).toContain('needs the event tests-ready');
  });

  it('[TRN-14] the event only after the swap does not count', () => {
    const list: readonly ResultEffect[] = [
      swap('red-handoff', 'red', 'red-review'),
      { kind: 'comment', on: 'issue', marker: 'tests-ready', bodyFile: 'bodies/0.md' },
    ];
    const posted: readonly MarkerKey[] = [];
    expect(
      okOf(
        checkSwap(
          swap('red-handoff', 'red', 'red-review'),
          'red',
          TABLE,
          facts({ label: 'red', postedMarkers: posted }),
        ),
      ),
    ).toContain('needs the event');
    expect(
      checkSequence(list, TABLE, { outcome: 'handed-off', releaseReason: 'handoff' }, 'red')[0]
        ?.message,
    ).toBe('no effect follows a swap that comes after the release');
  });

  it('[TRN-15] a repair row without its evidence is refused', () => {
    const e = swap('red-handoff-swap-repair', 'red', 'red-review');
    expect(
      okOf(checkSwap(e, 'red', TABLE, facts({ label: 'red', newestStageMarker: 'plan-ready' }))),
    ).toContain('repair row');
    expect(
      okOf(checkSwap(e, 'red', TABLE, facts({ label: 'red', newestStageMarker: 'tests-ready' }))),
    ).toBe('red-handoff-swap-repair');
  });

  it('[TRN-16] two swaps in one list are a problem', () => {
    const list: readonly ResultEffect[] = [
      swap('plan-approve', 'plan-review', 'red'),
      swap('plan-approve', 'red', 'green'),
    ];
    const problems = checkSequence(
      list,
      TABLE,
      { outcome: 'completed', releaseReason: 'done' },
      'plan-review',
    );
    expect(problems.map((problem) => problem.message)).toContain(
      'at most one swap-state-label effect in a result',
    );
  });

  it('[TRN-17] an effect after a before-swap swap is a problem', () => {
    const list: readonly ResultEffect[] = [
      swap('green-handoff', 'green', 'code-review'),
      { kind: 'mark-pr-ready' },
    ];
    const problems = checkSequence(
      list,
      TABLE,
      { outcome: 'handed-off', releaseReason: 'handoff' },
      'green',
    );
    expect(problems[0]?.message).toBe('no effect follows a swap that comes after the release');
  });

  it('[TRN-18] from equal to to is refused', () => {
    const check = checkSwap(
      swap('merge-queue', 'merge', 'merge'),
      'merge',
      TABLE,
      facts({ label: 'merge' }),
    );
    expect(okOf(check)).toContain('from and to are the same');
  });

  it('[TRN-19] an unknown key is refused', () => {
    expect(
      okOf(checkSwap(swap('made-up', 'red', 'green'), 'red', TABLE, facts({ label: 'red' }))),
    ).toContain('no row of the transition table');
  });

  it('[TRN-20] a row of the sweep or of a person is refused', () => {
    for (const key of notWorkerRows()) {
      expect(
        okOf(checkSwap(swap(key, 'red', 'green'), 'red', TABLE, facts({ label: 'red' }))),
      ).toContain('not of a worker');
    }
  });

  it('[TRN-21] merge-queue with done is a problem', () => {
    const list: readonly ResultEffect[] = [
      { kind: 'comment', on: 'issue', marker: 'queued', bodyFile: 'bodies/0.md' },
      swap('merge-queue', 'merge', 'merge'),
    ];
    const problems = checkSequence(
      list,
      TABLE,
      { outcome: 'completed', releaseReason: 'done' },
      'merge',
    );
    expect(problems.map((problem) => problem.path)).toContain('/releaseReason');
  });

  it('[TRN-22] a success status without rerun-verdict is a problem', () => {
    const status: ResultEffect = {
      kind: 'verdict-status',
      state: 'success',
      description: 'APPROVED round 1 by m',
    };
    const bad = checkSequence(
      [status],
      TABLE,
      { outcome: 'completed', releaseReason: 'done' },
      'code-review',
    );
    expect(bad[0]?.message).toBe('a success status is followed by rerun-verdict');
    const good = checkSequence(
      [status, { kind: 'rerun-verdict' }],
      TABLE,
      { outcome: 'completed', releaseReason: 'done' },
      'code-review',
    );
    expect(good).toStrictEqual([]);
  });

  it('[TRN-23] an unknown row of the docs is a CheckFailed that names it', async () => {
    const texts = realTexts();
    const first = FILES[0];
    texts[first] = `${texts[first] ?? ''}\n- \`brand-new-row\`: green to plan.\n  - From: green.\n`;
    const result = await run(readTable(readFrom(texts), FILES));
    expect(result).toMatchObject({
      kind: 'failure',
      error: { name: 'CheckFailed', check: 'transition-table' },
    });
    expect(result.kind === 'failure' ? result.error.message : '').toContain('differ');
    expect(result.kind === 'failure' && 'fix' in result.error ? result.error.fix : '').toContain(
      'brand-new-row',
    );
  });

  it('[TRN-24] a changed From is named by key and field', async () => {
    const texts = realTexts();
    const first = FILES[0];
    texts[first] = (texts[first] ?? '').replace(
      '- `plan-handoff`: plan to plan review.\n  - From: plan.',
      '- `plan-handoff`: plan to plan review.\n  - From: plan, green.',
    );
    const result = await run(readTable(readFrom(texts), FILES));
    expect(result.kind === 'failure' && 'fix' in result.error ? result.error.fix : '').toContain(
      'plan-handoff from',
    );
    expect(readTable(readFrom(realTexts()), FILES)).toBeDefined();
    expect(await run(readTable(readFrom(realTexts()), FILES))).toMatchObject({ kind: 'ok' });
  });

  it('[TRN-25] a missing table file is a StateError', async () => {
    const result = await run(readTable(readFrom({}), FILES));
    expect(result).toMatchObject({ kind: 'failure', error: { name: 'StateError' } });
  });

  it('[TRN-26] frozen-line-restore with no claim before the marker is refused', () => {
    const e = swap('frozen-line-restore', 'red-review', 'merge');
    const f = facts({ label: 'red-review', claimStageBeforeFrozenLine: undefined });
    expect(okOf(checkSwap(e, 'red-review', TABLE, f))).toContain(
      'no claim before FROZEN LINE MISSING',
    );
    const stage: Stage = 'merge';
    expect(stage).toBe('merge');
  });

  it('[TRN-27] a close needs a closing row of the state with its verdict', () => {
    const close = (
      reason: 'completed' | 'not planned',
    ): Extract<ResultEffect, { kind: 'close-issue' }> => ({
      kind: 'close-issue',
      reason,
      comment: 'x',
    });
    const f = facts({ label: 'plan-review', postedMarkers: ['verdict-approved'] });
    expect(okOf(checkClose(close('completed'), 'plan-review', TABLE, f))).toBe('verify-confirm');
    expect(okOf(checkClose(close('not planned'), 'plan-review', TABLE, f))).toBe(
      'not-needed-approve',
    );
    expect(
      okOf(checkClose(close('completed'), 'plan-review', TABLE, facts({ label: 'plan-review' }))),
    ).toContain('needs the event');
    expect(
      okOf(checkClose(close('completed'), 'green', TABLE, { ...f, label: 'green' })),
    ).toContain('does not start in green');
  });
});
