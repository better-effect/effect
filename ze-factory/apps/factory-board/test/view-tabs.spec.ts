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
import { renderDiagnostics } from '../src/view/diagnostics.ts';
import { elementKey } from '../src/view/html.ts';
import { renderOverview } from '../src/view/overview.ts';
import { renderBoard, renderTabs } from '../src/view/page.ts';
import type { BoardView } from '../src/view/route.ts';
import { cardKey, renderRunners } from '../src/view/runners.ts';
import { renderRuns } from '../src/view/runs.ts';
import type { RunView } from '../src/view/runs.ts';
import { BOARD_CSS } from '../src/view/style.ts';

const NOW = Date.parse('2026-12-22T08:00:00Z');
const SECOND_MS = 1000;
const GITHUB = 'https://github.com/better-effect/effect';
const POISON = '<img src=x onerror=alert(1)>';
const SAFE = '&lt;img src=x onerror=alert(1)&gt;';
const TABS: readonly TabName[] = ['overview', 'runners', 'prs', 'runs', 'events', 'diagnostics'];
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

const HEADINGS: Readonly<Record<TabName, string>> = {
  overview: '<h2>NEEDS ATTENTION (7) ',
  runners: '<h2>RUNNERS</h2>',
  prs: '<h2>OPEN PRS (2)</h2>',
  runs: '<h2>RUNS (3)</h2>',
  events: '<h2>EVENTS (newest 50)</h2>',
  diagnostics: '<h2>FINDINGS (7)</h2>',
};

