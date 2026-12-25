import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { DEFAULT_LEASE_MS } from '@better-effect/tools-pick';
import type { IssueSnapshot, SlotRecord } from '@better-effect/zf-model';
import { sampleRun, sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { claimForFreeSlots } from '../src/candidates.ts';
import type { CandidatePorts } from '../src/candidate-ports.ts';
import {
  askDecideGapAgain,
  DECIDE_CHANGE_MS,
  DECIDE_ISSUES_SHOWN,
  noteDecideGap,
} from '../src/decide-gap.ts';
import { STAGE_REBUILD_EVERY_MS } from '../src/stage-rebuild.ts';
import { candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';

const EVERY = 30;
const EVERY_MS = EVERY * 60_000;
const CODE_ONLY = Object.freeze(['red', 'green']);
const NO_SLOT = 'no slot lists decide';

function slotOf(n: number, model: string): SlotRecord {
  const slot = `mbp-worker-${String(n)}`;
  return sampleSlot({
    slot,
    agentId: `octo/mbp/${slot}`,
    model,
    vendor: model.split('-')[0] ?? '',
    terminal: { name: slot, address: `t${String(n)}` },
  });
}

const TEAM = [slotOf(1, 'claude-a'), slotOf(2, 'gpt-b'), slotOf(3, 'grok-c')];

function decision(number: number, body: string, labels: readonly string[] = []): IssueSnapshot {
  return { ...redIssue(number, ['kind:decision', 'stage:decide', ...labels]), body };
}

const ASKED_BY_CLAUDE = decision(7, 'Which one?\nAsker-vendor: Claude');

interface Bench {
  readonly r: CandidateRig;
  readonly ports: CandidatePorts;
}

function benchOf(
  issues: readonly IssueSnapshot[],
  over: Partial<CandidatePorts> = {},
  slots: readonly SlotRecord[] = TEAM,
): Bench {
  const r = candidateRig({
    state: sampleState({ slots: [...slots] }),
    issues: [...issues],
    numbers: issues.map((issue) => issue.number),
  });
  const limited = (slot: string): readonly string[] | undefined =>
    slot === 'mbp-worker-1' ? undefined : CODE_ONLY;
  return { r, ports: { ...r.ports, unstaffedMinutes: EVERY, slotStates: limited, ...over } };
}

function boardWith(issues: readonly IssueSnapshot[]): Parameters<typeof noteDecideGap>[1] {
  return { issues: issues.map((issue) => ({ ...issue, blockedBy: 0, blocking: 0 })) };
}

function said({ r }: Bench): readonly unknown[] {
  return r.log.events
    .filter((event) => event.event === 'decide-unstaffed')
    .map((event) => event.detail);
}

describe('decide gap: unit tests generated from this BDD description: Given the open decision issues of the board and the slots of the team, When no slot may pick an issue, Then one event names the count, the issues and the reason of each vendor of the team; When a slot may pick each issue, or the config key is 0, Then no event is written; When nothing changes, Then the event comes again only after the time of the config; When the board changes, Then it comes after five minutes; and When the team is reloaded, Then it comes at once, also when the gap is closed', () => {
  it('[ADDG-01] an issue that the asker vendor alone could reach names each vendor and its reason (valid)', () => {
    const bench = benchOf([]);
    noteDecideGap(
      bench.ports,
      boardWith([
        decision(9, 'Asker-vendor: gpt', ['picked-by:claude']),
        ASKED_BY_CLAUDE,
        redIssue(5),
      ]),
      0,
    );
    expect(said(bench)).toStrictEqual([
      {
        open: 2,
        unstaffed: 2,
        issues: [7, 9],
        vendors: {
          claude: { 'vendor already picked': 1, 'asker vendor': 1 },
          gpt: { 'asker vendor': 1, [NO_SLOT]: 1 },
          grok: { [NO_SLOT]: 2 },
        },
      },
    ]);
  });

  it('[ADDG-02] an issue that one slot may pick is no gap, and an issue that waits for a person is not counted (valid)', () => {
    const bench = benchOf([]);
    const board = boardWith([
      decision(8, 'Asker-vendor: gpt'),
      decision(9, 'Asker-vendor: claude', ['wait:owner']),
    ]);
    noteDecideGap(bench.ports, board, 0);
    expect(said(bench)).toStrictEqual([]);
  });

  it('[ADDG-03] a missing, a malformed and a double asker line are an unknown asker for each vendor (invalid)', () => {
    const bench = benchOf([], { slotStates: () => undefined });
    const board = boardWith([
      decision(1, 'no line'),
      decision(2, '## Asker-vendor: gpt'),
      decision(3, 'Asker-vendor: gpt\nAsker-vendor: grok'),
    ]);
    noteDecideGap(bench.ports, board, 0);
    const reasons = { 'asker vendor unknown': 3 };
    expect(said(bench)).toMatchObject([
      { unstaffed: 3, vendors: { claude: reasons, gpt: reasons, grok: reasons } },
    ]);
  });

  it('[ADDG-04] a model that takes no decision and a runner with no decide in its states do not staff the issue (invalid)', () => {
    const board = boardWith([decision(8, 'Asker-vendor: gpt')]);
    for (const over of [{ noDecision: ['claude-a'] }, { states: ['red'] }]) {
      const bench = benchOf([], over);
      noteDecideGap(bench.ports, board, 0);
      expect(said(bench)).toMatchObject([{ unstaffed: 1, vendors: { claude: { [NO_SLOT]: 1 } } }]);
    }
  });

  it('[ADDG-05] with the key at 0 or absent no event is written (invalid)', () => {
    const off = benchOf([], { unstaffedMinutes: 0 });
    noteDecideGap(off.ports, boardWith([ASKED_BY_CLAUDE]), 0);
    expect(said(off)).toStrictEqual([]);
    const { r } = benchOf([]);
    noteDecideGap(r.ports, boardWith([ASKED_BY_CLAUDE]), 0);
    expect(r.log.events).toStrictEqual([]);
  });

  it('[ADDG-06] an equal gap is told again only after the time of the config, and a changed board after five minutes (valid)', () => {
    const bench = benchOf([]);
    const one = boardWith([ASKED_BY_CLAUDE]);
    const two = boardWith([ASKED_BY_CLAUDE, decision(8, 'Asker-vendor: claude')]);
    noteDecideGap(bench.ports, one, 0);
    noteDecideGap(bench.ports, one, EVERY_MS - 1);
    expect(said(bench)).toHaveLength(1);
    noteDecideGap(bench.ports, one, EVERY_MS);
    expect(said(bench)).toHaveLength(2);
    noteDecideGap(bench.ports, two, EVERY_MS + DECIDE_CHANGE_MS - 1);
    expect(said(bench)).toHaveLength(2);
    noteDecideGap(bench.ports, two, EVERY_MS + DECIDE_CHANGE_MS);
    expect(said(bench)).toMatchObject([{ open: 1 }, { open: 1 }, { open: 2 }]);
  });

  it('[ADDG-07] a reload that staffs decide tells the closed gap at once and then stays quiet (valid)', () => {
    const bench = benchOf([]);
    const board = boardWith([ASKED_BY_CLAUDE]);
    askDecideGapAgain(bench.ports.memory.decideGap);
    noteDecideGap(bench.ports, board, 0);
    askDecideGapAgain(bench.ports.memory.decideGap);
    noteDecideGap(bench.ports, board, 1);
    expect(said(bench)).toHaveLength(2);
    askDecideGapAgain(bench.ports.memory.decideGap);
    const staffed = { ...bench.ports, slotStates: () => undefined };
    noteDecideGap(staffed, board, 2);
    noteDecideGap(staffed, board, 2 + EVERY_MS);
    expect(said(bench).slice(2)).toStrictEqual([
      { open: 1, unstaffed: 0, issues: [], vendors: {} },
    ]);
  });

  it('[ADDG-08] a long list of issues is cut, the count is whole, and a team with no slot names no vendor (exceptional)', () => {
    const bench = benchOf([], {}, []);
    const many = Array.from({ length: DECIDE_ISSUES_SHOWN + 5 }, (_, n) =>
      decision(n + 1, 'Asker-vendor: claude'),
    );
    noteDecideGap(bench.ports, boardWith(many), 0);
    expect(said(bench)).toStrictEqual([
      {
        open: DECIDE_ISSUES_SHOWN + 5,
        unstaffed: DECIDE_ISSUES_SHOWN + 5,
        issues: Array.from({ length: DECIDE_ISSUES_SHOWN }, (_, n) => n + 1),
        vendors: {},
      },
    ]);
  });

  it('[ADDG-09] a pass of the free slots writes the event once, and a busy team writes it at its timed board read (valid)', async () => {
    const free = benchOf([ASKED_BY_CLAUDE]);
    const now = free.r.clock.now();
    await run(claimForFreeSlots(free.ports, { now, exclude: [] }));
    await run(claimForFreeSlots(free.ports, { now, exclude: [] }));
    expect(said(free)).toHaveLength(1);
    const run1 = sampleRun({ leaseUntil: new Date(now + DEFAULT_LEASE_MS).toISOString() });
    const busy = benchOf([ASKED_BY_CLAUDE], {}, [
      { ...slotOf(1, 'claude-a'), phase: 'running', run: run1 },
    ]);
    await run(claimForFreeSlots(busy.ports, { now, exclude: [] }));
    expect(said(busy)).toHaveLength(0);
    await run(claimForFreeSlots(busy.ports, { now: now + STAGE_REBUILD_EVERY_MS, exclude: [] }));
    expect(said(busy)).toMatchObject([{ unstaffed: 1 }]);
  });
});
