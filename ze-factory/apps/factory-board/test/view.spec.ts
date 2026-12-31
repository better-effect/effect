import { rendered } from './render.ts';
import { shell, renderOptions, markup as escapeHTML } from './render.ts';
import { boardViewOf } from '../src/view/route.ts';
import { pageHTML } from '../src/view/document.ts';
function renderShell() {
  return shell({
    all: STATE,
    state: STATE,
    chosen: '',
    view: boardViewOf('#/prs', ''),
    scoped: true,
    ws: {},
    time: NOW,
    status: LIVE,
  });
}
const link = rendered(linkNode);
const table = rendered(tableNode);
const renderBoard = rendered(renderBoardNode);
const renderFailure = rendered(renderFailureNode);
const renderJobs = rendered(renderJobsNode);
const renderPulls = rendered(renderPullsNode);
import { describe, expect, it } from '@rstest/core';
import { factoryBoardState, pullViewOf, runViewOf } from '../src/index.ts';
import type {
  BoardComment,
  BoardEvent,
  FactoryBoardState,
  JobRow,
  PullRow,
  PullView,
  ReadStatus,
  RunnerCard,
  SlotRow,
  TabName,
  TotalsRow,
} from '../src/index.ts';
import {
  ageText,
  countdownText,
  digits,
  durationText,
  link as linkNode,
  table as tableNode,
} from '../src/view/ui.tsx';
import {
  renderBoard as renderBoardNode,
  renderFailure as renderFailureNode,
} from '../src/view/page.tsx';
import { BOARD_CSS } from '../src/view/style.ts';
import {
  renderJobs as renderJobsNode,
  renderPulls as renderPullsNode,
} from '../src/view/tables.tsx';

const NOW = Date.parse('2026-12-21T18:52:00Z');
const SECOND_MS = 1000;
const GITHUB = 'https://github.com/better-effect/effect';
const START_AT = '2026-12-21T15:25:53Z';
const START_ID = 'valorkin/mac@20261221T152551Z';
const ZERO = {
  completed: 0,
  'handed-off': 0,
  blocked: 0,
  paused: 0,
  failed: 0,
  'ownership-lost': 0,
  stopped: 0,
} as const;

function urlOf(id: number, issue: number): string {
  return `${GITHUB}/issues/${String(issue)}#issuecomment-${String(id)}`;
}

function issueURL(issue: number): string {
  return `${GITHUB}/issues/${String(issue)}`;
}

function clipped(text: string): string {
  return `<span class="clip" title="${text}">${text}</span>`;
}

function ms(iso: string): string {
  return String(Date.parse(iso));
}

const ROW_WORKS: SlotRow = {
  slot: 'hd-worker-1',
  agentID: 'valorkin/mac/hd-worker-1',
  harness: 'codex',
  model: 'gpt-6-luna',
  status: 'WORKS',
  issue: 384,
  title: 'feat(lint): the rule x',
  stage: 'red',
  step: 'in-red',
  head: '7bf2a9e',
  leaseUntil: '2026-12-21T19:21:48Z',
  runStartedAt: Date.parse('2026-12-21T17:32:53Z'),
  markerURL: urlOf(100, 384),
};
const ROW_IDLE: SlotRow = {
  slot: 'hd-worker-2',
  agentID: 'valorkin/mac/hd-worker-2',
  harness: 'codex',
  model: 'gpt-6-luna',
  status: 'IDLE',
  issue: 3060,
  title: 'chore(sync): the sync pack',
  outcome: 'handed-off',
  lastAt: '2026-12-21T18:24:55Z',
  markerURL: urlOf(101, 3060),
};
const ROW_IDLE_BARE: SlotRow = {
  slot: 'hd-worker-8',
  agentID: 'valorkin/mac/hd-worker-8',
  harness: 'codex',
  model: 'gpt-6-luna',
  status: 'IDLE',
  issue: 3061,
  outcome: 'completed',
  markerURL: urlOf(103, 3061),
};
const ROW_NO_RUN: SlotRow = {
  slot: 'hd-worker-3',
  agentID: 'valorkin/mac/hd-worker-3',
  harness: 'codex',
  model: 'gpt-6-luna',
  status: 'IDLE',
  note: 'no run yet',
};
const ROW_EXPIRED: SlotRow = {
  slot: 'hd-worker-4',
  agentID: 'valorkin/mac/hd-worker-4',
  harness: 'grok',
  model: 'grok-4.7',
  status: 'EXPIRED',
  issue: 3060,
  title: 'chore(sync): the sync pack',
  stage: 'red-review',
  step: 'review-tests',
  leaseUntil: '2026-12-21T18:47:48Z',
  runStartedAt: Date.parse('2026-12-21T17:28:00Z'),
  markerURL: urlOf(102, 3060),
};
const ROW_JOB: SlotRow = {
  slot: 'hd-sweep',
  agentID: 'valorkin/mac/hd-sweep',
  harness: 'claude',
  model: 'claude-opus-5-5',
  status: 'JOB',
  note: 'sweep',
  leaseUntil: '2026-12-21T19:13:03Z',
  runStartedAt: Date.parse('2026-12-21T18:45:00Z'),
  markerURL: urlOf(150, 3050),
};
const ROW_NOT_STARTED: SlotRow = {
  slot: 'hd-worker-5',
  agentID: 'valorkin/mac/hd-worker-5',
  harness: 'codex',
  model: 'gpt-6-luna',
  status: 'NOT STARTED',
};
const ROW_LEFT: SlotRow = {
  ...ROW_WORKS,
  slot: 'hd-worker-6',
  agentID: 'valorkin/mac/hd-worker-6',
  status: 'EXPIRED',
  note: 'claim left at stop',
};
const ROW_STOPPED: SlotRow = {
  slot: 'hd-worker-7',
  agentID: 'dave/mac/hd-worker-7',
  harness: 'codex',
  model: 'gpt-6-luna',
  status: 'STOPPED',
};

