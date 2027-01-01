import { processIndex } from '../src/airlocks/process-index.ts';
import { fileURLToPath } from 'node:url';
import { boardViewOf } from '../src/view/route.ts';
import { rendered } from './render.ts';
const renderBoard = rendered(renderBoardNode);
const renderDiagnostics = rendered(renderDiagnosticsNode);
const renderOverview = rendered(renderOverviewNode);
const renderTabs = rendered(renderTabsNode);
const limitAdvice = rendered(limitAdviceNode);
const renderRunners = rendered(renderRunnersNode);
const renderRuns = rendered(renderRunsNode);
import { workflow } from '@better-effect/tools-pick/workflows';
import { pressureOf, workRows } from '../src/model/workflow.ts';
import { describe, expect, it } from '@rstest/core';
import { pullViewOf, runViewOf } from '../src/index.ts';
import type {
  BoardEvent,
  FactoryBoardState,
  Finding,
  JobRow,
  PullRow,
  ReadStatus,
  RunRow,
  RunnerCard,
  SlotRow,
  StageRow,
  TabName,
  TotalsRow,
} from '../src/index.ts';
import { dayTime } from '../src/model/texts.ts';
import {
  PULLS_PENDING,
  renderDiagnostics as renderDiagnosticsNode,
} from '../src/view/diagnostics.tsx';
import { elementKey, uniqueKey } from '../src/view/ui.tsx';
import { renderOverview as renderOverviewNode } from '../src/view/overview.tsx';
import { renderBoard as renderBoardNode, renderTabs as renderTabsNode } from '../src/view/page.tsx';
import type { BoardView } from '../src/view/route.ts';
import {
  cardKey,
  limitAdvice as limitAdviceNode,
  renderRunners as renderRunnersNode,
} from '../src/view/runners.tsx';
import { renderRuns as renderRunsNode } from '../src/view/runs.tsx';
import type { RunView } from '../src/view/runs.tsx';
import { BOARD_CSS } from '../src/view/style.ts';

const NOW = Date.parse('2026-12-22T08:00:00Z');
const SECOND_MS = 1000;
const GITHUB = 'https://github.com/better-effect/effect';
const POISON = '<img src=x onerror=alert(1)>';
const SAFE = '&lt;img src=x onerror=alert(1)&gt;';
const TABS = ['overview', 'runners', 'prs', 'runs', 'events', 'diagnostics'] as const;
const ZERO = {
  completed: 0,
  'handed-off': 0,
  blocked: 0,
  paused: 0,
  failed: 0,
  'ownership-lost': 0,
  stopped: 0,
} as const;
const LIVE: ReadStatus = {
  lastOkAt: NOW - 12 * SECOND_MS,
  failure: undefined,
  limit: { remaining: 4711, limit: 5000, resetAt: undefined },
  nextAt: NOW + 18 * SECOND_MS,
  failures: 0,
};

function urlOf(id: number, issue: number): string {
  return `${GITHUB}/issues/${String(issue)}#issuecomment-${String(id)}`;
}

function ms(iso: string): string {
  return String(Date.parse(iso));
}

function slot(status: SlotRow['status'], name: string): SlotRow {
  return { slot: name, agentID: name, harness: 'codex', model: 'gpt-6-luna', status };
}

const CARD_STOPPED: RunnerCard = {
  login: 'valorkin',
  machine: 'mac',
  status: 'STOPPED',
  stop: { reason: 'cap', at: '2026-12-22T06:22:00Z', runs: 3, outcomes: 'none' },
  rows: [],
};
const CARD_OLD: RunnerCard = {
  login: 'viktoriialurie',
  machine: undefined,
  status: 'NO START LINE',
  rows: [slot('WORKS', 'a'), slot('WORKS', 'b'), slot('IDLE', 'c'), slot('EXPIRED', 'd')],
};
const CARD_RUNS: RunnerCard = {
  login: 'bob',
  machine: 'linux',
  status: 'RUNS',
  rows: [slot('WORKS', 'e')],
};
const CARD_LOST: RunnerCard = {
  login: 'carol',
  machine: 'mac',
  status: 'NO STOP LINE',
  rows: [],
};

const JOBS: readonly JobRow[] = [
  { job: 'sweep' },
  { job: 'watch' },
  { job: 'polish' },
  { job: 'heal' },
];

function pull(number: number, stage: string): PullRow {
  return {
    number,
    title: `pull ${String(number)}`,
    url: `${GITHUB}/pull/${String(number)}`,
    author: 'valorkin',
    draft: false,
    issue: number + 1000,
    stage,
    extra: [],
    prLabel: 'ok',
    checks: 'none',
    verdict: 'none',
    updatedAt: '2026-12-22T07:00:00Z',
  };
}

const TOTAL_ROWS: readonly TotalsRow[] = [
  {
    login: 'valorkin',
    machine: 'mac',
    runs: 100,
    outcomes: { ...ZERO, 'handed-off': 80, completed: 4, failed: 10, blocked: 6 },
    offPath: 1,
    tokens: 300_000_000,
    cost: 20.5,
    unknown: 30,
    models: [['gpt-6-luna', 100]],
  },
  {
    login: 'viktoriialurie',
    machine: 'unknown',
    runs: 93,
    outcomes: { ...ZERO, 'handed-off': 75, completed: 2, failed: 8, blocked: 8 },
    offPath: 2,
    tokens: 207_886_968,
    cost: 17.09,
    unknown: 27,
    models: [['gpt-6-luna', 93]],
  },
];

const EVENT: BoardEvent = {
  at: '2026-12-22T07:51:59Z',
  author: 'viktoriialurie',
  worker: 'vl-luna-5',
  kind: 'CLAIM',
  issue: 300,
  fields: 'red · answer-review-findings',
  url: urlOf(200, 300),
};

const CLAIM_EVENT: BoardEvent = {
  at: '2026-12-22T06:00:00Z',
  author: 'valorkin',
  worker: 'valorkin/mac/hd-worker-1',
  kind: 'CLAIM',
  issue: 384,
  fields: 'red · in-red',
  url: urlOf(1, 384),
};

const DONE_KEY = 'valorkin/mac/hd-worker-1@20261222T060000Z';
const RUN_DONE: RunRow = {
  key: DONE_KEY,
  login: 'valorkin',
  machine: 'mac',
  worker: 'valorkin/mac/hd-worker-1',
  issue: 384,
  startedAt: Date.parse('2026-12-22T06:00:00Z'),
  endedAt: Date.parse('2026-12-22T07:31:00Z'),
  model: 'gpt-6-luna',
  stage: 'red',
  step: 'in-red',
  result: 'handed-off',
  trace: {
    at: Date.parse('2026-12-22T07:31:00Z'),
    url: urlOf(3, 384),
    outcome: 'handed-off',
    offPath: 2,
    tokens: 1234,
    cost: 0.5,
  },
  traces: [
    {
      at: Date.parse('2026-12-22T07:31:00Z'),
      url: urlOf(3, 384),
      outcome: 'handed-off',
      offPath: 2,
      tokens: 1234,
      cost: 0.5,
    },
  ],
  markers: [
    CLAIM_EVENT,
    {
      at: '2026-12-22T07:31:00Z',
      author: 'valorkin',
      worker: 'valorkin/mac/hd-worker-1',
      kind: 'TRACE',
      issue: 384,
      fields: 'handed-off · off-path 2 · 1 234 tokens',
      url: urlOf(3, 384),
    },
  ],
};
const RUN_WORKS: RunRow = {
  key: 'valorkin/mac/hd-worker-2@20261222T065000Z',
  login: 'valorkin',
  machine: 'mac',
  worker: 'valorkin/mac/hd-worker-2',
  issue: 385,
  startedAt: Date.parse('2026-12-22T06:50:00Z'),
  endedAt: NOW,
  model: 'grok-4.7',
  stage: 'green',
  result: 'works',
  traces: [],
  markers: [],
};
const RUN_UNKNOWN: RunRow = {
  key: 'vl-luna-5#300',
  login: 'viktoriialurie',
  machine: 'unknown',
  worker: 'vl-luna-5',
  issue: 300,
  startedAt: Date.parse('2026-12-22T07:00:00Z'),
  endedAt: Date.parse('2026-12-22T07:20:00Z'),
  model: 'gpt-6-luna',
  result: 'completed',
  trace: {
    at: Date.parse('2026-12-22T07:20:00Z'),
    url: urlOf(4, 300),
    outcome: 'completed',
    offPath: 0,
    tokens: 'unknown',
    cost: 'unknown',
  },
  traces: [],
  markers: [],
};
const RUNS: readonly RunRow[] = [RUN_DONE, RUN_WORKS, RUN_UNKNOWN];

