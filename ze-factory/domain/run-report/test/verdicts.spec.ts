import { describe, expect, it } from '@rstest/core';
import type { FolderFacts } from '../src/folder.ts';
import { swapTargetOf } from '../src/folder.ts';
import { buildReport } from '../src/report.ts';
import { parseEvents } from '../src/events.ts';
import { renderReport } from '../src/render.ts';
import { endLine } from './support/events.ts';

interface Seed {
  readonly at: number;
  readonly state: string;
  readonly model: string;
  readonly issue?: number;
  readonly to?: string;
  readonly outcome?: string;
  readonly tokens?: number;
  readonly causes?: readonly string[];
}

const hour = (at: number): string => String(at).padStart(2, '0');
const runID = (seed: Seed): string => `o/m/w1@20261220T${hour(seed.at)}0000Z`;

function reportOf(seeds: readonly Seed[], bare = false) {
  const text = seeds
    .map((seed) =>
      endLine({
        run: runID(seed),
        at: `2026-12-20T${hour(seed.at)}:30:00.000Z`,
        outcome: seed.outcome ?? 'handed-off',
        extra: { state: seed.state, model: seed.model, tokens: seed.tokens },
      }),
    )
    .join('\n');
  const folders = new Map(
    seeds.map((seed): [string, FolderFacts] => [
      runID(seed),
      {
        orderAt: undefined,
        firstResultAt: undefined,
        acceptedAt: undefined,
        endedAt: undefined,
        state: seed.state,
        model: seed.model,
        issue: seed.issue,
        swapTo: seed.to,
        causes: seed.causes ?? [],
        unreadable: 0,
      },
    ]),
  );
  const parsed = parseEvents(text);
  return buildReport({
    events: parsed.events,
    folders: bare ? new Map() : folders,
    unreadable: parsed.unreadable,
    from: Date.UTC(2026, 11, 20),
    to: Date.UTC(2026, 11, 21),
  });
}

describe('the verdict table of the run report: unit tests generated from this BDD description: Given the ended runs of a window and the facts of their folders, When the report is built, Then each review state and model has one row with its approvals, its changes, the items it closed, its runs with no verdict, its refused rounds and its median tokens (VRD-01), an approval counts as sent back only when a later run of another state moves the same issue back to an author state of that review (VRD-02, VRD-03), a run with no folder or no swap has no verdict (VRD-04), the table is printed and an empty one says none (VRD-05), and the target of the swap is read from the accepted result with no throw on a broken file (VRD-06)', () => {
  it('[VRD-01] the rows are split by state and model, and author states have no row (valid)', () => {
    const refused = 'Your result was refused: effect 1 (comment). Go on:';
    const built = reportOf([
      { at: 1, state: 'plan-review', model: 'sonnet', issue: 1, to: 'red', tokens: 100 },
      { at: 2, state: 'plan-review', model: 'sonnet', issue: 2, to: 'plan', tokens: 300 },
      { at: 3, state: 'plan-review', model: 'opus', issue: 3, outcome: 'completed' },
      {
        at: 4,
        state: 'red-review',
        model: 'opus',
        issue: 4,
        to: 'red',
        causes: [refused, 'You asked for: issue 5.'],
      },
      { at: 5, state: 'red', model: 'sonnet', issue: 5, to: 'red-review' },
    ]);
    const zero = { approved: 0, changes: 0, closed: 0, none: 0, sentBack: 0, refused: 0 };
    expect(built.verdicts).toStrictEqual([
      { ...zero, state: 'plan-review', model: 'opus', runs: 1, closed: 1, tokens: undefined },
      {
        ...zero,
        state: 'plan-review',
        model: 'sonnet',
        runs: 2,
        approved: 1,
        changes: 1,
        tokens: 200,
      },
      {
        ...zero,
        state: 'red-review',
        model: 'opus',
        runs: 1,
        changes: 1,
        refused: 1,
        tokens: undefined,
      },
    ]);
  });

  it('[VRD-02] an approved plan that a later red run moves back to plan is sent back (valid)', () => {
    const built = reportOf([
      { at: 1, state: 'plan-review', model: 'sonnet', issue: 1, to: 'red' },
      { at: 2, state: 'red', model: 'opus', issue: 1, to: 'plan' },
    ]);
    expect(built.verdicts[0]).toMatchObject({ approved: 1, sentBack: 1 });
  });

  it('[VRD-03] an earlier run, another issue, a run that did not hand off and a later review of the same state do not count as sent back (invalid)', () => {
    const built = reportOf([
      { at: 1, state: 'red', model: 'opus', issue: 1, to: 'plan' },
      { at: 2, state: 'plan-review', model: 'sonnet', issue: 1, to: 'red' },
      { at: 3, state: 'red', model: 'opus', issue: 2, to: 'plan' },
      { at: 4, state: 'green', model: 'opus', issue: 1, to: 'plan', outcome: 'failed' },
      { at: 5, state: 'plan-review', model: 'opus', issue: 1, to: 'plan' },
      { at: 6, state: 'red', model: 'opus', issue: 1, to: 'red-review' },
    ]);
    const row = built.verdicts.find((each) => each.model === 'sonnet');
    expect(row).toMatchObject({ approved: 1, sentBack: 0 });
  });

  it('[VRD-04] a blocked run, a hand-off with no swap and a run whose folder is gone have no verdict (exceptional)', () => {
    const seeds: readonly Seed[] = [
      { at: 1, state: 'code-review', model: 'opus', issue: 1, to: 'green', outcome: 'blocked' },
      { at: 2, state: 'code-review', model: 'opus', issue: 2 },
    ];
    expect(reportOf(seeds).verdicts[0]).toMatchObject({ runs: 2, none: 2, approved: 0 });
    expect(reportOf(seeds, true).verdicts[0]).toMatchObject({ runs: 2, none: 2, sentBack: 0 });
  });

  it('[VRD-05] the report prints one line for each row, and none when no review ended (valid, exceptional)', () => {
    const lines = renderReport(
      reportOf([
        { at: 1, state: 'plan-review', model: 'sonnet', issue: 1, to: 'red', tokens: 2_000_000 },
      ]),
    );
    const at = lines.indexOf('Verdicts by review state and model');
    expect(lines[at + 1]).toContain('sent back');
    expect(lines.slice(at).find((line) => line.startsWith('plan-review'))).toContain('sonnet');
    const empty = renderReport(reportOf([]));
    expect(empty[empty.indexOf('Verdicts by review state and model') + 1]).toBe('none');
  });

  it('[VRD-06] the target is the one of the swap effect, and a broken, empty or odd file has none (valid, invalid, exceptional)', () => {
    const swap = { kind: 'swap-state-label', from: 'plan-review', to: 'red' };
    expect(swapTargetOf(JSON.stringify({ effects: [{ kind: 'push' }, swap] }))).toBe('red');
    expect(swapTargetOf(JSON.stringify({ effects: [{ ...swap, to: 5 }] }))).toBeUndefined();
    for (const text of [undefined, '{', '[]', '{}', '{"effects":[1]}', '{"effects":5}']) {
      expect(swapTargetOf(text)).toBeUndefined();
    }
  });
});
