import { describe, expect, it } from '@rstest/core';
import { map } from '@better-effect/core';
import { panic } from '@better-effect/kernel';
import { PICK_LIMIT } from '@better-effect/tools-pick';
import { DEFAULT_CLAIM_WALK, PICK_WAIT_MS, isoOf } from '@better-effect/zf-model';
import type { BoardPull, Cooldown, SlotRecord } from '@better-effect/zf-model';
import { boardPull } from './support/stage-rebuild-world.ts';
import { REFUSAL_KEEP_MS } from '../src/candidate-refusals.ts';
import { claimForFreeSlots } from '../src/candidates.ts';
import type { ClaimTick } from '../src/claim-types.ts';
import { comment } from '../src/testkit/claim-rig.ts';
import { candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';
import {
  SAMPLE_SHA,
  SAMPLE_SLOT,
  SAMPLE_TIME,
  samplePull,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';

const FREE_SLOTS = 12;
const HELD = 7;
const UNTIL = isoOf(SAMPLE_TIME + 1_800_000);
const NO_WORKER = 'author marker without a worker id';

function slotsOf(count: number): readonly SlotRecord[] {
  return Array.from({ length: count }, (_, index) => {
    const name = `mbp-worker-${String(index + 1)}`;
    return sampleSlot({
      slot: name,
      agentId: `octo/mbp/${name}`,
      terminal: { name, address: `t${String(index + 1)}` },
    });
  });
}

function numbersFrom(first: number, count: number): readonly number[] {
  return Array.from({ length: count }, (_, index) => first + index);
}

function coolingOf(numbers: readonly number[]): Cooldown[] {
  return numbers.map((issue) => ({ issue, until: UNTIL, why: 'failed', failures: 1 }));
}

function starved(
  cooling: readonly number[],
  open: readonly number[],
  free = FREE_SLOTS,
): CandidateRig {
  const holder = sampleSlot({
    slot: 'mbp-worker-90',
    agentId: 'octo/mbp/mbp-worker-90',
    phase: 'running',
    run: sampleRun({ issue: HELD }),
  });
  const numbers = [HELD, ...cooling, ...open];
  return candidateRig({
    state: sampleState({ slots: [holder, ...slotsOf(free)], cooldowns: coolingOf(cooling) }),
    numbers,
    issues: numbers.map((number) => redIssue(number)),
  });
}

async function tick(r: CandidateRig): Promise<ClaimTick> {
  const result = await claimForFreeSlots(r.ports, { now: r.clock.now(), exclude: [] })({});
  if (result.kind !== 'ok')
    return panic(new Error(`claimForFreeSlots did not return: ${result.kind}`));
  return result.value;
}

function detailsOf(r: CandidateRig, event: string): readonly unknown[] {
  return r.log.events.filter((each) => each.event === event).map((each) => each.detail);
}

function claimedBy(result: ClaimTick): readonly number[] {
  return result.claimed.map((claimed) => claimed.issue).toSorted((a, b) => a - b);
}

interface Stamp {
  at: string;
  readonly pulls?: Partial<BoardPull>;
}

function stamped(r: CandidateRig, stamp: Stamp): CandidateRig {
  const { source } = r.ports;
  const board: typeof source.board = (now) =>
    map(source.board(now), (read) => ({
      ...read,
      board: {
        ...read.board,
        issues: read.board.issues.map((issue) => ({ ...issue, updatedAt: stamp.at })),
        pulls: read.board.pulls.map((pull) => ({ ...pull, ...stamp.pulls })),
      },
    }));
  return { ...r, ports: { ...r.ports, source: { board } } };
}

function unclearGreen(): CandidateRig {
  return candidateRig({
    issues: [redIssue(HELD, ['stage:green'])],
    comments: { [HELD]: [comment(1, '2026-12-18T09:00:00Z', 'DISPUTE ACCEPTED')] },
  });
}

function unclearPull(): CandidateRig {
  return candidateRig({
    issues: [redIssue(HELD, ['stage:green'])],
    pulls: [samplePull(61)],
    boardPulls: [boardPull(61, HELD)],
    comments: { [HELD]: [comment(1, '2026-12-18T09:00:00Z', 'DISPUTE ACCEPTED')] },
  });
}

function issueReads(r: CandidateRig): number {
  return r.tracker.calls.filter((call) => call.method === 'issue').length;
}

function refusedThenOpen(
  refused: readonly number[],
  slots: number,
  freshReads: number | undefined,
): CandidateRig {
  const r = stamped(
    candidateRig({
      state: sampleState({ slots: [...slotsOf(slots)] }),
      numbers: [...refused, 400],
      issues: [
        ...refused.map((number) => redIssue(number, ['stage:green'])),
        redIssue(400, ['stage:green']),
      ],
      comments: Object.fromEntries(
        refused.map((number) => [
          number,
          [comment(number, '2026-12-18T09:00:00Z', 'DISPUTE ACCEPTED')],
        ]),
      ),
    }),
    { at: 'one' },
  );
  return freshReads === undefined ? r : { ...r, ports: { ...r.ports, freshReads } };
}

async function nextPass(r: CandidateRig, ms = PICK_WAIT_MS + 1): Promise<ClaimTick> {
  await r.clock.advance(ms);
  return tick(r);
}

describe('candidate starvation: unit tests generated from this BDD description: Given free slots and a pick list whose first lines are held by a slot or in their cooldown, When claimForFreeSlots runs, Then each free slot claims its own line behind them, also when the usable lines stand behind the first page of the list; a slot that ends its pick with nothing writes one event with the count of the lines and the count of each skip code; the same skip of an item is written once; a cap of 0 new reads is no cap; and a refusal that only a change of the item can lift is kept until the item changes or its time ends, and is told once to a person', () => {
  it('[ADCA-108] twelve free slots behind one held item and a page of items in their cooldown claim twelve different items of the second page in one tick (valid)', async () => {
    const cooling = numbersFrom(100, PICK_LIMIT - 1);
    const open = numbersFrom(200, FREE_SLOTS);
    const r = starved(cooling, open);
    const result = await tick(r);
    expect(claimedBy(result)).toStrictEqual(open);
    expect(new Set(result.claimed.map((claimed) => claimed.slot)).size).toBe(FREE_SLOTS);
    expect(result.idle).toStrictEqual([]);
    expect(detailsOf(r, 'pick-empty')).toStrictEqual([]);
  });

  it('[ADCA-109] the usable lines behind a whole page of items in their cooldown are found in the same tick (valid)', async () => {
    const cooling = numbersFrom(100, PICK_LIMIT * 2 + 5);
    const open = numbersFrom(200, 3);
    const result = await tick(starved(cooling, open, 3));
    expect(claimedBy(result)).toStrictEqual(open);
    expect(result.idle).toStrictEqual([]);
  });

  it('[ADCA-110] a slot with no usable line writes one pick-empty event with the count of the lines and of each code, and each skip is written once for all slots and ticks (invalid)', async () => {
    const r = starved([8, 9], [], 2);
    const first = await tick(r);
    expect(first.idle).toHaveLength(2);
    const empty = { lines: 3, skips: { 'live-claim': 1, cooldown: 2 } };
    expect(detailsOf(r, 'pick-empty')).toStrictEqual([empty, empty]);
    await nextPass(r);
    expect(detailsOf(r, 'pick-empty')).toHaveLength(4);
    expect(detailsOf(r, 'line-skipped')).toHaveLength(3);
  });

  it('[ADCA-111] an empty list gives one pick-empty event with no line and the code empty-list (exceptional)', async () => {
    const r = candidateRig({ numbers: [] });
    await tick(r);
    expect(detailsOf(r, 'pick-empty')).toStrictEqual([{ lines: 0, skips: { 'empty-list': 1 } }]);
  });

  it('[ADCA-112] a refusal that the markers of the item cause is not read again while the item is unchanged, and it is told to a person once (valid)', async () => {
    const r = stamped(unclearGreen(), { at: 'one' });
    expect((await tick(r)).idle).toStrictEqual([SAMPLE_SLOT]);
    const reads = issueReads(r);
    expect(reads).toBeGreaterThan(0);
    await nextPass(r);
    expect(issueReads(r)).toBe(reads);
    expect(r.memory.passes.get(SAMPLE_SLOT)?.skips).toStrictEqual(new Map([['unknown', 1]]));
    expect(detailsOf(r, 'line-unclear')).toStrictEqual([
      { issue: HELD, state: 'green', why: NO_WORKER },
    ]);
  });

  it('[ADCA-113] a kept refusal ends when the item changes and when its time ends (invalid)', async () => {
    const stamp = { at: 'one' };
    const r = stamped(unclearGreen(), stamp);
    await tick(r);
    const reads = issueReads(r);
    stamp.at = 'two';
    await nextPass(r);
    expect(issueReads(r)).toBeGreaterThan(reads);
    const again = issueReads(r);
    await nextPass(r, REFUSAL_KEEP_MS);
    expect(issueReads(r)).toBeGreaterThan(again);
    expect(detailsOf(r, 'line-unclear')).toHaveLength(1);
  });

  it('[ADCA-114] a refusal on a board with no change time is never kept (exceptional)', async () => {
    const r = unclearGreen();
    await tick(r);
    expect(r.memory.refusals.size).toBe(0);
    const reads = issueReads(r);
    await nextPass(r);
    expect(issueReads(r)).toBeGreaterThan(reads);
  });

  it('[ADCA-135] two workers that keep different refusals of the same three items write each text once over four ticks (valid)', async () => {
    const items = [21, 22, 23];
    const [one, two] = ['octo/mbp/mbp-worker-1', 'octo/mbp/mbp-worker-2'];
    const said = [
      `RED READY round=1 worker=${one} model=gpt-6-luna sha=abc`,
      `VERDICT: CHANGES_REQUESTED\nROUND: 1\nstage=plan-review round=1 reviewer=${two} model=gpt-6-luna`,
      'RED READY round=2 worker=octo/mbp/other model=gpt-6-luna sha=def',
    ];
    const r = stamped(
      candidateRig({
        state: sampleState({ slots: [...slotsOf(2)] }),
        numbers: items,
        issues: items.map((number) => redIssue(number, ['stage:green'])),
        comments: Object.fromEntries(
          items.map((number) => [
            number,
            said.map((body, index) =>
              comment(number * 10 + index, `2026-12-18T09:00:0${String(index)}Z`, body),
            ),
          ]),
        ),
      }),
      { at: 'one' },
    );
    await tick(r);
    for (let pass = 0; pass < 3; pass += 1) await nextPass(r);
    const lines = detailsOf(r, 'line-skipped').map((detail) => JSON.stringify(detail));
    expect(new Set(lines).size).toBe(items.length * 2);
    expect(lines).toHaveLength(items.length * 2);
  });

  it('[ADCA-136] a line that no limit holds is claimed before a whole page of held lines, with a limit of the file and with an invalid one, and a held line is claimed when it is the only work (valid, invalid)', async () => {
    const plans = numbersFrom(100, PICK_LIMIT + 5);
    const boardWith = (limit: string, last: readonly number[]) => {
      const reviews = [31, 32];
      const numbers = [...reviews, ...plans, ...last];
      return candidateRig({
        limitsText: `- \`wip-plan\`: ${limit}. The WIP limit.\n- \`wip-code\`: 10. The WIP limit.\n`,
        state: sampleState({ slots: [sampleSlot()], cooldowns: coolingOf(reviews) }),
        numbers,
        issues: [
          ...reviews.map((number) => redIssue(number, ['stage:plan-review'])),
          ...plans.map((number) => redIssue(number, ['stage:plan', 'priority:P1'])),
          ...last.map((number) => redIssue(number)),
        ],
      });
    };
    for (const limit of ['2', 'many']) {
      expect(claimedBy(await tick(boardWith(limit, [200])))).toStrictEqual([200]);
      expect(claimedBy(await tick(boardWith(limit, [])))).toStrictEqual([100]);
    }
  });

  it('[ADCA-137] a slot stops at the cap of new reads, says so in pick-empty, and reaches the line behind the refused ones in a later tick (valid)', async () => {
    const refused = numbersFrom(300, 7);
    const r = refusedThenOpen(refused, 1, 3);
    expect(claimedBy(await tick(r))).toStrictEqual([]);
    expect(issueReads(r)).toBe(3);
    expect(detailsOf(r, 'pick-empty')).toStrictEqual([
      { lines: 8, skips: { unknown: 3 }, readCap: 3 },
    ]);
    expect(claimedBy(await nextPass(r))).toStrictEqual([]);
    expect(issueReads(r)).toBe(6);
    expect(claimedBy(await nextPass(r))).toStrictEqual([400]);
  });

  it('[ADCA-138] a snapshot that another slot read in the same tick costs nothing of the cap, so the second slot reaches the line behind it (valid)', async () => {
    const r = refusedThenOpen(numbersFrom(300, 3), 2, 3);
    expect(claimedBy(await tick(r))).toStrictEqual([400]);
  });

  it('[ADCA-139] with no cap in the ports the default holds, also over two pages (exceptional)', async () => {
    const cap = DEFAULT_CLAIM_WALK.freshReads;
    const r = refusedThenOpen(numbersFrom(300, cap + 5), 1, undefined);
    expect(claimedBy(await tick(r))).toStrictEqual([]);
    expect(issueReads(r)).toBe(cap);
    expect(claimedBy(await nextPass(r))).toStrictEqual([400]);
  });

  it('[ADCA-152] a cap of 0 is off: one tick reads past more lines than the default cap and reaches the line behind them (valid)', async () => {
    const count = DEFAULT_CLAIM_WALK.freshReads + 5;
    const r = refusedThenOpen(numbersFrom(300, count), 1, 0);
    expect(claimedBy(await tick(r))).toStrictEqual([400]);
    expect(issueReads(r)).toBeGreaterThan(count);
    expect(detailsOf(r, 'pick-empty')).toStrictEqual([]);
  });

  it('[ADCA-140] a kept refusal of an item with a pull request ends when only the time or only the head of the pull request changes, and holds while both stay (valid, invalid)', async () => {
    const changes: readonly Partial<BoardPull>[] = [
      { updatedAt: 'p2' },
      { headSha: 'c'.repeat(40) },
    ];
    for (const change of changes) {
      const stamp: { at: string; pulls: Partial<BoardPull> } = { at: 'one', pulls: {} };
      const r = stamped(unclearPull(), stamp);
      await tick(r);
      expect([...r.memory.refusals.values()].map((kept) => kept.stamp)).toStrictEqual([
        `one|p1|${SAMPLE_SHA}`,
      ]);
      const reads = issueReads(r);
      await nextPass(r);
      expect(issueReads(r)).toBe(reads);
      stamp.pulls = change;
      await nextPass(r);
      expect(issueReads(r)).toBeGreaterThan(reads);
    }
  });
});