function finding(rule: Finding['rule'], level: Finding['level'], text: string): Finding {
  return { rule, level, text, url: urlOf(9, 662), at: NOW };
}

const FIRST_FINDING = finding(
  'D-01',
  'HIGH',
  'vl-luna-2 holds #662 with a lease that ended 8 min ago · run 2 h 9 min',
);

const FINDINGS: readonly Finding[] = [
  FIRST_FINDING,
  finding('D-01', 'HIGH', 'vl-luna-5 holds #454 with a lease that ended 7 min ago · run 2 h 6 min'),
  finding('D-04', 'HIGH', '#2170 failed 2 times in 24 hours'),
  finding('D-06', 'MEDIUM', 'nobody holds the job sweep and 4 slots work'),
  finding('D-08', 'MEDIUM', '#1175 waits in code-review for 1 d 1 h and nobody holds it'),
  finding('D-11', 'LOW', '#3024 of #3610 has no stage'),
  finding('D-17', 'LOW', '3 comments are not read'),
];

const STAGES: readonly StageRow[] = [
  { stage: 'merge', open: 1, held: 0, failing: 0, oldest: '2026-12-22T07:57:00Z' },
  { stage: 'code-review', open: 0, held: 0, failing: 0 },
  { stage: 'green', open: 1, held: 1, failing: 1, oldest: '2026-12-22T05:00:00Z' },
  { stage: 'no stage', open: 0, held: 0, failing: 0 },
];

const STATE: FactoryBoardState = {
  head: {
    runnersLive: 1,
    slotsWork: 2,
    slotsIdle: 1,
    slotsExpired: 1,
    openPulls: 2,
    questionsWaiting: 4,
    skipped: 0,
    firstSkippedURL: undefined,
  },
  runners: [CARD_STOPPED, CARD_OLD],
  jobs: JOBS,
  pulls: [pull(3610, 'merge'), pull(3611, 'green')],
  totals: { rows: TOTAL_ROWS, byModel: [['gpt-6-luna', 193]], stops: [] },
  events: [EVENT],
  runs: RUNS,
  findings: FINDINGS,
  stages: STAGES,
  contributors: ['valorkin', 'viktoriialurie'],
};

function viewOf(tab: TabName, search = '', runs: Partial<RunView> = {}): BoardView {
  return {
    route: { tab, card: '' },
    search,
    pulls: pullViewOf(search),
    runs: { ...runViewOf(search), ...runs },
  };
}

function board(state: FactoryBoardState, tab: TabName, search = ''): string {
  return renderBoard(state, LIVE, NOW, viewOf(tab, search));
}

function countOf(html: string, needle: string): number {
  return html.split(needle).length - 1;
}

const HEADINGS: Readonly<Record<(typeof TABS)[number], string>> = {
  overview: '<h2>DIAGNOSTIC FINDINGS (7) ',
  runners: '<h2>RUNNERS</h2>',
  prs: '<h2>OPEN PRS (2)</h2>',
  runs: '<h2>RUNS (3)</h2>',
  events: '<h2>EVENTS (newest 50)</h2>',
  diagnostics: '<h2>FINDINGS (7)</h2>',
};