const CARD_RUNS: RunnerCard = {
  login: 'valorkin',
  machine: 'mac',
  status: 'RUNS',
  startID: START_ID,
  prefix: 'hd',
  startedAt: START_AT,
  rows: [ROW_WORKS, ROW_IDLE, ROW_NO_RUN, ROW_EXPIRED, ROW_JOB, ROW_NOT_STARTED, ROW_LEFT],
};
const CARD_OLD: RunnerCard = {
  login: 'viktoriialurie',
  machine: undefined,
  status: 'NO START LINE',
  rows: [{ ...ROW_WORKS, slot: 'vl-luna-1', agentID: 'vl-luna-1', harness: 'unknown' }],
};
const CARD_LOST: RunnerCard = {
  login: 'bob',
  machine: 'linux',
  status: 'NO STOP LINE',
  startID: 'bob/linux@20261221T181500Z',
  prefix: 'hd',
  startedAt: '2026-12-21T18:15:00Z',
  lastSign: '2026-12-21T18:20:00Z',
  rows: [],
};
const CARD_STOPPED: RunnerCard = {
  login: 'dave',
  machine: 'mac',
  status: 'STOPPED',
  startID: 'dave/mac@20261221T160000Z',
  prefix: 'hd',
  startedAt: '2026-12-21T16:00:00Z',
  stop: { reason: 'cap', at: '2026-12-21T18:40:00Z', runs: 50, outcomes: 'handed-off:40,failed:5' },
  rows: [ROW_STOPPED],
};

const JOBS: readonly JobRow[] = [
  {
    job: 'sweep',
    holder: 'valorkin/mac/hd-sweep',
    model: 'claude-opus-5-5',
    vendor: 'anthropic',
    leaseUntil: '2026-12-21T19:13:03Z',
    run: 'valorkin/mac/hd-sweep@20261221T184500Z',
    url: urlOf(150, 3050),
  },
  { job: 'watch' },
  { job: 'polish', lastLease: '2026-12-21T14:00:00Z', url: urlOf(151, 3050) },
  { job: 'heal' },
];

const PULL_ONE: PullRow = {
  number: 3610,
  title: 'chore(sync): the sync pack',
  url: `${GITHUB}/pull/3610`,
  author: 'valorkin',
  draft: false,
  issue: 3024,
  stage: 'green',
  extra: [],
  prLabel: 'missing',
  checks: '12/12 ok',
  verdict: 'APPROVED round 2',
  heldBy: 'valorkin/mac/hd-worker-1',
  updatedAt: '2026-12-21T18:48:00Z',
};

const PULL_TWO: PullRow = {
  number: 1175,
  title: 'docs(wire): Wiring API page',
  url: `${GITHUB}/pull/1175`,
  author: 'viktoriialurie',
  draft: true,
  issue: 1175,
  stage: 'code-review',
  extra: ['wait:owner'],
  prLabel: 'differs',
  checks: '1 failed',
  verdict: 'none',
  updatedAt: '2026-12-21T15:52:00Z',
};

const PULL_NO_ISSUE: PullRow = {
  number: 77,
  title: 'a PR with no issue',
  url: `${GITHUB}/pull/77`,
  author: 'carol',
  draft: false,
  stage: 'no stage',
  extra: [],
  prLabel: 'missing',
  checks: 'none',
  verdict: 'none',
  updatedAt: '2026-12-21T18:48:00Z',
};

const PULLS: readonly PullRow[] = [PULL_ONE, PULL_TWO];

const TOTAL_ROWS: readonly TotalsRow[] = [
  {
    login: 'valorkin',
    machine: 'mac',
    runs: 55,
    outcomes: { ...ZERO, 'handed-off': 43, blocked: 3, failed: 9 },
    offPath: 7,
    tokens: 61_204_118,
    cost: 0,
    unknown: 0,
    models: [['gpt-6-luna', 55]],
  },
  {
    login: 'viktoriialurie',
    machine: 'unknown',
    runs: 38,
    outcomes: { ...ZERO, 'handed-off': 31, completed: 2, blocked: 1, failed: 2, paused: 2 },
    offPath: 19,
    tokens: 0,
    cost: 0,
    unknown: 38,
    models: [['gpt-6-luna', 38]],
  },
];

const EVENTS: readonly BoardEvent[] = [
  {
    at: '2026-12-21T18:51:59Z',
    author: 'viktoriialurie',
    worker: 'vl-luna-5',
    kind: 'CLAIM',
    issue: 300,
    fields: 'red · answer-review-findings',
    url: urlOf(200, 300),
  },
];

const STATE: FactoryBoardState = {
  head: {
    runnersLive: 2,
    slotsWork: 7,
    slotsIdle: 3,
    slotsExpired: 1,
    openPulls: 39,
    questionsWaiting: 4,
    skipped: 3,
    firstSkippedURL: urlOf(7, 384),
  },
  runners: [CARD_RUNS, CARD_OLD, CARD_LOST, CARD_STOPPED],
  jobs: JOBS,
  pulls: PULLS,
  totals: {
    rows: TOTAL_ROWS,
    byModel: [
      ['gpt-6-luna', 81],
      ['grok-4.7', 12],
    ],
    stops: [
      {
        runner: 'valorkin/mac',
        reasons: [
          ['drain', 3],
          ['cap', 1],
        ],
      },
    ],
  },
  events: EVENTS,
  runs: [],
  findings: [],
  stages: [],
  contributors: ['alice', 'valorkin'],
};

const EMPTY_STATE: FactoryBoardState = {
  head: {
    runnersLive: 0,
    slotsWork: 0,
    slotsIdle: 0,
    slotsExpired: 0,
    openPulls: 0,
    questionsWaiting: undefined,
    skipped: 0,
    firstSkippedURL: undefined,
  },
  runners: [],
  jobs: [],
  pulls: [],
  totals: { rows: [], byModel: [], stops: [] },
  events: [],
  runs: [],
  findings: [],
  stages: [],
  contributors: [],
};

const LIVE: ReadStatus = {
  lastOkAt: NOW - 12 * SECOND_MS,
  failure: undefined,
  limit: { remaining: 4711, limit: 5000, resetAt: undefined },
  nextAt: NOW + 18 * SECOND_MS,
  failures: 0,
};

const TABS: readonly TabName[] = ['overview', 'runners', 'prs', 'runs', 'events', 'diagnostics'];

