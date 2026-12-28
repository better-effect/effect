import { describe, expect, it } from '@rstest/core';
import { bounceCauseOf, movesBack, OTHER_CAUSE } from '../src/bounces.ts';
import { parseEvents } from '../src/events.ts';
import { acceptedFactsOf } from '../src/folder.ts';
import type { FolderFacts } from '../src/folder.ts';
import { renderReport } from '../src/render.ts';
import { buildReport } from '../src/report.ts';
import { endLine } from './support/events.ts';

interface Seed {
  readonly state: string;
  readonly to?: string;
  readonly row?: string;
  readonly summary?: string;
  readonly outcome?: string;
}

const runID = (at: number): string => `o/m/w1@20261220T0${String(at)}0000Z`;

function reportOf(seeds: readonly Seed[], bare = false) {
  const lines = seeds.map((seed, at) =>
    endLine({
      run: runID(at),
      at: `2026-12-20T0${String(at)}:30:00.000Z`,
      outcome: seed.outcome ?? 'handed-off',
      extra: { state: seed.state },
    }),
  );
  const folders = new Map(
    seeds.map((seed, at): [string, FolderFacts] => [
      runID(at),
      {
        orderAt: undefined,
        firstResultAt: undefined,
        acceptedAt: undefined,
        endedAt: undefined,
        state: seed.state,
        model: undefined,
        issue: at,
        swapTo: seed.to,
        swapRow: seed.row,
        summary: seed.summary,
        causes: [],
        unreadable: 0,
      },
    ]),
  );
  const parsed = parseEvents(lines.join('\n'));
  return buildReport({
    events: parsed.events,
    folders: bare ? new Map() : folders,
    unreadable: parsed.unreadable,
    from: Date.UTC(2026, 11, 20),
    to: Date.UTC(2026, 11, 21),
  });
}

describe('the moves back of the run report: unit tests generated from this BDD description: Given the accepted results of a window, When the report is built, Then each move to an earlier stage counts once under its row and the cause that its summary names (BNC-01, BNC-02), a move forward, an end with no hand-off and a run with no folder do not count (BNC-03), a move with no row or no summary still counts (BNC-04), the table shows counts and never the summary (BNC-05), and the facts of a broken accepted file are empty (BNC-06)', () => {
  it('[BNC-01] the same row and cause are one line, and the largest count is first (valid)', () => {
    const plan = { state: 'plan-review', to: 'plan', row: 'plan-changes' };
    const { bounces } = reportOf([
      { state: 'green', to: 'red', row: 'green-dispute', summary: 'The test conflicts with main.' },
      { ...plan, summary: 'Stale base, one finding.' },
      { ...plan, summary: 'Stale base, one finding.' },
      { ...plan, summary: 'The design is wrong.' },
    ]);
    expect(bounces).toStrictEqual([
      { ...plan, cause: 'stale plan base', count: 2 },
      { state: 'green', to: 'red', row: 'green-dispute', cause: 'conflict with main', count: 1 },
      { ...plan, cause: OTHER_CAUSE, count: 1 },
    ]);
  });

  it('[BNC-02] the words of the summary give the cause, and a failed check with no known word is a failed CI check (valid)', () => {
    const causes = [
      ['red-to-plan', '[ZNS-02] refuses the file'],
      ['tests-changes', 'The branch conflicts with main'],
      ['plan-changes', 'main moved since the plan'],
      ['green-plan-gap', 'api-report wants a doc block'],
      ['code-failed-check', 'The job is red'],
      ['code-changes', 'The job is red'],
    ].map(([row = '', summary = '']) => bounceCauseOf(row, summary));
    expect(causes).toStrictEqual([
      'new file in a closed folder',
      'conflict with main',
      'stale plan base',
      'lint or API gate of a listed file',
      'failed CI check',
      OTHER_CAUSE,
    ]);
  });

  it('[BNC-03] a move forward, an unknown stage, another outcome and a run with no folder do not count (invalid)', () => {
    expect(movesBack('red', 'green')).toBe(false);
    expect(movesBack('red', 'red')).toBe(false);
    expect(movesBack('nope', 'plan')).toBe(false);
    expect(movesBack('red', 'nope')).toBe(false);
    const back = { state: 'red', to: 'plan', row: 'red-to-plan' };
    expect(reportOf([{ ...back, outcome: 'failed' }, { state: 'red' }]).bounces).toStrictEqual([]);
    expect(reportOf([back], true).bounces).toStrictEqual([]);
  });

  it('[BNC-04] a move back with no row and no summary counts as other findings (exceptional)', () => {
    expect(reportOf([{ state: 'merge', to: 'green' }]).bounces).toStrictEqual([
      { state: 'merge', to: 'green', row: 'no row', cause: OTHER_CAUSE, count: 1 },
    ]);
  });

  it('[BNC-05] the report prints the table with no text of the summary, and none when nothing moved back (valid)', () => {
    const seed = { state: 'red', to: 'plan', row: 'red-to-plan', summary: 'secret words' };
    const text = renderReport(reportOf([seed])).join('\n');
    expect(text).toMatch(/Moves back by cause\nfrom .*moves\n.*red-to-plan/u);
    expect(text).not.toContain('secret words');
    expect(renderReport(reportOf([])).join('\n')).toContain('Moves back by cause\nnone');
  });

  it('[BNC-06] an accepted file that is missing, broken or has fields of a wrong kind gives no facts (exceptional)', () => {
    const wrong = { effects: [{ kind: 'swap-state-label', to: 1, row: 2 }], summary: 3 };
    for (const text of [undefined, '{', '[]', '{"effects":3}', JSON.stringify(wrong)]) {
      expect(acceptedFactsOf(text)).toStrictEqual({});
    }
  });
});