describe('factory board tabs view: unit tests generated from this BDD description: Given a board state, a route and an input clock, When the tab row and each tab are rendered to HTML text, Then the six tab links have hash addresses, a count where the tab has one and aria-current on the tab of the route only (FBT-01); a finding of the level HIGH gives the Diagnostics link the class and the colour of HIGH, and a state with no finding shows Diagnostics 0 (FBT-02); each route shows only its own part with status at the bottom (FBT-03); the Overview shows the first five finding groups in order as links to Diagnostics, one line for each runner with a link to its card and its slot counts, the jobs line, the stage links and the 24 hours line that counts traces (FBT-04); an Overview with no finding says that nothing needs attention, 4 runners with 9 findings of 9 rules have no table and one line for each shown group, and 9 findings of one rule give one line (FBT-05); the Runs tab shows the totals table after the runs table with the ten cells of each run, the sort heads with the mark and the open button (FBT-06); an open run shows its markers under its own row only (FBT-07); Diagnostics shows one block for each rule with its level, rule, group sentence and what to do once, and a table of its findings with an evidence link each (a group of one shows its own sentence and link), then the table of stages, and says no finding when it is empty (FBT-08); text from GitHub in a run, a finding, a group row, a stage link and a runner is escaped (FBT-09); each runner card has an id built from its login and machine and the key cleaner leaves only safe characters (FBT-10); while no read of the PRs has finished there is no wrong zero: no count on the PRs label, unknown on the Overview, the PRs and the stages views, and one line that the PR findings are not read (FBT-11); the ids of runs and stage links never collide and evidence links have ids (FBT-12); the started cell of a run of another day shows the date and the row carries data-run (FBT-13)', () => {
  it('[FBT-01] the six tab links have the hash addresses, the ids tab-*, the counts PRs 2, Runs 3 and Diagnostics 7, and aria-current on the tab of the route only (valid)', () => {
    const navigation = renderTabs(STATE, { tab: 'runs', card: '' });
    for (const text of [
      'href="#/">Overview',
      'href="#/runners">Runners',
      'href="#/prs">PRs<span class="badge" title="PRs">2</span>',
      'href="#/runs" aria-current="page">Runs<span class="badge" title="Runs">3</span>',
      'href="#/events">Events',
      'href="#/diagnostics">Diagnostics<span class="badge" title="Diagnostics">7</span>',
      'href="#/picker">Picker',
      'href="#/workflows">Workflows',
    ])
      expect(navigation).toContain(text);
    for (const tab of TABS) {
      const html = renderTabs(STATE, { tab, card: '' });
      expect(countOf(html, 'aria-current="page"')).toBe(1);
      expect(html).toMatch(new RegExp(`id="tab-${tab}"[^>]*aria-current="page"`));
    }
  });

  it('[FBT-02] a HIGH finding gives the Diagnostics link the class level-high, a state with only MEDIUM findings has no class, and no finding shows Diagnostics 0 (valid and exceptional)', () => {
    const route = { tab: 'overview', card: '' } as const;
    const medium = { ...STATE, findings: [finding('D-06', 'MEDIUM', 'x')] };
    expect(renderTabs(medium, route)).toContain(
      '<a id="tab-diagnostics" href="#/diagnostics">Diagnostics<span class="badge" title="Diagnostics">1</span></a>',
    );
    expect(renderTabs(medium, route)).not.toContain('level-high');
    const empty = { ...STATE, pulls: [], runs: [], findings: [] };
    const html = renderTabs(empty, route);
    expect(html).toContain(
      '<a id="tab-diagnostics" href="#/diagnostics">Diagnostics<span class="badge" title="Diagnostics">0</span></a>',
    );
    expect(html).toContain('>PRs<span class="badge" title="PRs">0</span></a>');
    expect(html).toContain('>Runs<span class="badge" title="Runs">0</span></a>');
    expect(BOARD_CSS).toContain(
      '#tabs a.level-high { border-color: var(--bad); color: var(--bad); }',
    );
    expect(BOARD_CSS).toContain('.level-high');
    expect(BOARD_CSS).toContain('.level-medium');
    expect(BOARD_CSS).toContain('.level-low');
    expect(BOARD_CSS).toContain('[aria-current="page"]');
    expect(BOARD_CSS).toContain('.markers');
  });

  it('[FBT-03] each route shows only its own part with status at the bottom, and the Overview has no events heading and no PR table (valid)', () => {
    for (const tab of TABS) {
      const html = board(STATE, tab);
      expect(html.lastIndexOf('<div class="head">'), tab).toBeGreaterThan(
        html.indexOf(HEADINGS[tab]),
      );
      expect(html, tab).toContain(HEADINGS[tab]);
      for (const other of TABS.filter((name) => name !== tab)) {
        expect(html, `${tab} has ${other}`).not.toContain(HEADINGS[other]);
      }
    }
    const overview = board(STATE, 'overview');
    expect(overview).not.toContain('<h2>EVENTS');
    expect(overview).not.toContain('<h2>OPEN PRS');
    expect(board(STATE, 'runs')).toContain('<h2>LAST 24 HOURS</h2>');
    expect(board(STATE, 'runners')).toContain('<h2>JOBS</h2>');
  });

  it('[FBT-04] the Overview shows the first five finding groups in order as links to Diagnostics, a line for each runner with its link and slot counts, the jobs line, the stage links that keep the contributor and the traces line (valid)', () => {
    const html = renderOverview(STATE, NOW, '?contributor=valorkin');
    expect(html).toContain(
      '<h2>DIAGNOSTIC FINDINGS (7) <a id="all-findings" href="#/diagnostics">all findings →</a></h2>',
    );
    const group = (rule: string, level: string, text: string): string =>
      `<p class="finding"><span class="level level-${level.toLowerCase()}">${level}</span> <a id="group-${rule}" href="#/diagnostics">${text}</a></p>`;
    const lines = [
      group('D-01', 'HIGH', '2 slots hold an item with a lease that ended'),
      group('D-04', 'HIGH', '#2170 failed 2 times in 24 hours'),
      group('D-06', 'MEDIUM', 'nobody holds the job sweep and 4 slots work'),
      group('D-08', 'MEDIUM', '#1175 waits in code-review for 1 d 1 h and nobody holds it'),
      group('D-11', 'LOW', '#3024 of #3610 has no stage'),
    ];
    const at = lines.map((line) => html.indexOf(line));
    expect(at.every((index) => index >= 0)).toBe(true);
    expect(at.toSorted((a, b) => a - b)).toStrictEqual(at);
    expect(countOf(html, 'class="finding"')).toBe(5);
    expect(html).not.toContain('3 comments are not read');
    expect(html).not.toContain('vl-luna-2 holds');
    expect(html).not.toContain('vl-luna-5 holds');
    expect(html).toContain('<h2>RUNNERS <a id="all-runners" href="#/runners">details →</a></h2>');
    expect(html).toContain(
      '<p class="runner"><a id="runner-valorkin_mac" href="#/runners/valorkin_mac">valorkin / mac</a> <span class="status stopped">STOPPED</span> 06:22 cap · slots 0 work · 0 idle · 0 expired</p>',
    );
    expect(html).toContain(
      '<p class="runner"><a id="runner-viktoriialurie_unknown" href="#/runners/viktoriialurie_unknown">viktoriialurie / machine unknown</a> <span class="status no-start-line">NO START LINE</span> · slots 2 work · 1 idle · 1 expired</p>',
    );
    expect(html).toContain(
      '<p class="line"><span class="label">JOBS</span> sweep nobody · watch nobody · polish nobody · heal nobody</p>',
    );
    expect(html).toContain(
      '<p class="line"><span class="label">OPEN PRS</span> 2: <a id="stage-merge" href="?contributor=valorkin&amp;stage=merge#/prs">merge 1</a> · <a id="stage-green" href="?contributor=valorkin&amp;stage=green#/prs">green 1</a></p>',
    );
    expect(html).not.toContain('code-review 0');
    expect(html).not.toContain('no stage 0');
    expect(html).toContain(
      '<p class="line"><span class="label">24 HOURS</span> 193 traces · 155 handed-off · 6 completed · 14 blocked · 18 failed · 507 886 968 tokens · $37.59 · 57 unknown</p>',
    );
    const held = renderOverview(
      { ...STATE, jobs: [{ job: 'sweep', holder: 'valorkin/mac/hd-sweep' }] },
      NOW,
      '',
    );
    expect(held).toContain('sweep valorkin/mac/hd-sweep');
    expect(held).toContain('href="?stage=merge#/prs"');
  });

  it('[FBT-05] an Overview with no finding says nothing needs attention, and 4 runners with 9 findings of 9 rules give 5 group lines, 4 runner lines and no table, while 9 findings of one rule give one line with the group sentence (exceptional)', () => {
    const calm = renderOverview({ ...STATE, findings: [] }, NOW, '');
    expect(calm).toContain('<h2>DIAGNOSTIC FINDINGS (0) ');
    expect(calm).toContain('nothing needs attention');
    expect(calm).not.toContain('class="finding"');
    const rules: readonly Finding['rule'][] = [
      'D-01',
      'D-02',
      'D-03',
      'D-04',
      'D-05',
      'D-06',
      'D-07',
      'D-08',
      'D-09',
    ];
    const many = rules.map((rule, index) => finding(rule, 'LOW', `finding ${String(index)}`));
    const busy = renderOverview(
      { ...STATE, runners: [CARD_STOPPED, CARD_OLD, CARD_RUNS, CARD_LOST], findings: many },
      NOW,
      '',
    );
    expect(busy).not.toContain('<table');
    expect(countOf(busy, 'class="finding"')).toBe(5);
    expect(countOf(busy, 'class="runner"')).toBe(4);
    expect(busy).toContain('<h2>DIAGNOSTIC FINDINGS (9) ');
    expect(busy).toContain('finding 4</a>');
    expect(busy).not.toContain('finding 5<');
    const same = Array.from({ length: 9 }, (_, index) =>
      finding('D-17', 'LOW', `finding ${String(index)}`),
    );
    const grouped = renderOverview({ ...STATE, findings: same }, NOW, '');
    expect(grouped).toContain('<h2>DIAGNOSTIC FINDINGS (9) ');
    expect(countOf(grouped, 'class="finding"')).toBe(1);
    expect(grouped).toContain('>comments are not read</a>');
    expect(grouped).not.toContain('finding 0');
    const bare = renderOverview(
      {
        ...STATE,
        runners: [],
        totals: { rows: [], byModel: [], stops: [] },
        stages: [],
        pulls: [],
      },
      NOW,
      '',
    );
    expect(bare).toContain('<span class="label">OPEN PRS</span> 0</p>');
    expect(bare).toContain(
      '<span class="label">24 HOURS</span> 0 traces · 0 tokens · $0.00 · 0 unknown</p>',
    );
  });

  it('[FBT-06] the Runs tab shows the totals table after the runs table, the ten cells of each run, the sort heads with the mark on the active head and the run button with its id inside a row that has data-run (valid)', () => {
    const html = board(STATE, 'runs');
    expect(html.indexOf('<h2>LAST 24 HOURS</h2>')).toBeGreaterThan(
      html.indexOf('<h2>RUNS (3)</h2>'),
    );
    expect(html).toContain(
      `<tr data-run="${DONE_KEY}"><td><button type="button" id="run-${uniqueKey(DONE_KEY)}" class="sort">06:00:00</button></td><td>valorkin/mac/hd-worker-1</td><td><a href="${GITHUB}/issues/384" target="_blank" rel="noopener noreferrer">#384</a><a class="item-link" href="?#/journey/384" aria-label="Journey for #384">Journey →</a></td><td>gpt-6-luna</td><td>red · in-red</td><td>handed-off</td><td>1 h 31 min</td><td>2</td><td>1 234</td><td>$0.50</td></tr>`,
    );
    expect(html).toContain(
      `<td>grok-4.7</td><td>green</td><td>works</td><td><span data-since="${ms('2026-12-22T06:50:00Z')}">1 h 10 min</span></td><td>-</td><td>-</td><td>-</td></tr>`,
    );
    expect(html).toContain(
      '<td>-</td><td>completed</td><td>20 min</td><td>0</td><td>unknown</td><td>unknown</td></tr>',
    );
    const heads = renderRuns(RUNS, NOW, { sort: 'worker', descending: true, open: '' });
    expect(heads).toContain(
      '<tr><th><button type="button" id="runsort-started" class="sort">started</button></th><th><button type="button" id="runsort-worker" class="sort">worker ▼</button></th><th><button type="button" id="runsort-issue" class="sort">issue</button></th><th><button type="button" id="runsort-model" class="sort">model</button></th><th><button type="button" id="runsort-stage" class="sort">stage · step</button></th><th><button type="button" id="runsort-result" class="sort">result</button></th><th><button type="button" id="runsort-time" class="sort">time</button></th><th><button type="button" id="runsort-offpath" class="sort">off-path</button></th><th><button type="button" id="runsort-tokens" class="sort">tokens</button></th><th><button type="button" id="runsort-cost" class="sort">cost</button></th></tr>',
    );
    const order = ['vl-luna-5', 'hd-worker-2', 'hd-worker-1'].map((name) => heads.indexOf(name));
    expect(order.toSorted((a, b) => a - b)).toStrictEqual(order);
    expect(renderRuns(RUNS, NOW, { sort: 'cost', descending: false, open: '' })).toContain(
      'class="sort">cost ▲</button>',
    );
    const none = renderRuns([], NOW, { sort: undefined, descending: false, open: '' });
    expect(none).toContain('<h2>RUNS (0)</h2>');
    expect(none).toContain('<tbody></tbody>');
  });

  it('[FBT-07] an open run shows its markers under its own row only, and an unknown open key opens none (valid and invalid)', () => {
    const html = renderRuns(RUNS, NOW, { sort: undefined, descending: false, open: DONE_KEY });
    expect(countOf(html, '<tr class="markers"><td colSpan="10">')).toBe(1);
    expect(html).toContain('<th>time</th><th>kind</th><th>fields</th>');
    const claim = `<tr><td><a href="${urlOf(1, 384)}" target="_blank" rel="noopener noreferrer">06:00:00</a></td><td>CLAIM</td><td>red · in-red</td></tr>`;
    const trace = `<tr><td><a href="${urlOf(3, 384)}" target="_blank" rel="noopener noreferrer">07:31:00</a></td><td>TRACE</td><td>handed-off · off-path 2 · 1 234 tokens</td></tr>`;
    expect(html).toContain(claim);
    expect(html).toContain(trace);
    const [own, markers, next] = [
      html.indexOf(`id="run-${uniqueKey(DONE_KEY)}"`),
      html.indexOf('<tr class="markers">'),
      html.indexOf(`id="run-${uniqueKey(RUN_WORKS.key)}"`),
    ];
    expect(own).toBeLessThan(markers);
    expect(markers).toBeLessThan(next);
    const closed = renderRuns(RUNS, NOW, { sort: undefined, descending: false, open: 'nope' });
    expect(closed).not.toContain('class="markers"');
    const bare = renderRuns(RUNS, NOW, { sort: undefined, descending: false, open: RUN_WORKS.key });
    expect(countOf(bare, 'class="markers"')).toBe(1);
  });

  it('[FBT-08] Diagnostics shows one block for each rule in order: a group of one with its level, rule, sentence, evidence link and advice, a group of many with the group sentence, the advice once and a table of its findings with an evidence link for each; then the table of stages in order; and says no finding when it is empty (valid and exceptional)', () => {
    const html = renderDiagnostics(STATE, NOW);
    expect(html).toContain('<h2>FINDINGS (7)</h2>');
    const todo = 'Look at the machine of the runner. The sweep releases the claim when it runs.';
    expect(html).toContain(
      `<div class="finding"><p><span class="level level-high">HIGH</span> <span class="meta">D-01</span> 2 slots hold an item with a lease that ended</p><p class="meta">${todo}</p><div class="scroll"><table><thead><tr><th>finding</th><th>evidence</th></tr></thead><tbody><tr><td>vl-luna-2 holds #662 with a lease that ended 8 min ago · run 2 h 9 min</td><td><a id="finding-D-01-1" href="${urlOf(9, 662)}" target="_blank" rel="noopener noreferrer">evidence</a></td></tr><tr><td>vl-luna-5 holds #454 with a lease that ended 7 min ago · run 2 h 6 min</td><td><a id="finding-D-01-2" href="${urlOf(9, 662)}" target="_blank" rel="noopener noreferrer">evidence</a></td></tr></tbody></table></div></div>`,
    );
    expect(countOf(html, todo)).toBe(1);
    expect(html).toContain(
      `<div class="finding"><p><span class="level level-high">HIGH</span> <span class="meta">D-04</span> #2170 failed 2 times in 24 hours · <a id="finding-D-04-1" href="${urlOf(9, 662)}" target="_blank" rel="noopener noreferrer">evidence</a></p><p class="meta">Read the TRACE markers of the issue and fix the cause before the next run.</p></div>`,
    );
    expect(html).toContain(
      '<span class="level level-medium">MEDIUM</span> <span class="meta">D-06</span>',
    );
    expect(html).toContain(
      '<span class="level level-low">LOW</span> <span class="meta">D-17</span> 3 comments are not read',
    );
    expect(countOf(html, '<table')).toBe(2);
    const order = ['D-01', 'D-04', 'D-06', 'D-08', 'D-11', 'D-17'].map((rule) =>
      html.indexOf(`<span class="meta">${rule}</span>`),
    );
    expect(order.toSorted((a, b) => a - b)).toStrictEqual(order);
    expect(html).toContain(
      '<p class="meta">Open the first comment that is not read and fix its marker.</p>',
    );
    expect(html).toContain('<h2>STAGES</h2>');
    expect(html).toContain(
      '<tr><th>stage</th><th>open</th><th>held</th><th>failed check</th><th>oldest update</th></tr>',
    );
    expect(html).toContain(
      `<tr><td>merge</td><td>1</td><td>0</td><td>0</td><td><span data-since="${ms('2026-12-22T07:57:00Z')}">3 min</span></td></tr>`,
    );
    expect(html).toContain('<tr><td>code-review</td><td>0</td><td>0</td><td>0</td><td>-</td></tr>');
    expect(html).toContain(
      `<tr><td>green</td><td>1</td><td>1</td><td>1</td><td><span data-since="${ms('2026-12-22T05:00:00Z')}">3 h</span></td></tr>`,
    );
    const stages = ['merge', 'code-review', 'green', 'no stage'].map((name) =>
      html.indexOf(`<tr><td>${name}</td>`),
    );
    expect(stages.toSorted((a, b) => a - b)).toStrictEqual(stages);
    const calm = renderDiagnostics({ ...STATE, findings: [], stages: [] }, NOW);
    expect(calm).toContain('<h2>FINDINGS (0)</h2>');
    expect(calm).toContain('<p>no finding</p>');
    expect(calm).not.toContain('class="finding"');
    const foreign = renderDiagnostics(
      { ...STATE, findings: [{ ...FIRST_FINDING, url: 'https://evil.example/x' }], stages: [] },
      NOW,
    );
    expect(foreign).toContain('<a id="finding-D-01-1" href="#">evidence</a>');
    expect(foreign).not.toContain('evil.example');
  });

  it('[FBT-09] text from GitHub in a worker, model, stage, step, result, marker, finding, group row, stage link and runner comes out escaped (invalid and exceptional)', () => {
    const hostileRun: RunRow = {
      ...RUN_DONE,
      worker: POISON,
      model: POISON,
      stage: POISON,
      step: POISON,
      result: POISON,
      markers: [{ ...CLAIM_EVENT, worker: POISON, fields: POISON }],
    };
    const runs = renderRuns([hostileRun], NOW, {
      sort: undefined,
      descending: false,
      open: DONE_KEY,
    });
    expect(countOf(runs, SAFE)).toBeGreaterThanOrEqual(6);
    expect(runs).not.toContain('<img');
    const hostileFinding = finding('D-17', 'LOW', POISON);
    const diagnostics = renderDiagnostics(
      {
        ...STATE,
        findings: [hostileFinding],
        stages: [{ stage: POISON, open: 1, held: 0, failing: 0 }],
      },
      NOW,
    );
    expect(diagnostics).toContain(SAFE);
    expect(diagnostics).not.toContain('<img');
    const rows = renderDiagnostics(
      { ...STATE, findings: [hostileFinding, hostileFinding], stages: [] },
      NOW,
    );
    expect(countOf(rows, `<td>${SAFE}</td>`)).toBe(2);
    expect(rows).not.toContain('<img');
    const overview = renderOverview(
      {
        ...STATE,
        findings: [hostileFinding],
        runners: [{ ...CARD_OLD, login: POISON }],
        stages: [{ stage: POISON, open: 1, held: 0, failing: 0 }],
        jobs: [{ job: 'sweep', holder: POISON }],
      },
      NOW,
      '',
    );
    expect(countOf(overview, SAFE)).toBeGreaterThanOrEqual(4);
    expect(overview).not.toContain('<img');
    expect(overview).not.toContain('onerror=alert(1)>');
    expect(overview).toMatch(/href="\?stage=[^"<>]*#\/prs"/);
  });

  it('[FBT-10] each runner card has the id card-<key> built from the login and the machine, and the key cleaner leaves only letters, digits, the underscore and the dash (valid and exceptional)', () => {
    const html = renderRunners([CARD_STOPPED, CARD_OLD], NOW);
    expect(html).toContain('<section class="card" id="card-valorkin_mac">');
    expect(html).toContain('<section class="card" id="card-viktoriialurie_unknown">');
    expect(cardKey(CARD_STOPPED)).toBe('valorkin_mac');
    expect(cardKey(CARD_OLD)).toBe('viktoriialurie_unknown');
    expect(cardKey({ ...CARD_RUNS, login: POISON })).toMatch(/^[\w-]+$/);
    expect(elementKey('valorkin/mac@2026')).toBe('valorkin_mac_2026');
    expect(elementKey('a b"c<d')).toBe('a_b_c_d');
    expect(elementKey('ok-name_1')).toBe('ok-name_1');
    expect(elementKey('')).toBe('');
    expect(elementKey(POISON)).toMatch(/^[\w-]+$/);
  });
  it('[FBT-11] while no read of the PRs has finished the PRs tab label has no count, the Overview says open PRs unknown and gives one line that the findings of the PRs are not read, the PRs tab and the stage table say unknown, and a finished read with no PR shows 0 (valid and exceptional)', () => {
    const unread: FactoryBoardState = {
      ...STATE,
      head: { ...STATE.head, openPulls: undefined },
      pulls: [],
      stages: STAGES.map((row) => ({ ...row, open: 0 })),
    };
    const route = { tab: 'overview', card: '' } as const;
    const tabs = renderTabs(unread, route);
    expect(tabs).toContain(
      '<a id="tab-prs" href="#/prs">PRs<span class="badge" title="PRs">…</span></a>',
    );
    expect(tabs).toContain('>Runs<span class="badge" title="Runs">3</span></a>');
    const overview = renderOverview(unread, NOW, '');
    expect(overview).toContain('<span class="label">OPEN PRS</span> unknown</p>');
    expect(overview).not.toContain('id="stage-');
    expect(countOf(overview, PULLS_PENDING)).toBe(1);
    expect(overview.indexOf(PULLS_PENDING)).toBeLessThan(overview.indexOf('class="finding"'));
    const diagnostics = renderDiagnostics(unread, NOW);
    expect(countOf(diagnostics, PULLS_PENDING)).toBe(1);
    expect(diagnostics).toContain('<h2>STAGES</h2><p>unknown</p>');
    expect(diagnostics).not.toContain('<h2>STAGES</h2><div');
    const prs = board(unread, 'prs');
    expect(prs).toContain('<h2>OPEN PRS (unknown)</h2>');
    expect(prs).not.toContain('<table');
    const empty = { ...STATE, head: { ...STATE.head, openPulls: 0 }, pulls: [] };
    expect(renderTabs(empty, route)).toContain('>PRs<span class="badge" title="PRs">0</span></a>');
    expect(renderOverview(empty, NOW, '')).not.toContain(PULLS_PENDING);
    expect(renderDiagnostics(empty, NOW)).not.toContain(PULLS_PENDING);
    expect(board(empty, 'prs')).toContain('<h2>OPEN PRS (0)</h2>');
  });

  it('[FBT-12] the id of a run is built so that two keys never share it, the key of a stage link is built the same way, and each evidence link has the id finding-<rule>-<n> (valid and exceptional)', () => {
    expect(uniqueKey('a/b')).not.toBe(uniqueKey('a_b'));
    expect(uniqueKey('a/b')).toBe('a_2f_b');
    expect(uniqueKey('a_b')).toBe('a_5f_b');
    expect(uniqueKey('ok-name')).toBe('ok-name');
    expect(uniqueKey('')).toBe('');
    expect(uniqueKey(POISON)).toMatch(/^[\w-]+$/);
    expect(uniqueKey('é😀')).toBe('_e9__1f600_');
    const first: RunRow = { ...RUN_WORKS, key: 'a/b' };
    const second: RunRow = { ...RUN_WORKS, key: 'a_b' };
    const html = renderRuns([first, second], NOW, { sort: undefined, descending: false, open: '' });
    expect(html).toContain('id="run-a_2f_b"');
    expect(html).toContain('id="run-a_5f_b"');
    const ids = [...html.matchAll(/ id="(run-[^"]+)"/g)].map((found) => found[1]);
    expect(new Set(ids).size).toBe(2);
    const overview = renderOverview(
      { ...STATE, stages: [{ stage: 'no stage', open: 1, held: 0, failing: 0 }] },
      NOW,
      '',
    );
    expect(overview).toContain('id="stage-no_20_stage"');
    expect(renderDiagnostics(STATE, NOW)).toContain('id="finding-D-01-2"');
  });

  it('[FBT-13] the started cell shows the time for a run of today and the month, day and time for another day in UTC, and the whole row carries data-run for the click (valid and exceptional)', () => {
    const old: RunRow = { ...RUN_DONE, key: 'old', startedAt: Date.parse('2026-12-21T08:20:12Z') };
    const html = renderRuns([old, RUN_DONE], NOW, { sort: undefined, descending: false, open: '' });
    expect(html).toContain('id="run-old" class="sort">12-21 08:20:12</button>');
    expect(html).toContain('class="sort">06:00:00</button>');
    expect(html).toContain('<tr data-run="old">');
    expect(html).toContain(`<tr data-run="${DONE_KEY}">`);
    expect(dayTime(Date.parse('2026-12-22T00:00:00Z'), NOW)).toBe('00:00:00');
    expect(dayTime(Date.parse('2026-12-21T23:59:59Z'), NOW)).toBe('12-21 23:59:59');
    expect(dayTime(Date.parse('2025-12-22T08:00:00Z'), NOW)).toBe('12-22 08:00:00');
    expect(dayTime(Number.NaN, NOW)).toBe('-');
    expect(html).not.toContain('<th data-run');
  });
});