function board(
  state: FactoryBoardState = STATE,
  status: ReadStatus = LIVE,
  view: PullView = pullViewOf(''),
): string {
  return TABS.map((tab) =>
    renderBoard(state, status, NOW, {
      route: { tab, card: '' },
      search: '',
      pulls: view,
      runs: runViewOf(''),
    }),
  ).join('');
}

function sortHead(key: string, label: string, mark = ''): string {
  return `<th><button type="button" id="sort-${key}" class="sort">${label}${mark}</button></th>`;
}

describe('factory board view: unit tests generated from this BDD description: Given a board state, the status of the last read and an input clock, When the board is rendered to HTML text, Then the head shows LIVE with the age of the read, the countdown, the limit and the counts (FBV-01); STALE and ERROR show the cause in one line (FBV-02); the runner cards show the status word and class, the links, the lease countdown and the run time (FBV-03); the jobs, PR, totals and events tables show their cells (FBV-04); the shell has the three lists and no token form and no forget button (FBV-05); text from GitHub is escaped and a link outside GitHub becomes # (FBV-06); the page has the content security policy that allows only its own address, the style sheet and the module script (FBV-07); the countdown, age, duration and number texts are exact (FBV-08); every text field of the runners, rows, pulls, totals and events is escaped one by one (FBV-09); a negative countdown with hours, a lease of a day or more, an invalid date, a next read in the past and a link outside GitHub are exact (FBV-10); a long title is clipped with the full title in an escaped attribute, and the failure page shows an escaped message (FBV-11); an IDLE row shows the time of its last run and no time when it has none (FBV-12); the run and the last lease of a job link to the lease comment, a link outside GitHub becomes # and a job with no url is plain text (FBV-13); the PR table shows the sortable heads, the active mark, only the rows of the view and an escaped value (FBV-14); the events show the token count with the thousands separator of the page (FBV-15); every tab of the route is rendered by the same board function and the shell holds the tab row and the span of the PR lists (FBV-05)', () => {
  it('[FBV-01] the LIVE head shows the status word, the age of the read, the countdown to the next read, the limit, the counts, the link to the first comment that was not read and the contributor, stage and author lists, and no cause line (valid)', () => {
    const html = board();
    expect(renderShell()).toContain('<h1>ze-factory · better-effect/effect</h1>');
    expect(html).toContain('<span class="status live">LIVE</span>');
    expect(html).toContain(
      `read <span data-since="${String(NOW - 12 * SECOND_MS)}">12 s</span> ago`,
    );
    expect(html).toContain(`next in <span data-next="${String(NOW + 18 * SECOND_MS)}">0:18</span>`);
    expect(html).toContain('limit 4 711 / 5 000');
    expect(html).toContain('runners 2 live');
    expect(html).toContain('slots 7 work, 3 idle, 1 expired');
    expect(html).toContain('open PRs 39');
    expect(html).toContain('questions waiting 4');
    expect(html).toContain(
      `<a href="${urlOf(7, 384)}" target="_blank" rel="noopener noreferrer">3 comments not read</a>`,
    );
    expect(renderOptions(['alice', 'valorkin'])).toBe(
      '<option value="">all</option><option value="alice">alice</option><option value="valorkin">valorkin</option>',
    );
    expect(renderShell()).toContain('<select id="contributor"><option');
    expect(renderShell()).toContain('<select id="stage"><option');
    expect(renderShell()).toContain('<select id="author"><option');
    expect(renderShell()).toContain('PR stage');
    expect(renderShell()).toContain('PR author');
    expect(renderShell()).toContain('Times in UTC');
    expect(renderShell()).toContain('<div id="data"');
    expect(html).not.toContain('class="cause"');
    const one = board({ ...STATE, head: { ...STATE.head, skipped: 1 } });
    expect(one).toContain(
      `<a href="${urlOf(7, 384)}" target="_blank" rel="noopener noreferrer">1 comment not read</a>`,
    );
    const bare = board(EMPTY_STATE, { ...LIVE, limit: undefined });
    expect(bare).toContain('open PRs 0');
    expect(bare).toContain('questions waiting unknown');
    const unread = board({ ...STATE, head: { ...STATE.head, openPulls: undefined } });
    expect(unread).toContain('open PRs unknown');
    expect(unread).not.toContain('open PRs 0');
    expect(bare).not.toContain('not read');
    expect(bare).not.toContain('/ 5 000');
  });

  it('[FBV-02] STALE and ERROR show their status word and the cause in one line for each failure kind, a failure inside 90 seconds keeps LIVE with its cause, and a cause from GitHub is escaped (invalid and exceptional)', () => {
    const failed = (status: Partial<ReadStatus>, state: FactoryBoardState = EMPTY_STATE): string =>
      board(state, { ...LIVE, ...status });
    const stale = failed({ lastOkAt: NOW - 120 * SECOND_MS, failure: { kind: 'token' } });
    expect(stale).toContain('<span class="status stale">STALE</span>');
    expect(stale).toContain('<p class="cause">401 the token of gh is refused</p>');
    expect(stale).toContain(
      `read <span data-since="${String(NOW - 120 * SECOND_MS)}">2 min</span> ago`,
    );
    const error = failed({
      lastOkAt: undefined,
      nextAt: undefined,
      limit: undefined,
      failure: { kind: 'network', message: 'connect ECONNRESET' },
    });
    expect(error).toContain('<span class="status error">ERROR</span>');
    expect(error).toContain('<p class="cause">network: connect ECONNRESET</p>');
    expect(error).not.toContain('data-since');
    expect(error).not.toContain('data-until');
    const limited = failed({
      failure: { kind: 'limit', status: 403, resetAt: Date.parse('2026-12-21T19:00:00Z') },
    });
    expect(limited).toContain('<span class="status live">LIVE</span>');
    expect(limited).toContain('<p class="cause">403 limit, reset at 19:00</p>');
    expect(failed({ failure: { kind: 'limit', status: 429, resetAt: undefined } })).toContain(
      '<p class="cause">429 limit</p>',
    );
    expect(failed({ failure: { kind: 'http', status: 500 } })).toContain(
      '<p class="cause">http 500</p>',
    );
    expect(failed({ failure: { kind: 'answer', message: 'bad shape' } })).toContain(
      '<p class="cause">answer: bad shape</p>',
    );
    const hostile = failed({
      failure: { kind: 'network', message: '<script>alert(1)</script>' },
    });
    expect(hostile).toContain(
      '<p class="cause">network: &lt;script&gt;alert(1)&lt;/script&gt;</p>',
    );
    expect(hostile).not.toContain('<script>alert(1)');
  });

  it('[FBV-03] the runner cards show the title, the status word with its class, the meta line, and one row for each slot with the item link, the lease countdown and the run time link, for each status of a runner and of a slot (valid)', () => {
    const html = board();
    expect(html).toContain('<h2>RUNNERS</h2>');
    expect(html).toContain('<h3>valorkin / mac <span class="status runs">RUNS</span></h3>');
    expect(html).toContain(
      `since <span data-since="${ms(START_AT)}">3 h 26 min</span> · prefix hd · start ${START_ID}`,
    );
    expect(html).toContain(
      '<tr><th>slot</th><th>harness</th><th>model</th><th>status</th><th>item</th><th>stage</th><th>step</th><th>head</th><th>lease left</th><th>run time</th></tr>',
    );
    expect(html).toContain(
      `<tr><td>hd-worker-1</td><td>codex</td><td>gpt-6-luna</td><td><span class="status works">WORKS</span></td><td><a href="${issueURL(384)}" target="_blank" rel="noopener noreferrer">#384</a><a class="item-link" href="?#/journey/384" aria-label="Journey for #384">Journey →</a> ${clipped('feat(lint): the rule x')}</td><td>red</td><td>in-red</td><td>7bf2a9e</td><td><span data-until="${ms('2026-12-21T19:21:48Z')}">29:48</span></td><td><a href="${urlOf(100, 384)}" target="_blank" rel="noopener noreferrer"><span data-since="${ms('2026-12-21T17:32:53Z')}">1 h 19 min</span></a></td></tr>`,
    );
    expect(html).toContain(
      `<tr><td>hd-worker-2</td><td>codex</td><td>gpt-6-luna</td><td><span class="status idle">IDLE</span></td><td>last <a href="${issueURL(3060)}" target="_blank" rel="noopener noreferrer">#3060</a><a class="item-link" href="?#/journey/3060" aria-label="Journey for #3060">Journey →</a> handed-off 18:24</td><td>-</td><td>-</td><td>-</td><td>-</td><td>-</td></tr>`,
    );
    expect(html).toContain(
      '<td><span class="status idle">IDLE</span></td><td>no run yet</td><td>-</td>',
    );
    expect(html).toContain(
      `<td><span class="status expired">EXPIRED</span></td><td><a href="${issueURL(3060)}" target="_blank" rel="noopener noreferrer">#3060</a><a class="item-link" href="?#/journey/3060" aria-label="Journey for #3060">Journey →</a> ${clipped('chore(sync): the sync pack')}</td><td>red-review</td><td>review-tests</td><td>-</td><td><span data-until="${ms('2026-12-21T18:47:48Z')}">-4:12</span></td>`,
    );
    expect(html).toContain('<td><span class="status job">JOB</span></td><td>job sweep</td>');
    expect(html).toContain(
      '<td><span class="status not-started">NOT STARTED</span></td><td>-</td><td>-</td>',
    );
    expect(html).toContain(`${clipped('feat(lint): the rule x')} · claim left at stop</td>`);
    expect(html).toContain('<td><span class="status stopped">STOPPED</span></td><td>-</td>');
    expect(html).toContain(
      '<h3>viktoriialurie / machine unknown <span class="status no-start-line">NO START LINE</span></h3>',
    );
    expect(html).toContain('old worker id');
    expect(html).toContain('<td>vl-luna-1</td><td>unknown</td>');
    expect(html).toContain(
      '<h3>bob / linux <span class="status no-stop-line">NO STOP LINE</span></h3>',
    );
    expect(html).toContain(
      `crashed or lost: last sign <span data-since="${ms('2026-12-21T18:20:00Z')}">32 min</span> ago`,
    );
    expect(html).toContain('<h3>dave / mac <span class="status stopped">STOPPED</span></h3>');
    expect(html).toContain(
      'stopped at 18:40: reason cap, runs 50, outcomes handed-off:40,failed:5',
    );
  });

  it('[FBV-04] the jobs, PR, totals and events tables show their headers and cells, with nobody for a job with no holder, no issue and no stage words, the draft mark, the extra words, dashes for unknown tokens and cost, and the by-model and stop lines (valid and exceptional)', () => {
    const html = board();
    expect(html).toContain('<h2>JOBS</h2>');
    expect(html).toContain(
      '<tr><th>job</th><th>holder</th><th>model</th><th>vendor</th><th>lease left</th><th>run</th></tr>',
    );
    expect(html).toContain(
      `<tr><td>sweep</td><td>valorkin/mac/hd-sweep</td><td>claude-opus-5-5</td><td>anthropic</td><td><span data-until="${ms('2026-12-21T19:13:03Z')}">21:03</span></td><td><a href="${urlOf(150, 3050)}" target="_blank" rel="noopener noreferrer">valorkin/mac/hd-sweep@20261221T184500Z</a></td></tr>`,
    );
    expect(html).toContain(
      '<tr><td>watch</td><td>nobody</td><td>-</td><td>-</td><td>-</td><td>-</td></tr>',
    );
    expect(html).toContain(
      `<tr><td>polish</td><td>nobody</td><td>-</td><td>-</td><td>-</td><td><a href="${urlOf(151, 3050)}" target="_blank" rel="noopener noreferrer">last lease 14:00</a></td></tr>`,
    );
    expect(html).toContain('<h2>OPEN PRS (2)</h2>');
    expect(html).toContain(
      `<tr>${sortHead('pr', 'PR')}${sortHead('title', 'title')}${sortHead('author', 'author')}${sortHead('issue', 'issue')}${sortHead('stage', 'stage')}${sortHead('label', 'PR label')}${sortHead('checks', 'checks')}${sortHead('verdict', 'verdict')}${sortHead('held', 'held by')}${sortHead('updated', 'updated')}</tr>`,
    );
    expect(html).toContain(
      `<tr><td><a href="${GITHUB}/pull/3610" target="_blank" rel="noopener noreferrer">#3610</a><a class="item-link" href="?#/journey/3610" aria-label="Journey for #3610">Journey →</a></td><td>${clipped('chore(sync): the sync pack')}</td><td>valorkin</td><td><a href="${issueURL(3024)}" target="_blank" rel="noopener noreferrer">#3024</a><a class="item-link" href="?#/journey/3024" aria-label="Journey for #3024">Journey →</a></td><td>green</td><td>missing</td><td>12/12 ok</td><td>APPROVED round 2</td><td>valorkin/mac/hd-worker-1</td><td><span data-since="${ms('2026-12-21T18:48:00Z')}">4 min</span></td></tr>`,
    );
    expect(html).toContain(
      `<tr><td><a href="${GITHUB}/pull/1175" target="_blank" rel="noopener noreferrer">#1175</a><a class="item-link" href="?#/journey/1175" aria-label="Journey for #1175">Journey →</a></td><td>${clipped('docs(wire): Wiring API page')} <span class="draft">draft</span></td><td>viktoriialurie</td><td><a href="${issueURL(1175)}" target="_blank" rel="noopener noreferrer">#1175</a><a class="item-link" href="?#/journey/1175" aria-label="Journey for #1175">Journey →</a></td><td>code-review wait:owner</td><td>differs</td><td>1 failed</td><td>none</td><td>nobody</td><td><span data-since="${ms('2026-12-21T15:52:00Z')}">3 h</span></td></tr>`,
    );
    expect(board({ ...EMPTY_STATE, pulls: [PULL_NO_ISSUE] })).toContain(
      `<td>carol</td><td>no issue</td><td>no stage</td><td>missing</td><td>none</td><td>none</td><td>nobody</td>`,
    );
    expect(html).toContain('<h2>LAST 24 HOURS</h2>');
    expect(html).toContain(
      '<tr><th>contributor / machine</th><th>traces</th><th>handed-off</th><th>completed</th><th>blocked</th><th>failed</th><th>paused</th><th>ownership-lost</th><th>stopped</th><th>off-path</th><th>tokens</th><th>cost</th><th>unknown</th></tr>',
    );
    expect(html).toContain(
      '<tr><td>valorkin / mac</td><td>55</td><td>43</td><td>0</td><td>3</td><td>9</td><td>0</td><td>0</td><td>0</td><td>7</td><td>61 204 118</td><td>$0.00</td><td>0</td></tr>',
    );
    expect(html).toContain(
      '<tr><td>viktoriialurie / unknown</td><td>38</td><td>31</td><td>2</td><td>1</td><td>2</td><td>2</td><td>0</td><td>0</td><td>19</td><td>-</td><td>-</td><td>38</td></tr>',
    );
    expect(html).toContain('<p>by model: gpt-6-luna 81 traces · grok-4.7 12 traces</p>');
    expect(html).toContain('<p>stops valorkin/mac: drain 3 · cap 1</p>');
    expect(html).toContain('<h2>EVENTS (newest 50)</h2>');
    expect(html).toContain(
      '<tr><th>time</th><th>author</th><th>worker</th><th>kind</th><th>issue</th><th>fields</th></tr>',
    );
    expect(html).toContain(
      `<tr><td><a href="${urlOf(200, 300)}" target="_blank" rel="noopener noreferrer">18:51:59</a></td><td>viktoriialurie</td><td>vl-luna-5</td><td>CLAIM</td><td><a href="${issueURL(300)}" target="_blank" rel="noopener noreferrer">#300</a><a class="item-link" href="?#/journey/300" aria-label="Journey for #300">Journey →</a></td><td>red · answer-review-findings</td></tr>`,
    );
    const empty = board(EMPTY_STATE);
    expect(empty).toContain('<h2>OPEN PRS (0)</h2>');
    expect(empty).not.toContain('by model:');
    expect(empty).not.toContain('stops ');
  });

  it('[FBV-05] the shell has the contributor, stage and author lists with their labels and the UTC note, and it has no form, no password field, no forget token button and no advice for a token, and the board and the page have none either (valid)', () => {
    const html = renderShell();
    expect(html).toContain('<label>Contributor <select id="contributor"><option');
    expect(html).toContain('<label>PR stage <select id="stage"><option');
    expect(html).toContain('<label>PR author <select id="author"><option');
    expect(html).toContain('<span class="meta">Times in UTC</span>');
    expect(html).toContain('<nav id="tabs"><div>');
    expect(html).toContain('<span id="pr-lists"><label>PR stage');
    expect(html.indexOf('<nav id="tabs">')).toBeLessThan(html.indexOf('<div id="data"'));
    expect(html.indexOf('<select id="contributor">')).toBeLessThan(html.indexOf('id="pr-lists"'));
    for (const gone of ['<form', 'password', 'forget token', 'forget-token', 'fine-grained']) {
      expect(html).not.toContain(gone);
      expect(board()).not.toContain(gone);
      expect(pageHTML()).not.toContain(gone);
    }
  });

  it('[FBV-06] a title with an img tag, a quote in a field and a hostile cause come out escaped, and a comment link that is not on GitHub becomes # (invalid and exceptional)', () => {
    const hostile: FactoryBoardState = {
      ...EMPTY_STATE,
      runners: [
        {
          ...CARD_RUNS,
          rows: [
            {
              ...ROW_WORKS,
              model: 'gpt"6',
              title: '<img src=x onerror=alert(1)>',
              markerURL: 'https://evil.example/steal',
            },
            { ...ROW_EXPIRED, markerURL: 'javascript:alert(1)' },
          ],
        },
      ],
      pulls: [{ ...PULL_ONE, title: '<img src=x onerror=alert(1)>' }],
      contributors: ['a"b'],
    };
    const html = board(hostile);
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).not.toContain('<img');
    expect(html).toContain('gpt&quot;6');
    expect(html).not.toContain('gpt"6');
    expect(renderOptions(['a"b'])).toContain('<option value="a&quot;b">a&quot;b</option>');
    expect(html).toContain('<td><a href="#"><span data-since=');
    expect(html).not.toContain('evil.example');
    expect(html).not.toContain('javascript:');
  });

  it('[FBV-07] the page holds the charset, the content security policy with img-src data: as its only image source, the empty icon link so that the browser asks for no favicon, the style sheet link, the board root and the module script with no inline style, and the style sheet has a dark scheme, a scrolling table and a class for each status (valid)', () => {
    const html = pageHTML();
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('<meta charset="utf-8">');
    expect(html).toContain(
      `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; connect-src 'self'; script-src 'self'; style-src 'self'; img-src data:; form-action 'none'; base-uri 'none'">`,
    );
    expect(html).toContain('<link rel="icon" href="data:,">');
    expect(html).toContain('<link rel="stylesheet" href="board.css">');
    expect(html).toContain('<main id="board"></main>');
    expect(html).toContain('<script type="module" src="board.js"></script>');
    expect(html).not.toContain(' style=');
    expect(html).not.toContain('api.github.com');
    expect(BOARD_CSS).toMatch(/\.sort \{[^}]*background: none/);
    expect(BOARD_CSS).toMatch(/\.sort \{[^}]*cursor: pointer/);
    expect(BOARD_CSS).toContain('@media (prefers-color-scheme: dark)');
    expect(BOARD_CSS).toContain('.scroll { overflow-x: auto; }');
    for (const name of [
      'live',
      'stale',
      'error',
      'runs',
      'no-stop-line',
      'stopped',
      'no-start-line',
      'works',
      'expired',
      'idle',
      'not-started',
      'job',
    ]) {
      expect(BOARD_CSS).toContain(`.status.${name}`);
    }
  });

  it('[FBV-08] the html helpers escape, link only to GitHub, build a table, and give exact texts for durations, countdowns, ages and numbers with space groups (valid, invalid and exceptional)', () => {
    expect(escapeHTML('<a href="x">&\'')).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&#x27;');
    expect(escapeHTML('plain')).toBe('plain');
    expect(link(`${GITHUB}/issues/1`, 'a<b')).toBe(
      `<a href="${GITHUB}/issues/1" target="_blank" rel="noopener noreferrer">a&lt;b</a>`,
    );
    expect(link('https://evil.example/x', 't')).toBe('<a href="#">t</a>');
    expect(link('javascript:alert(1)', 't')).toBe('<a href="#">t</a>');
    expect(link('https://github.com.evil.example/x', 't')).toBe('<a href="#">t</a>');
    expect(link('https://github.com/x"onclick="y', 't')).toBe(
      '<a href="https://github.com/x&quot;onclick=&quot;y" target="_blank" rel="noopener noreferrer">t</a>',
    );
    expect(table(['a', 'b'], [['1', '<b>2</b>']])).toBe(
      '<div class="scroll"><table><thead><tr><th>a</th><th>b</th></tr></thead><tbody><tr><td>1</td><td>&lt;b&gt;2&lt;/b&gt;</td></tr></tbody></table></div>',
    );
    expect(table(['a'], [])).toBe(
      '<div class="scroll"><table><thead><tr><th>a</th></tr></thead><tbody></tbody></table></div>',
    );
    const durations: readonly (readonly [number, string])[] = [
      [0, '0 s'],
      [12_000, '12 s'],
      [59_999, '59 s'],
      [60_000, '1 min'],
      [3_599_999, '59 min'],
      [3_600_000, '1 h'],
      [12_420_000, '3 h 27 min'],
      [86_399_999, '23 h 59 min'],
      [86_400_000, '1 d'],
      [90_000_000, '1 d 1 h'],
      [-5000, '0 s'],
    ];
    for (const [duration, text] of durations) {
      expect(durationText(duration)).toBe(text);
    }
    const countdowns: readonly (readonly [number, string])[] = [
      [NOW + 1_788_000, '29:48'],
      [NOW - 252_000, '-4:12'],
      [NOW, '0:00'],
      [NOW + 3_725_000, '1:02:05'],
      [NOW - 500, '0:00'],
      [NOW + 5000, '0:05'],
      [NOW + 59_999, '0:59'],
    ];
    for (const [until, text] of countdowns) {
      expect(countdownText(until, NOW)).toBe(text);
    }
    expect(ageText(NOW - 12_000, NOW)).toBe('12 s');
    expect(ageText(NOW + 5000, NOW)).toBe('0 s');
    expect(ageText(NOW - 12_420_000, NOW)).toBe('3 h 27 min');
    expect(digits(61_204_118)).toBe('61 204 118');
    expect(digits(4711)).toBe('4 711');
    expect(digits(999)).toBe('999');
    expect(digits(0)).toBe('0');
    expect(digits(1_000_000)).toBe('1 000 000');
  });

  it('[FBV-09] each text field of a runner, a slot row, a pull request, the totals and an event comes out escaped when it holds markup, field by field (invalid and exceptional)', () => {
    const poison = '<img src=x onerror=alert(1)>';
    const withRow = (row: Partial<SlotRow>): FactoryBoardState => ({
      ...EMPTY_STATE,
      runners: [{ ...CARD_RUNS, rows: [{ ...ROW_WORKS, ...row }] }],
    });
    const withCard = (card: Partial<RunnerCard>): FactoryBoardState => ({
      ...EMPTY_STATE,
      runners: [{ ...CARD_RUNS, ...card }],
    });
    const withPull = (pull: Partial<PullRow>): FactoryBoardState => ({
      ...EMPTY_STATE,
      pulls: [{ ...PULL_ONE, ...pull }],
    });
    const eventOf = (change: Partial<BoardEvent>): FactoryBoardState => ({
      ...EMPTY_STATE,
      events: [
        {
          at: '2026-12-21T18:51:59Z',
          author: 'a',
          worker: 'w',
          kind: 'CLAIM',
          issue: 1,
          fields: 'f',
          url: urlOf(1, 1),
          ...change,
        },
      ],
    });
    const totalOf = (login: string): TotalsRow => ({
      login,
      machine: 'm',
      runs: 1,
      outcomes: ZERO,
      offPath: 0,
      tokens: 1,
      cost: 0,
      unknown: 0,
      models: [['m', 1]],
    });
    const stop = (reason: string, outcomes: string): NonNullable<RunnerCard['stop']> => ({
      reason,
      at: '2026-12-21T18:40:00Z',
      runs: 1,
      outcomes,
    });
    const cases: readonly (readonly [string, FactoryBoardState])[] = [
      ['login', withCard({ login: poison })],
      ['machine', withCard({ machine: poison })],
      ['start id', withCard({ startID: poison })],
      ['prefix', withCard({ prefix: poison })],
      ['stop reason', withCard({ stop: stop(poison, 'x') })],
      ['stop outcomes', withCard({ stop: stop('x', poison) })],
      ['slot', withRow({ slot: poison })],
      ['harness', withRow({ harness: poison })],
      ['model', withRow({ model: poison })],
      ['stage', withRow({ stage: poison })],
      ['step', withRow({ step: poison })],
      ['head', withRow({ head: poison })],
      ['note', withRow({ note: poison })],
      ['outcome', withRow({ outcome: poison })],
      ['job note', withRow({ status: 'JOB', note: poison })],
      ['pull author', withPull({ author: poison })],
      ['pull stage', withPull({ stage: poison })],
      ['pull extra', withPull({ extra: [poison] })],
      ['pull checks', withPull({ checks: poison })],
      ['pull verdict', withPull({ verdict: poison })],
      ['pull held by', withPull({ heldBy: poison })],
      ['job holder', { ...EMPTY_STATE, jobs: [{ job: 'sweep', holder: poison, run: poison }] }],
      [
        'totals row',
        { ...EMPTY_STATE, totals: { rows: [totalOf(poison)], byModel: [], stops: [] } },
      ],
      [
        'by model and stops',
        {
          ...EMPTY_STATE,
          totals: {
            rows: [],
            byModel: [[poison, 1]],
            stops: [{ runner: poison, reasons: [[poison, 1]] }],
          },
        },
      ],
      ['event author', eventOf({ author: poison })],
      ['event worker', eventOf({ worker: poison })],
      ['event fields', eventOf({ fields: poison })],
    ];
    for (const [name, state] of cases) {
      const html = board(state);
      expect(html, name).toContain('&lt;img src=x onerror=alert(1)&gt;');
      expect(html, name).not.toContain('<img');
    }
  });

  it('[FBV-10] a negative countdown with hours, a lease of a day or more, an invalid date, a next read in the past and links outside GitHub are exact (invalid and exceptional)', () => {
    expect(countdownText(NOW - 3_725_000, NOW)).toBe('-1:02:05');
    expect(countdownText(NOW + 90_000_000, NOW)).toBe('1 d 1 h');
    expect(countdownText(NOW - 90_000_000, NOW)).toBe('-1 d 1 h');
    expect(countdownText(NOW + 86_399_000, NOW)).toBe('23:59:59');
    const lost = board({
      ...EMPTY_STATE,
      runners: [
        {
          ...CARD_RUNS,
          startedAt: 'soon',
          lastSign: 'never',
          rows: [{ ...ROW_WORKS, leaseUntil: 'soon', runStartedAt: Number.NaN }],
        },
      ],
      jobs: [{ job: 'sweep', holder: 'x', leaseUntil: 'soon' }],
      pulls: [{ ...PULL_ONE, updatedAt: 'yesterday' }],
    });
    expect(lost).toContain('<td>unknown</td>');
    expect(lost).not.toContain('NaN');
    expect(lost).not.toContain('data-until="NaN"');
    expect(lost).not.toContain('data-since="NaN"');
    const late = board(EMPTY_STATE, { ...LIVE, nextAt: NOW - 4000 });
    expect(late).toContain(`<span data-next="${String(NOW - 4000)}">0:00</span>`);
    expect(late).not.toContain('-0:04');
    const foreign = board({
      ...EMPTY_STATE,
      head: { ...EMPTY_STATE.head, skipped: 2, firstSkippedURL: 'https://evil.example/x' },
      pulls: [{ ...PULL_ONE, url: 'https://evil.example/pull/1' }],
    });
    expect(foreign).toContain('<a href="#">2 comments not read</a>');
    expect(foreign).toContain(
      '<td><a href="#">#3610</a><a class="item-link" href="?#/journey/3610" aria-label="Journey for #3610">Journey →</a></td>',
    );
    expect(foreign).not.toContain('evil.example');
  });

  it('[FBV-11] a long title is clipped with the full title in an escaped attribute and the style sheet limits it, and the failure page shows an escaped message (valid and exceptional)', () => {
    const long = `${'a very long title '.repeat(8)}<b>"end"</b>`;
    const html = board({ ...EMPTY_STATE, pulls: [{ ...PULL_ONE, title: long }] });
    expect(html).toContain(
      `<span class="clip" title="${escapeHTML(long)}">${escapeHTML(long)}</span>`,
    );
    expect(html).not.toContain('<b>');
    expect(BOARD_CSS).toMatch(
      /\.clip \{[^}]*max-width[^}]*overflow: hidden[^}]*text-overflow: ellipsis/,
    );
    expect(renderFailure('no <b>root</b>')).toBe(
      '<p class="cause">The board could not start: no &lt;b&gt;root&lt;/b&gt;</p>',
    );
  });

  it('[FBV-12] an IDLE row shows the time of its last run after the outcome in UTC, and a row with no lastAt and a row with no run show no time (valid and exceptional)', () => {
    const rowsOf = (rows: readonly SlotRow[]): string =>
      board({ ...EMPTY_STATE, runners: [{ ...CARD_RUNS, rows }] });
    const timed = rowsOf([ROW_IDLE]);
    expect(timed).toContain(
      `last <a href="${issueURL(3060)}" target="_blank" rel="noopener noreferrer">#3060</a><a class="item-link" href="?#/journey/3060" aria-label="Journey for #3060">Journey →</a> handed-off 18:24</td>`,
    );
    const bare = rowsOf([ROW_IDLE_BARE]);
    expect(bare).toContain(
      `<td>last <a href="${issueURL(3061)}" target="_blank" rel="noopener noreferrer">#3061</a><a class="item-link" href="?#/journey/3061" aria-label="Journey for #3061">Journey →</a> completed</td>`,
    );
    expect(bare).not.toMatch(/completed \d\d:\d\d/);
    const lost = rowsOf([{ ...ROW_IDLE, lastAt: 'yesterday' }]);
    expect(lost).toContain('handed-off -</td>');
    expect(lost).not.toContain('NaN');
    expect(rowsOf([ROW_NO_RUN])).toContain('<td>no run yet</td>');
    const late = rowsOf([{ ...ROW_IDLE, lastAt: '2026-12-21T23:05:59Z' }]);
    expect(late).toContain('handed-off 23:05</td>');
  });

  it('[FBV-13] the run and the last lease of a job link to the lease comment, a url outside GitHub gives #, a job with no url is plain text, and a job with no run and no lease shows a dash with no link (valid and invalid)', () => {
    const jobs = (rows: readonly JobRow[]): string => renderJobs(rows, NOW);
    const linked = jobs([
      { job: 'sweep', holder: 'h', run: 'h@20261221T184500Z', url: urlOf(150, 3050) },
      { job: 'polish', lastLease: '2026-12-21T14:00:00Z', url: urlOf(151, 3050) },
    ]);
    expect(linked).toContain(
      `<td><a href="${urlOf(150, 3050)}" target="_blank" rel="noopener noreferrer">h@20261221T184500Z</a></td>`,
    );
    expect(linked).toContain(
      `<td><a href="${urlOf(151, 3050)}" target="_blank" rel="noopener noreferrer">last lease 14:00</a></td>`,
    );
    const foreign = jobs([
      { job: 'sweep', holder: 'h', run: 'r1', url: 'https://evil.example/x' },
      { job: 'polish', lastLease: '2026-12-21T14:00:00Z', url: 'javascript:alert(1)' },
    ]);
    expect(foreign).toContain('<td><a href="#">r1</a></td>');
    expect(foreign).toContain('<td><a href="#">last lease 14:00</a></td>');
    expect(foreign).not.toContain('evil.example');
    expect(foreign).not.toContain('javascript:');
    const plain = jobs([
      { job: 'sweep', holder: 'h', run: 'r2' },
      { job: 'polish', lastLease: '2026-12-21T14:00:00Z' },
    ]);
    expect(plain).toContain('<td>r2</td>');
    expect(plain).toContain('<td>last lease 14:00</td>');
    expect(plain).not.toContain('<a href');
    const dash = jobs([{ job: 'heal', holder: 'h', url: urlOf(152, 3050) }]);
    expect(dash).toContain('<td>-</td></tr>');
    expect(dash).not.toContain('<a href');
    const poison = jobs([{ job: 'sweep', holder: 'h', run: '<img src=x>', url: urlOf(150, 3050) }]);
    expect(poison).toContain('&lt;img src=x&gt;');
    expect(poison).not.toContain('<img');
  });

  it('[FBV-14] the PR table shows the sort heads as buttons with the mark on the active head only, only the rows of the filters in the view, a count of the shown rows, and a stage or an author that holds markup comes out escaped (valid and exceptional)', () => {
    const hostile = '<b>x</b>';
    const rows: readonly PullRow[] = [
      PULL_ONE,
      PULL_TWO,
      { ...PULL_NO_ISSUE, number: 78, stage: 'green' },
      { ...PULL_ONE, number: 79, stage: hostile, author: hostile },
    ];
    const view = (fields: Partial<PullView>): PullView => ({ ...pullViewOf(''), ...fields });
    const plain = renderPulls(rows, NOW, view({}));
    expect(plain).toContain('<h2>OPEN PRS (4)</h2>');
    expect(plain).not.toContain('▲');
    expect(plain).not.toContain('▼');
    const sorted = renderPulls(
      rows,
      NOW,
      view({ sort: 'stage', descending: true, stage: 'green' }),
    );
    expect(sorted).toContain('<h2>OPEN PRS (2)</h2>');
    expect(sorted).toContain(sortHead('stage', 'stage', ' ▼'));
    expect(sorted).toContain(sortHead('pr', 'PR'));
    expect(sorted).toContain('#3610</a>');
    expect(sorted).toContain('#78</a>');
    expect(sorted).not.toContain('#1175</a>');
    expect(sorted).not.toContain('#79</a>');
    const up = renderPulls(rows, NOW, view({ sort: 'updated' }));
    expect(up).toContain(sortHead('updated', 'updated', ' ▲'));
    expect(up).not.toContain('▼');
    const shown = renderPulls(rows, NOW, view({ stage: hostile, author: hostile }));
    expect(shown).toContain('<h2>OPEN PRS (1)</h2>');
    expect(shown).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(shown).not.toContain('<b>');
    const none = renderPulls(rows, NOW, view({ stage: 'plan' }));
    expect(none).toContain('<h2>OPEN PRS (0)</h2>');
    expect(none).toContain('<tbody></tbody>');
    expect(board(STATE, LIVE, view({ author: 'valorkin' }))).toContain('<h2>OPEN PRS (1)</h2>');
  });

  it('[FBV-15] the TRACE events show the token count with the thousands separator of the page, a count under 1000 and an unknown count stay plain (valid and exceptional)', () => {
    const trace = (id: number, tokens: string): BoardComment => ({
      id,
      issue: 3060,
      author: 'valorkin',
      createdAt: '2026-12-21T18:24:55Z',
      updatedAt: '2026-12-21T18:24:55Z',
      url: urlOf(id, 3060),
      body: `TRACE worker=valorkin/mac/hd-worker-4 model=gpt-6-luna run=valorkin/mac/hd-worker-4@20261221T160133Z outcome=handed-off off-path=0 tokens=${tokens} cost=0\nread: \nself-check: clean`,
    });
    const html = (tokens: string): string => {
      const input = {
        comments: [trace(102, tokens)],
        pulls: [],
        issues: [],
        sweepLog: 3050,
        questionsWaiting: undefined,
        now: NOW,
      };
      return board(factoryBoardState(input));
    };
    expect(html('8447424')).toContain('<td>handed-off · off-path 0 · 8 447 424 tokens</td>');
    expect(html('8447424')).not.toContain('8447424');
    expect(html('1000')).toContain('· 1 000 tokens</td>');
    expect(html('999')).toContain('· 999 tokens</td>');
    expect(html('unknown')).toContain('· unknown tokens</td>');
  });
});
