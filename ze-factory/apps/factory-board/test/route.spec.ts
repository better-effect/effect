import { describe, expect, it } from '@rstest/core';
import {
  RUN_SORT_KEYS,
  boardViewOf,
  pullViewOf,
  routeOf,
  runSortSearch,
  runViewOf,
  plainClick,
  searchAfterClick,
  viewRuns,
} from '../src/index.ts';
import type { RunRow, RunSortKey, RunView } from '../src/index.ts';

const NO_VIEW: RunView = { sort: undefined, descending: false, open: '' };

interface Facts {
  readonly offPath: number;
  readonly tokens: number | 'unknown';
  readonly cost: number;
}

function run(key: string, fields: Partial<RunRow>, facts?: Facts): RunRow {
  const url = 'https://github.com/better-effect/effect/issues/1#issuecomment-1';
  return {
    key,
    login: 'valorkin',
    machine: 'mac',
    worker: 'w',
    issue: 1,
    startedAt: 0,
    endedAt: 0,
    model: 'm',
    result: 'works',
    markers: [],
    traces: [],
    ...(facts === undefined
      ? {}
      : { trace: { at: 0, url, outcome: 'completed', ...facts } as const }),
    ...fields,
  };
}

describe('factory board route and run view: unit tests generated from this BDD description: Given the hash and the query of the address and rows of runs, When the route, the board view, the run sort and a click are read, Then the hash gives the tab and the card, and an empty or unknown hash gives the Overview (RTE-01); an unknown name, a name in capitals, an extra part on a tab with no card and a query after the hash give their rule (RTE-02); a hostile card is cleaned to letters, digits, the underscore and the dash (RTE-03); the run view reads runsort, runorder and run, and the sort goes ascending, descending, ascending and keeps the other keys (RTE-04); the runs sort by each key and descending reverses (RTE-05); the board view joins the route, the query, the PR view and the run view (RTE-06); a click on a sort head, a run sort head or a run button gives the next query and an unknown id gives the same query (RTE-07); a click that is not plain, with a meta, ctrl or shift key or with another button, is left to the browser (RTE-08)', () => {
  it('[RTE-01] an empty hash, # and #/ give the Overview, each #/<tab> gives that tab and #/runners/<card> gives the card (valid)', () => {
    for (const hash of ['', '#', '#/']) {
      expect(routeOf(hash)).toStrictEqual({ tab: 'overview', card: '' });
    }
    for (const tab of ['overview', 'runners', 'prs', 'runs', 'events', 'diagnostics'] as const) {
      expect(routeOf(`#/${tab}`)).toStrictEqual({ tab, card: '' });
    }
    expect(routeOf('#/runners/valorkin_mac')).toStrictEqual({
      tab: 'runners',
      card: 'valorkin_mac',
    });
  });

  it('[RTE-02] an unknown name gives the Overview, a name in capitals is unknown, an extra part is ignored on a tab with no card and a query after the hash is ignored (invalid)', () => {
    expect(routeOf('#/x')).toStrictEqual({ tab: 'overview', card: '' });
    expect(routeOf('#/PRS')).toStrictEqual({ tab: 'overview', card: '' });
    expect(routeOf('#/prs/extra')).toStrictEqual({ tab: 'prs', card: '' });
    expect(routeOf('#/runs/a/b')).toStrictEqual({ tab: 'runs', card: '' });
    expect(routeOf('#/prs?stage=a')).toStrictEqual({ tab: 'prs', card: '' });
    expect(routeOf('#/runners/a?x=1')).toStrictEqual({ tab: 'runners', card: 'a' });
    expect(routeOf('prs')).toStrictEqual({ tab: 'overview', card: '' });
  });

  it('[RTE-03] a hostile card is cleaned to letters, digits, the underscore and the dash (exceptional)', () => {
    const route = routeOf('#/runners/"><img x>');
    expect(route.tab).toBe('runners');
    expect(route.card).toMatch(/^[\w-]+$/);
    expect(route.card).not.toContain('<');
    expect(route.card).not.toContain('"');
    expect(routeOf("#/runners/a'b c").card).toBe('a_b_c');
    expect(routeOf('#/runners/').card).toBe('');
  });

  it('[RTE-04] the run view reads runsort, runorder and run, the run sort goes ascending, descending and ascending, keeps the other keys and an unknown key gives the same query (valid and invalid)', () => {
    expect(runViewOf('')).toStrictEqual(NO_VIEW);
    expect(runViewOf('?runsort=worker&runorder=desc&run=abc')).toStrictEqual({
      sort: 'worker',
      descending: true,
      open: 'abc',
    });
    expect(runViewOf('?runsort=bogus&runorder=up')).toStrictEqual(NO_VIEW);
    const first = runSortSearch('?contributor=a&sort=updated&order=desc', 'started');
    expect(first).toBe('?contributor=a&sort=updated&order=desc&runsort=started');
    const second = runSortSearch(first, 'started');
    expect(second).toBe('?contributor=a&sort=updated&order=desc&runsort=started&runorder=desc');
    expect(runSortSearch(second, 'started')).toBe(first);
    expect(runSortSearch(second, 'worker')).toBe(
      '?contributor=a&sort=updated&order=desc&runsort=worker',
    );
    expect(runSortSearch('?a=1', 'bogus')).toBe('?a=1');
    expect(runSortSearch('', '')).toBe('');
    expect(RUN_SORT_KEYS).toHaveLength(10);
  });

  it('[RTE-05] the runs sort by each key, descending reverses, no sort keeps the order of the model and an unknown or missing trace sorts before the numbers (valid)', () => {
    const rows: readonly RunRow[] = [
      run(
        'r1',
        {
          worker: 'b',
          issue: 30,
          model: 'm2',
          stage: 'red',
          result: 'works',
          startedAt: 300,
          endedAt: 500,
        },
        { offPath: 1, tokens: 100, cost: 1 },
      ),
      run(
        'r2',
        {
          worker: 'a',
          issue: 10,
          model: 'm3',
          stage: 'green',
          result: 'failed',
          startedAt: 100,
          endedAt: 700,
        },
        { offPath: 5, tokens: 50, cost: 3 },
      ),
      run('r3', {
        worker: 'c',
        issue: 20,
        model: 'm1',
        stage: 'merge',
        result: 'done',
        startedAt: 200,
        endedAt: 300,
      }),
    ];
    const expected: Readonly<Record<RunSortKey, readonly string[]>> = {
      started: ['r2', 'r3', 'r1'],
      worker: ['r2', 'r1', 'r3'],
      issue: ['r2', 'r3', 'r1'],
      model: ['r3', 'r1', 'r2'],
      stage: ['r2', 'r3', 'r1'],
      result: ['r3', 'r2', 'r1'],
      time: ['r3', 'r1', 'r2'],
      offpath: ['r3', 'r1', 'r2'],
      tokens: ['r3', 'r2', 'r1'],
      cost: ['r3', 'r1', 'r2'],
    };
    const ids = (view: Partial<RunView>, source: readonly RunRow[] = rows): readonly string[] =>
      viewRuns(source, { ...NO_VIEW, ...view }).map((row) => row.key);
    for (const key of RUN_SORT_KEYS) {
      expect(ids({ sort: key }), key).toStrictEqual(expected[key]);
      expect(ids({ sort: key, descending: true }), key).toStrictEqual(expected[key].toReversed());
    }
    expect(ids({})).toStrictEqual(['r1', 'r2', 'r3']);
    expect(viewRuns([], { ...NO_VIEW, sort: 'started' })).toStrictEqual([]);
    const unknown = [
      run('x', {}, { offPath: 0, tokens: 5, cost: 0 }),
      run('y', {}, { offPath: 0, tokens: 'unknown', cost: 0 }),
      run('z', {}),
    ];
    expect(ids({ sort: 'tokens' }, unknown)).toStrictEqual(['y', 'z', 'x']);
  });

  it('[RTE-06] the board view joins the route of the hash, the query, the PR view and the run view (valid)', () => {
    const search = '?contributor=a&sort=pr&stage=green&runsort=worker&run=k1';
    expect(boardViewOf('#/runs', search)).toStrictEqual({
      route: { tab: 'runs', card: '' },
      search,
      pulls: pullViewOf(search),
      runs: runViewOf(search),
    });
    expect(boardViewOf('', '').route).toStrictEqual({ tab: 'overview', card: '' });
  });

  it('[RTE-07] a click on a sort head, a run sort head and a run row or its button (any id inside the row) gives the next query, a second click on a run closes it, another run switches, and an unknown id or a missing run gives the same query (valid and invalid)', () => {
    expect(searchAfterClick('?contributor=a', 'sort-updated', null)).toBe(
      '?contributor=a&sort=updated',
    );
    expect(searchAfterClick('?contributor=a', 'runsort-worker', null)).toBe(
      '?contributor=a&runsort=worker',
    );
    expect(searchAfterClick('', 'run-k1', 'k1')).toBe('?run=k1');
    expect(searchAfterClick('?run=k1', 'run-k1', 'k1')).toBe('');
    expect(searchAfterClick('?run=k1', 'run-k2', 'k2')).toBe('?run=k2');
    expect(searchAfterClick('?run=k1&sort=pr', 'run-k1', 'k1')).toBe('?sort=pr');
    expect(searchAfterClick('?a=1', 'run-k1', null)).toBe('?a=1');
    for (const id of ['sort-bogus', 'runsort-bogus', 'tab-runs', 'stage-green', 'data', '']) {
      expect(searchAfterClick('?a=1', id, null), id).toBe('?a=1');
    }
    expect(searchAfterClick('?a=1', '', 'k1')).toBe('?a=1&run=k1');
    expect(searchAfterClick('?a=1&run=k1', '', 'k1')).toBe('?a=1');
  });

  it('[RTE-08] a click is plain when it comes from the primary button or from no button and has no meta, ctrl or shift key, and each of them or another button makes it not plain (valid, invalid and exceptional)', () => {
    expect(plainClick({})).toBe(true);
    expect(plainClick({ button: 0 })).toBe(true);
    expect(plainClick({ button: 0, metaKey: false, ctrlKey: false, shiftKey: false })).toBe(true);
    expect(plainClick({ metaKey: true })).toBe(false);
    expect(plainClick({ ctrlKey: true })).toBe(false);
    expect(plainClick({ shiftKey: true })).toBe(false);
    expect(plainClick({ button: 1 })).toBe(false);
    expect(plainClick({ button: 2 })).toBe(false);
  });
});