describe('workspace', () => {
  const issue = (number: number, ...labels: string[]) => ({
    number,
    title: '<unsafe>',
    labels,
    blocking: 0,
    blockedBy: 0,
  });
  const catalog = {
    at: NOW,
    order: ['merge', 'plan'],
    priorities: ['priority:P2'],
    routes: { merge: ['<rule>'] },
    issues: [
      issue(4610, 'stage:merge'),
      issue(4611, 'stage:plan'),
      issue(42, 'stage:plan'),
      issue(43, 'kind:tracking', 'stage:plan', 'wait:owner'),
    ],
  };
  it('classifies workflows by routing labels and keeps unknown work separate', () => {
    expect(
      [['process'], ['system-change'], ['stage:decide'], ['stage:plan'], ['epic'], []].map(
        workflow,
      ),
    ).toEqual(['Process', 'System change', 'Decision', 'Delivery', 'Tracking', 'Unclassified']);
  });
  it('keeps a held member visible with the reason it cannot run', () => {
    const issues = [issue(1, 'stage:red', 'wait:batch')];
    const rows = workRows({ ...STATE, pulls: [] }, { ...catalog, issues });
    expect(rows[0]?.reasons).toContain('Waiting for batch');
  });
  it('shows P3 as parked unless it is blocking open work', () => {
    const issues = [issue(1, 'priority:P3'), { ...issue(2, 'priority:P3'), blocking: 1 }];
    const rows = workRows({ ...STATE, pulls: [] }, { ...catalog, issues });
    expect(rows.map((row) => row.reasons)).toEqual([['Parked P3'], []]);
  });
  it('distinguishes author work from reviews waiting on dependencies', () => {
    const issues = ['plan', 'red', 'green', 'plan-review', 'code-review'].map((stage, i) => ({
      ...issue(i, `stage:${stage}`),
      blockedBy: 1,
    }));
    expect(workRows({ ...STATE, pulls: [] }, { ...catalog, issues }).map((r) => r.reasons)).toEqual(
      [[], [], [], ['Dependency'], ['Dependency']],
    );
  });
  it('keeps unstaged hotfixes in workflows and flags only actual blockers', () => {
    const issues = [
      { ...issue(1, 'priority:hotfix'), title: 'fix(core): regression' },
      { ...issue(2, 'stage:plan'), title: 'refactor(cli): cleanup' },
      { ...issue(3, 'process'), mentionsDebt: true },
    ];
    const page = (tab: TabName, search = ''): string =>
      renderBoard({ ...STATE, pulls: [] }, LIVE, NOW, viewOf(tab, search), {
        catalog: { ...catalog, issues },
      });
    const hot = page('workflows', '?kind=Hotfixes');
    const home = page('workflows');
    expect(home).toContain('AI SDLC');
    expect(home).toContain('Live workflows');
    expect(home).not.toContain('<select');
    expect(hot).toContain('All workflows');
    expect(hot).not.toContain('<select');
    expect(hot).toContain('class="map-frame"');
    expect(hot).not.toContain('id="work-flow"');
    for (const kind of ['Hotfixes', 'Bug fixes', 'Refactors', 'Tech debt', 'Features', 'Tooling']) {
      for (const detail of ['Overview', 'Detailed', 'Advanced']) {
        const result = page('workflows', `?${new URLSearchParams({ kind, detail }).toString()}`);
        expect(countOf(result, 'class="map-frame"'), kind + detail).toBe(1);
        expect(result).toContain('aria-label="Workflow detail"');
      }
    }
    expect(home).toContain('Bug fixes <b>1</b>');
    expect(home).toContain('Tech debt <b>1</b>');
    expect(home).toContain('Refactors <b>1</b>');
    expect(hot).toContain('fix(core): regression');
    expect(hot).not.toContain('Hotfix needs a stage');
    expect(hot).not.toContain('refactor(cli)');
    expect(page('attention')).not.toContain('Hotfixes awaiting a stage');
    const emergency = issue(4, 'priority:hotfix');
    const rows = workRows(
      { ...STATE, pulls: [] },
      {
        ...catalog,
        issues: [
          emergency,
          { ...emergency, number: 5, labels: ['priority:hotfix', 'wait:owner'] },
          { ...emergency, number: 6, blockedBy: 1 },
        ],
      },
    );
    expect(rows.map((r) => r.reasons)).toEqual([[], ['Needs answer'], ['Dependency']]);
    const debt = page('workflows', '?kind=Tech+debt&flow=Process');
    expect(debt).toContain('Process requests · 1 item');
    expect(debt).toContain('kind=Tech+debt#/workflows');
    expect(debt).toContain('target="_blank" rel="noopener noreferrer"');
  });
  it('changes the primary workflow diagram and exposes evidence only in Advanced', () => {
    const level = (detail: string) =>
      renderBoard(
        STATE,
        LIVE,
        NOW,
        viewOf('workflows', `?flow=Delivery&node=plan-review&detail=${detail}`),
        { catalog },
      );
    const overview = level('Overview'),
      detailed = level('Detailed'),
      advanced = level('Advanced');
    expect(overview).toContain('Explore this stage');
    expect(overview).not.toContain('Issues updated');
    expect(overview).not.toContain('How do priority and bottlenecks work?');
    expect(overview).not.toContain('class="extras"');
    expect(detailed).toContain('Intake');
    expect(detailed).toContain('node=no+stage');
    expect(overview).not.toContain('Inspect outcome');
    expect(detailed).not.toContain('Inspect outcome');
    expect(detailed).toContain('class="branch-caption"');
    expect(detailed).toContain('Stage instructions');
    expect(detailed).not.toContain('What moves this work forward');
    const guide = renderBoard(
      STATE,
      LIVE,
      NOW,
      boardViewOf('#/how-it-works/workflows', '?flow=Delivery&node=plan-review'),
      { catalog },
    );
    expect(guide).toContain('What moves this work forward');
    expect(guide).toContain('Steps in this stage');
    expect(detailed).toContain('What happens next?');
    expect(detailed).not.toContain('>Detailed<');
    expect(overview).not.toContain('class="rule-evidence"');
    expect(advanced).toContain('class="rule-evidence"');
    expect(advanced).toContain('stage:plan-review');
    expect(advanced).not.toContain('class="graph"');
    const decision = renderBoard(
      STATE,
      LIVE,
      NOW,
      viewOf('workflows', '?flow=Decision&node=decide&detail=Advanced'),
      { catalog },
    );
    expect(decision).toContain('different companies');
    expect(decision).toContain('How the factory recognizes this outcome');
    expect(decision).not.toContain('transition table');
    expect(decision).not.toContain('>Detailed<');
    expect(decision).toContain('Required comment markers');
    expect(decision).not.toContain('class="graph"');
    expect(countOf(decision, 'class="map-frame"')).toBe(1);
    for (const html of [overview, detailed, advanced]) {
      expect(html).toContain('node=plan-review');
      expect(countOf(html, 'class="map-frame"')).toBe(1);
    }
  });
  it('counts unique work and ranks blocked stages above larger queues', () => {
    const rows = workRows(
      {
        ...STATE,
        pulls: [...STATE.pulls, { ...pull(3612, 'merge'), issue: 4610, failedChecks: 2 }],
      },
      catalog,
    );
    expect(rows).toHaveLength(4);
    expect(rows[0]?.pulls).toHaveLength(2);
    expect(pressureOf(rows)).toEqual({ stage: 'merge', flow: 'Delivery', blocked: 1, open: 1 });
    expect(pressureOf(workRows(STATE, catalog))).toEqual({
      stage: 'plan',
      flow: 'Delivery',
      blocked: 0,
      open: 2,
    });
  });
  it('links to human waits and shows the related approval and routing evidence safely', () => {
    const waits = { ...catalog, issues: [issue(12, 'stage:approval'), issue(13, 'wait:owner')] };
    const attention = renderBoard(STATE, LIVE, NOW, viewOf('attention'), { catalog: waits });
    expect(attention).toContain('Waiting for people · 2');
    expect(attention).toContain('&lt;unsafe&gt;');
    const html = renderBoard(STATE, LIVE, NOW, viewOf('workflows', '?node=merge&detail=Advanced'), {
      catalog,
    });
    expect(html).toContain('&lt;rule&gt;');
    expect(html).toContain('queue-a-merge');
    expect(html).toContain('stage:merge');
  });
});

