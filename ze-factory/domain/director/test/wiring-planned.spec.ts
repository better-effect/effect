import { describe, expect, it } from '@rstest/core';
import { panic, run } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import { serialLock } from '@better-effect/zf-model';
import type { RunRecord, SlotRole } from '@better-effect/zf-model';
import { slotRoomPathOf } from '@better-effect/zf-worktrees';
import {
  SAMPLE_MAIN_CLONE,
  SAMPLE_SLOT,
  sampleConfig,
  sampleKnowledge,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { plannedPlaceFor } from '../src/wiring-planned.ts';
import { placeFor } from '../src/wiring-place.ts';
import { testDeps, testHeavy } from './support/context.ts';

const MAIN = 'a'.repeat(40);
const COMMON_DIR = `${SAMPLE_MAIN_CLONE}/.git`;
const TREE = `${SAMPLE_MAIN_CLONE}/.worktrees/issue-3562`;
const OWN_TREE = {
  path: TREE,
  name: 'issue-3562',
  branch: 'issue-3562',
  detached: false,
  scratch: false,
  madeByThisRun: true,
} as const;

function contextOf(record: RunRecord | null, role: SlotRole = 'worker', reviewTrees = false) {
  const base = testDeps({
    git: { commonDir: COMMON_DIR, remote: { 'origin/main': MAIN } },
    state: sampleState({ slots: [sampleSlot({ phase: 'claimed', run: record, role })] }),
    plan: {
      config: sampleConfig({
        sandboxWorkOrders: true,
        warmStart: { enabled: true, harnesses: ['claude'], reviewTrees },
      }),
    },
  });
  const c: WiringContext = {
    plan: base.plan,
    deps: base.deps,
    core: base.core,
    tracker: base.tracker,
    git: base.git,
    cell: base.cell,
    knowledge: sampleKnowledge(),
    lock: serialLock(),
    heavy: testHeavy(base),
    memory: newMemory(),
    commonDir: COMMON_DIR,
  };
  return { c, base };
}

async function valueOf<A, E>(operation: Op<A, E>): Promise<A> {
  const result: Result<A, unknown> = await run(operation);
  return result.kind === 'ok' ? result.value : panic(new Error(`op ended as ${result.kind}`));
}

describe('planned place: unit tests generated from this BDD description: Given a claimed worker slot of a stage that edits no code, When the director plans the place of the harness before the order is prepared, Then the place is the text reply place with the run folder as root and as only writable folder and the slot room only as a read only entry, no git call is made for it, it equals the place that the director builds later for the same run, a real worktree is only read for its git directory, and a code stage, a job slot, a slot with no run, an unknown slot and an unsafe run folder give no place, the last one with a refusal event (ADWP-01 to ADWP-07), and with warmStart.reviewTrees on a review plans the folder that its worktree gets (ADWP-08 to ADWP-10)', () => {
  it('[ADWP-01] a worker read only stage gets the run folder as root and writable, the slot room as read only entry, and makes no git call (valid)', async () => {
    const { c, base } = contextOf(sampleRun({ state: 'plan', worktree: null }));
    const room = slotRoomPathOf(c.plan.mainClone, c.plan.config.worktreesFolder, SAMPLE_SLOT);
    const place = await valueOf(plannedPlaceFor(c)(SAMPLE_SLOT));
    expect(place).toStrictEqual({
      root: sampleRun().runDir,
      writable: [sampleRun().runDir],
      readOnly: [SAMPLE_MAIN_CLONE, COMMON_DIR, room],
      confine: true,
      textReply: true,
    });
    expect(base.git.calls).toStrictEqual([]);
  });

  it('[ADWP-02] the planned place equals the place that the director builds later for the same run (valid)', async () => {
    const { c } = contextOf(sampleRun({ state: 'plan', worktree: null }));
    const planned = await valueOf(plannedPlaceFor(c)(SAMPLE_SLOT));
    const later = contextOf(sampleRun({ state: 'plan', worktree: null, orderDigest: 'digest' }));
    expect(await valueOf(placeFor(later.c)(SAMPLE_SLOT))).toStrictEqual(planned);
  });

  it('[ADWP-03] a red or green run gives no planned place and makes no git call (invalid)', async () => {
    for (const state of ['red', 'green'] as const) {
      const { c, base } = contextOf(sampleRun({ state, worktree: OWN_TREE }));
      expect(await valueOf(plannedPlaceFor(c)(SAMPLE_SLOT))).toBeUndefined();
      expect(base.git.calls).toStrictEqual([]);
    }
  });

  it('[ADWP-04] a job slot gives no planned place (invalid)', async () => {
    const { c } = contextOf(sampleRun({ state: 'plan' }), 'sweep');
    expect(await valueOf(plannedPlaceFor(c)(SAMPLE_SLOT))).toBeUndefined();
  });

  it('[ADWP-05] a slot with no run and a slot that does not exist give no planned place (invalid)', async () => {
    const { c } = contextOf(null);
    expect(await valueOf(plannedPlaceFor(c)(SAMPLE_SLOT))).toBeUndefined();
    expect(await valueOf(plannedPlaceFor(c)('no-such-slot'))).toBeUndefined();
  });

  it('[ADWP-06] an unsafe run folder gives no planned place and logs a refusal that says it was planned (exceptional)', async () => {
    const unsafe = sampleRun({
      state: 'plan',
      worktree: null,
      runDir: `${COMMON_DIR}/scratch/it"s`,
    });
    const { c, base } = contextOf(unsafe);
    expect(await valueOf(plannedPlaceFor(c)(SAMPLE_SLOT))).toBeUndefined();
    expect(base.log.events.find((event) => event.event === 'place-refused')).toMatchObject({
      slot: SAMPLE_SLOT,
      detail: { planned: true },
    });
  });

  it('[ADWP-07] a review run with a real worktree reads only the git directory of that worktree and lists the worktree as read only (valid)', async () => {
    const { c, base } = contextOf(sampleRun({ state: 'code-review', worktree: OWN_TREE }));
    const place = await valueOf(plannedPlaceFor(c)(SAMPLE_SLOT));
    expect(place?.root).toBe(sampleRun().runDir);
    expect(place?.writable).toStrictEqual([sampleRun().runDir]);
    expect(place?.readOnly).toStrictEqual([SAMPLE_MAIN_CLONE, COMMON_DIR, TREE]);
    expect(base.git.calls.every((call) => call.method === 'adminDir')).toBe(true);
  });

  it('[ADWP-08] with warmStart.reviewTrees on, a review with no worktree yet plans the folder that its worktree gets, so the place equals the real one (valid)', async () => {
    for (const state of ['red-review', 'code-review'] as const) {
      const tree = `${SAMPLE_MAIN_CLONE}/.worktrees/${state}-${String(sampleRun().issue)}`;
      const { c, base } = contextOf(sampleRun({ state, worktree: null }), 'worker', true);
      const planned = await valueOf(plannedPlaceFor(c)(SAMPLE_SLOT));
      expect(planned?.readOnly).toStrictEqual([SAMPLE_MAIN_CLONE, COMMON_DIR, tree]);
      expect(base.git.calls).toStrictEqual([]);
      const later = contextOf(
        sampleRun({
          state,
          orderDigest: 'digest',
          worktree: { ...OWN_TREE, path: tree, branch: null, detached: true },
        }),
        'worker',
        true,
      );
      expect(await valueOf(placeFor(later.c)(SAMPLE_SLOT))).toStrictEqual(planned);
    }
  });

  it('[ADWP-09] with warmStart.reviewTrees on, a stage that gets no worktree still plans the slot room, and with the key off a review does too (invalid)', async () => {
    const cases = [
      ['plan', true],
      ['plan-review', true],
      ['merge', true],
      ['code-review', false],
    ] as const;
    for (const [state, on] of cases) {
      const { c } = contextOf(sampleRun({ state, worktree: null }), 'worker', on);
      const room = slotRoomPathOf(c.plan.mainClone, c.plan.config.worktreesFolder, SAMPLE_SLOT);
      expect((await valueOf(plannedPlaceFor(c)(SAMPLE_SLOT)))?.readOnly?.at(-1)).toBe(room);
    }
  });

  it('[ADWP-10] a review whose worktree got another name than the planned one has another place, so the launch key still ends the warm harness (exceptional)', async () => {
    const { c } = contextOf(sampleRun({ state: 'code-review', worktree: null }), 'worker', true);
    const planned = await valueOf(plannedPlaceFor(c)(SAMPLE_SLOT));
    const other = { ...OWN_TREE, path: `${String(planned?.readOnly?.at(-1))}-2` };
    const later = contextOf(
      sampleRun({ state: 'code-review', orderDigest: 'digest', worktree: other }),
      'worker',
      true,
    );
    expect(await valueOf(placeFor(later.c)(SAMPLE_SLOT))).not.toStrictEqual(planned);
  });
});