describe('factory board tabs view: unit tests generated from this BDD description: Given a board state, a route and an input clock, When the tab row and each tab are rendered to HTML text, Then the six tab links have hash addresses, a count where the tab has one and aria-current on the tab of the route only (FBT-01); a finding of the level HIGH gives the Diagnostics link the class of HIGH, and a state with no finding shows Diagnostics 0 (FBT-02); each route shows only its own part with the head on top (FBT-03); the Overview shows the first five findings in order, a link to Diagnostics, one line for each runner with a link to its card and its slot counts, the jobs line, the stage links and the 24 hours line (FBT-04); an Overview with no finding says that nothing needs attention, and 4 runners with 9 findings have no table and one line for each shown item (FBT-05); the Runs tab shows the totals table before the runs table with the ten cells of each run, the sort heads with the mark and the open button (FBT-06); an open run shows its markers under its own row only (FBT-07); Diagnostics shows each finding with its level, rule, sentence, evidence link and what to do, then the table of stages, and says no finding when it is empty (FBT-08); text from GitHub in a run, a finding, a stage link and a runner is escaped (FBT-09); each runner card has an id built from its login and machine and the key cleaner leaves only safe characters (FBT-10)', () => {
  it('[FBT-01] the six tab links have the hash addresses, the ids tab-*, the counts PRs 2, Runs 3 and Diagnostics 7, and aria-current on the tab of the route only (valid)', () => {
    expect(renderTabs(STATE, { tab: 'runs', card: '' })).toBe(
      '<a id="tab-overview" href="#/">Overview</a><a id="tab-runners" href="#/runners">Runners</a><a id="tab-prs" href="#/prs">PRs 2</a><a id="tab-runs" href="#/runs" aria-current="page">Runs 3</a><a id="tab-events" href="#/events">Events</a><a id="tab-diagnostics" class="level-high" href="#/diagnostics">Diagnostics 7</a>',
    );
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
      '<a id="tab-diagnostics" href="#/diagnostics">Diagnostics 1</a>',
    );
    expect(renderTabs(medium, route)).not.toContain('level-high');
    const empty = { ...STATE, pulls: [], runs: [], findings: [] };
    const html = renderTabs(empty, route);
    expect(html).toContain('<a id="tab-diagnostics" href="#/diagnostics">Diagnostics 0</a>');
    expect(html).toContain('>PRs 0</a>');
    expect(html).toContain('>Runs 0</a>');
    expect(BOARD_CSS).toContain('.level-high');
    expect(BOARD_CSS).toContain('.level-medium');
    expect(BOARD_CSS).toContain('.level-low');
    expect(BOARD_CSS).toContain('[aria-current="page"]');
    expect(BOARD_CSS).toContain('.markers');
  });

  it('[FBT-03] each route shows only its own part with the head on top, and the Overview has no events heading and no PR table (valid)', () => {
    for (const tab of TABS) {
      const html = board(STATE, tab);
      expect(html.startsWith('<div class="head">'), tab).toBe(true);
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

  it('[FBT-04] the Overview shows the first five findings in order, the link to Diagnostics, a line for each runner with its link and slot counts, the jobs line, the stage links that keep the contributor and the 24 hours line (valid)', () => {
    const html = renderOverview(STATE, NOW, '?contributor=valorkin');
    expect(html).toContain(
      '<h2>NEEDS ATTENTION (7) <a id="all-findings" href="#/diagnostics">all findings →</a></h2>',
    );
    const lines = FINDINGS.slice(0, 5).map(
      (item) =>
        `<p class="finding"><span class="level level-${item.level.toLowerCase()}">${item.level}</span> ${item.text}</p>`,
    );
    const at = lines.map((line) => html.indexOf(line));
    expect(at.every((index) => index >= 0)).toBe(true);
    expect(at.toSorted((a, b) => a - b)).toStrictEqual(at);
    expect(html).not.toContain('3 comments are not read');
    expect(html).not.toContain('has no stage');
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
      '<p class="line"><span class="label">24 HOURS</span> 193 runs · 155 handed-off · 6 completed · 14 blocked · 18 failed · 507 886 968 tokens · $37.59 · 57 unknown</p>',
    );
    const held = renderOverview(
      { ...STATE, jobs: [{ job: 'sweep', holder: 'valorkin/mac/hd-sweep' }] },
      NOW,
      '',
    );
    expect(held).toContain('sweep valorkin/mac/hd-sweep');
    expect(held).toContain('href="?stage=merge#/prs"');
  });

  it('[FBT-05] an Overview with no finding says nothing needs attention, and 4 runners with 9 findings give 5 finding lines, 4 runner lines and no table (exceptional)', () => {
    const calm = renderOverview({ ...STATE, findings: [] }, NOW, '');
    expect(calm).toContain('<h2>NEEDS ATTENTION (0) ');
    expect(calm).toContain('nothing needs attention');
    expect(calm).not.toContain('class="finding"');
    const many = Array.from({ length: 9 }, (_, index) =>
      finding('D-17', 'LOW', `finding ${String(index)}`),
    );
    const busy = renderOverview(
      { ...STATE, runners: [CARD_STOPPED, CARD_OLD, CARD_RUNS, CARD_LOST], findings: many },
      NOW,
      '',
    );
    expect(busy).not.toContain('<table');
    expect(countOf(busy, 'class="finding"')).toBe(5);
    expect(countOf(busy, 'class="runner"')).toBe(4);
    expect(busy).toContain('<h2>NEEDS ATTENTION (9) ');
    expect(busy).toContain('finding 4<');
    expect(busy).not.toContain('finding 5<');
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
      '<span class="label">24 HOURS</span> 0 runs · 0 tokens · $0.00 · 0 unknown</p>',
    );
  });

  it('[FBT-06] the Runs tab shows the totals table before the runs table, the ten cells of each run, the sort heads with the mark on the active head and the run button with its id and data-run (valid)', () => {
    const html = board(STATE, 'runs');
    expect(html.indexOf('<h2>LAST 24 HOURS</h2>')).toBeLessThan(html.indexOf('<h2>RUNS (3)</h2>'));
    expect(html).toContain(
      `<tr><td><button type="button" id="run-valorkin_mac_hd-worker-1_20261222T060000Z" data-run="${DONE_KEY}" class="sort">06:00:00</button></td><td>valorkin/mac/hd-worker-1</td><td><a href="${GITHUB}/issues/384">#384</a></td><td>gpt-6-luna</td><td>red · in-red</td><td>handed-off</td><td>1 h 31 min</td><td>2</td><td>1 234</td><td>$0.50</td></tr>`,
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
    expect(countOf(html, '<tr class="markers"><td colspan="10">')).toBe(1);
    expect(html).toContain('<th>time</th><th>kind</th><th>fields</th>');
    const claim = `<tr><td><a href="${urlOf(1, 384)}">06:00:00</a></td><td>CLAIM</td><td>red · in-red</td></tr>`;
    const trace = `<tr><td><a href="${urlOf(3, 384)}">07:31:00</a></td><td>TRACE</td><td>handed-off · off-path 2 · 1 234 tokens</td></tr>`;
    expect(html).toContain(claim);
    expect(html).toContain(trace);
    const [own, markers, next] = [
      html.indexOf('id="run-valorkin_mac_hd-worker-1_20261222T060000Z"'),
      html.indexOf('<tr class="markers">'),
      html.indexOf('id="run-valorkin_mac_hd-worker-2_20261222T065000Z"'),
    ];
    expect(own).toBeLessThan(markers);
    expect(markers).toBeLessThan(next);
    const closed = renderRuns(RUNS, NOW, { sort: undefined, descending: false, open: 'nope' });
    expect(closed).not.toContain('class="markers"');
    const bare = renderRuns(RUNS, NOW, { sort: undefined, descending: false, open: RUN_WORKS.key });
    expect(countOf(bare, 'class="markers"')).toBe(1);
  });

  it('[FBT-08] Diagnostics shows the level word and class, the rule, the sentence, the evidence link and what to do, then the table of stages in order, and says no finding when it is empty (valid and exceptional)', () => {
    const html = renderDiagnostics(FINDINGS, STAGES, NOW);
    expect(html).toContain('<h2>FINDINGS (7)</h2>');
    expect(html).toContain(
      `<div class="finding"><p><span class="level level-high">HIGH</span> <span class="meta">D-01</span> vl-luna-2 holds #662 with a lease that ended 8 min ago · run 2 h 9 min · <a href="${urlOf(9, 662)}">evidence</a></p><p class="meta">Look at the machine of the runner. The sweep releases the claim when it runs.</p></div>`,
    );
    expect(html).toContain(
      '<span class="level level-medium">MEDIUM</span> <span class="meta">D-06</span>',
    );
    expect(html).toContain(
      '<span class="level level-low">LOW</span> <span class="meta">D-17</span>',
    );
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
    const order = ['merge', 'code-review', 'green', 'no stage'].map((name) =>
      html.indexOf(`<tr><td>${name}</td>`),
    );
    expect(order.toSorted((a, b) => a - b)).toStrictEqual(order);
    const calm = renderDiagnostics([], [], NOW);
    expect(calm).toContain('<h2>FINDINGS (0)</h2>');
    expect(calm).toContain('<p>no finding</p>');
    expect(calm).not.toContain('class="finding"');
    const foreign = renderDiagnostics(
      [{ ...FIRST_FINDING, url: 'https://evil.example/x' }],
      [],
      NOW,
    );
    expect(foreign).toContain('<a href="#">evidence</a>');
    expect(foreign).not.toContain('evil.example');
  });

  it('[FBT-09] text from GitHub in a worker, model, stage, step, result, marker, finding, stage link and runner comes out escaped (invalid and exceptional)', () => {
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
      [hostileFinding],
      [{ stage: POISON, open: 1, held: 0, failing: 0 }],
      NOW,
    );
    expect(diagnostics).toContain(SAFE);
    expect(diagnostics).not.toContain('<img');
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
});