describe('shared picker forecast', () => {
  const issues = ['plan', 'code-review', 'merge', 'red', 'plan'].map((stage, index) => ({
    number: 1001 + index,
    labels: [`stage:${stage}`],
    title: `Issue ${String(index + 1)}`,
    baseRank: [2, 1, 0, 3, 4][index],
    checked: index < 4,
    skip: index === 4 ? 'In progress · alice' : undefined,
    repair: [2, 1, 0, 2, 2][index],
    blocking: 0,
    blockedBy: 0,
  }));
  const catalog = {
    at: NOW,
    order: [],
    verified: true,
    priorities: ['priority:hotfix', 'priority:P2'],
    routes: {},
    issues: [
      ...issues,
      {
        number: 11,
        title: '<hotfix>',
        skip: 'No stage label',
        labels: ['priority:hotfix'],
        blocking: 0,
        blockedBy: 0,
      },
    ],
  };
  const state = {
    ...STATE,
    runners: [],
    pulls: [
      pull(1, 'plan'),
      { ...pull(2, 'code-review'), failedChecks: 1 },
      { ...pull(3, 'merge'), failedChecks: 2, verdict: 'APPROVED' },
      { ...pull(4, 'red'), draft: true, failedChecks: 4 },
      { ...pull(5, 'plan'), heldBy: 'alice' },
    ],
  };
  const page = (search: string): string =>
    renderBoard(state, LIVE, NOW, viewOf('picker', search), { catalog });
  it('explains the worker repair paths and keeps uncertain work out of the queue', () => {
    const overview = page('?help=picker');
    expect(overview).toContain('Verify &amp; repair');
    expect(page('?detail=Advanced')).toContain('A new unblocked hotfix');
    expect(board(STATE, 'director')).toContain('Agent director loop');
    expect(page('')).not.toContain('Inside the picker');
    expect(page('?detail=Advanced&phase=2')).toContain('Restore a missing stage');
    const detailed = page('?detail=Detailed');
    expect(detailed).toContain('Repair missing links');
    expect(detailed).toContain('Recover stale claims');
    expect(detailed).not.toContain('>Detailed<');
    const advanced = page('?detail=Advanced');
    expect(advanced).toContain('reason=lease-expired');
    expect(advanced).toContain('Never infer an issue stage from a PR');
    const focused = page('?detail=Advanced&phase=4&skipped=hide');
    expect(focused).toContain('Show all steps');
    expect(focused).toContain('reason=lease-expired');
    expect(focused).not.toContain('Confirm ownership');
    expect(focused).not.toContain('&lt;hotfix&gt;');
    expect(focused).toContain('PR #3');
  });
  it('works without workers, ignores legacy worker links and ranks completed CI repairs first', () => {
    const html = page('');
    expect(page('?worker=valorkin%2Fmac%2Fhd-worker-1')).toBe(html);
    expect(html).not.toContain('Change worker');
    expect(html).toContain('>Next</b>');
    expect(html).toContain('Fix failing CI');
    expect(html.indexOf('PR #3')).toBeLessThan(html.indexOf('PR #2'));
    expect(html.indexOf('PR #2')).toBeLessThan(html.indexOf('PR #1'));
    expect(html.indexOf('PR #1')).toBeLessThan(html.indexOf('PR #4'));
  });
  it('displays the picker result even when a separate PR snapshot looks different', () => {
    if (!issues[0] || !issues[1]) {
      expect(issues.length).toBeGreaterThan(1);
      return;
    }
    const report = {
      ...catalog,
      issues: [
        {
          ...issues[0],
          checked: true,
          skip: undefined,
          state: 'merge',
          explanation: 'Selected by the picker',
        },
        { ...issues[1], checked: false, skip: undefined },
      ],
    };
    const html = renderBoard(
      { ...state, pulls: [{ ...pull(1, 'merge'), draft: true, heldBy: 'stale holder' }] },
      LIVE,
      NOW,
      viewOf('picker'),
      { catalog: report },
    );
    expect(html).toContain('Expected order · 1');
    expect(html).toContain('Selected by the picker');
    expect(html).toContain('Not checked yet · 1');
    expect(html).not.toContain('stale holder');
  });
  it('explains skipped work and hides it on request without changing the rank', () => {
    const html = page('');
    expect(html).toContain('hotfix · 1 · 1 without a stage');
    expect(html).toContain('In progress · alice');
    expect(html).toContain('&lt;hotfix&gt;');
    const hidden = page('?skipped=hide');
    expect(hidden).not.toContain('alice');
    expect(hidden).not.toContain('&lt;hotfix&gt;');
    expect(hidden).toContain('PR #3');
  });
});

describe('factory board guide', () => {
  it('matches old timer evidence by start id and prefers the measured limit', () => {
    if (!CARD_STOPPED.stop) {
      expect(CARD_STOPPED.stop).toBeDefined();
      return;
    }
    const card = { ...CARD_STOPPED, startID: 'abc' };
    const ws = {
      localTimer: { startId: 'abc', minutes: 60, startedAt: '2026-12-22T02:55:00Z' },
    };
    expect(limitAdvice(card, ws)).toContain('--max-minutes · 207 / 60');
    expect(limitAdvice({ ...card, startID: 'other' }, ws)).not.toContain('207 / 60');
    expect(
      limitAdvice(
        {
          ...card,
          stop: { ...CARD_STOPPED.stop, cap: { flag: 'max-items', current: 5, configured: 5 } },
        },
        ws,
      ),
    ).toContain('--max-items · 5 / 5');
  });
  it('starts the architecture trace at the terminal and branches at the process manager', () => {
    const view = boardViewOf('#/architecture', '');
    expect(renderTabs(STATE, view.route)).toContain('href="#/architecture" aria-current="page"');
    const html = renderBoard(STATE, LIVE, NOW, view);
    expect(html).toContain('pnpm contribute');
    expect(html.indexOf('pnpm contribute')).toBeLessThan(html.indexOf('director-main.ts'));
    expect(html).toContain('Return to step 3');
    for (const text of ['Workers', 'Jobs', 'Detached commands', 'Failed stop', 'director-main.ts'])
      expect(html).toContain(text);
  });

  it('links every operational page to a matching guide and separates live data from help', () => {
    const guide = board(STATE, 'how-it-works');
    expect(guide).not.toContain('Find an issue or PR');
    const sequence = Array.from(
      guide.matchAll(/href="\?#\/how-it-works\/([a-z-]+)"/gu),
      (m) => m[1] ?? '',
    );
    expect(sequence).toHaveLength(20);
    for (const [i, topic] of sequence.entries()) {
      const html = renderBoard(STATE, LIVE, NOW, boardViewOf(`#/how-it-works/${topic}`, ''));
      expect(html).not.toContain('item-number');
      if (i + 1 < sequence.length)
        expect(html).toContain(`rel="next" href="?#/how-it-works/${sequence[i + 1] ?? ''}"`);
      else expect(html).toContain('Back to all guides');
    }
    const tabs = renderTabs(STATE, { tab: 'how-it-works', card: '' });
    expect(tabs).toContain('href="#/how-it-works" aria-current="page">Guides');
    const topics = Array.from(tabs.matchAll(/id="tab-([a-z-]+)"/gu), (m) => m[1] ?? '').filter(
      (t) => t !== 'how-it-works',
    );
    expect(topics).toHaveLength(19);
    for (const topic of topics) {
      const marker = `href="?#/how-it-works/${topic}"`;
      expect(guide).toContain(marker);
      const article = renderBoard(STATE, LIVE, NOW, boardViewOf(`#/how-it-works/${topic}`, ''));
      expect(article).toContain('All guides');
      expect(article).not.toContain('[object Object]');
    }
    const picker = board(STATE, 'how-it-works', '?detail=Advanced&phase=2');
    expect(picker).toContain('MERGE WITHDRAWN');
    expect(picker).toContain('Why a P2 can come before a hotfix');
    expect(board(STATE, 'director')).toContain('Why is work waiting?');
    expect(picker).toContain('detail=Advanced#/how-it-works/picker');
    expect(guide).not.toContain('Expected order ·');
  });
  it('opens the requested diagram without expanding other topics', () => {
    const html = board(STATE, 'how-it-works', '?help=how-it-works&detail=Advanced&phase=2');
    expect(html).toContain('Inside the picker');
    expect(html).not.toContain('Open Claims');
    expect(html).toContain('Restore a missing stage');
    expect(html).not.toContain('Confirm ownership');
    expect(board(STATE, 'picker', '?help=picker&detail=Detailed')).toContain('Inside the picker');
    expect(board(STATE, 'picker', '?help=how-it-works&detail=Advanced')).toContain(
      'Inside the picker',
    );
    expect(board(STATE, 'picker', '?detail=Advanced')).toContain('Inside the picker');
  });
});

describe('interactive delivery journey', () => {
  it('traces worker transitions and recovery through the shared process table', () => {
    const step = (name: string) => board(STATE, 'how-it-works', `?journey=${name}`);
    expect(step('created')).toContain('Report the bug · Reporter');
    expect(step('plan-review')).toContain('journey=green&amp;via=plan-approve-no-red');
    expect(step('red-review')).toContain('journey=red&amp;via=tests-changes');
    expect(step('code-review')).toContain('journey=green&amp;via=code-failed-check');
    expect(step('merge')).toContain('journey=code-review&amp;via=merge-new-head');
    expect(step('merge')).toContain('journey=merged');
    expect(step('merged')).toContain('Merged · GitHub');
    expect(step('green&via=code-failed-check')).toContain(
      'What happened · An automatic check fails',
    );
    expect(step('toString')).toContain('Report the bug · Reporter');
  });
});

it('indexes live AI SDLC tasks, routing conditions and their instructions', () => {
  const index = processIndex(fileURLToPath(new URL('../../../../', import.meta.url)));
  expect(index.kind).toBe('ok');
  if (index.kind !== 'ok') return;
  const docs = index.value;
  expect(docs.every((d) => d.steps.length > 0 && d.steps.every((s) => s.body.length > 0))).toBe(
    true,
  );
  expect(new Set(docs.map((d) => d.category)).size).toBe(5);
  const entry = docs.find((d) => d.file === 'AGENTS.md');
  expect(entry?.steps.flatMap((s) => s.targets)).toContain('ai-sdlc/tasks/work-a-work-order.md');
  expect(docs.find((d) => d.file === 'ai-sdlc/tasks/run-a-sweep.md')?.steps.length).toBeGreaterThan(
    0,
  );
  const triage = docs.find((d) => d.category === 'Task' && d.title === 'Triage the backlog');
  expect(triage?.steps.flatMap((s) => s.targets)).toContain(
    'ai-sdlc/responsibilities/backlog/take-an-issue-into-planning.md',
  );
  expect(entry?.steps.flatMap((s) => s.targets)).toContain(triage?.file);
  expect(
    docs.some(
      (d) =>
        d.category === 'Route' &&
        d.steps.some((s) => s.targets.some((t) => t.includes('/responsibilities/'))),
    ),
  ).toBe(true);
});
it('keeps the workflow directory focused on live work and AI SDLC for old team links', () => {
  for (const search of ['', '?process=team%2Ffeature&gate=gap']) {
    const home = renderBoard(STATE, LIVE, NOW, viewOf('workflows', search));
    expect(home).toContain('Live workflows');
    expect(home).toContain('AI SDLC');
    expect(home).not.toContain('Team operating model');
    expect(home).not.toContain('process=team%2F');
  }
});
