import { describe, expect, it } from '@rstest/core';
import type { FactoryBoardState, PullRow, RunnerCard, RunRow, SlotRow } from '../src/index.ts';
import type { WorkItem, Workspace } from '../src/model/workflow.ts';
import { boardViewOf } from '../src/view/route.ts';
import { workspacePage } from '../src/view/workspace.tsx';
import { markup } from './render.ts';

type Rows = readonly (readonly string[])[];

const NOW = Date.parse('2026-01-01T12:05:00Z');
const READ_AT = Date.parse('2026-01-01T12:00:00Z');
const REPO = 'https://github.com/better-effect/effect';
const TITLE = 'chore(tools): a sample';
const STATE: FactoryBoardState = Object.freeze({
  head: {
    runnersLive: 0,
    slotsWork: 0,
    slotsIdle: 0,
    slotsExpired: 0,
    openPulls: 0,
    questionsWaiting: 0,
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
});

function item(number: number, labels: readonly string[], patch: Partial<WorkItem> = {}): WorkItem {
  return { number, title: TITLE, labels, blockedBy: 0, blocking: 0, ...patch };
}
function world(issues: readonly WorkItem[], priorities: readonly string[] = []): Workspace {
  return { catalog: { at: READ_AT, issues, routes: {}, order: [], priorities } };
}
function page(ws: Workspace, tab: string, search = '', state = STATE): string {
  return markup(workspacePage(state, boardViewOf(`#/${tab}`, search), ws, NOW));
}
function cut(html: string, from: string, to: string): string {
  const start = html.indexOf(from);
  return html.slice(start, html.indexOf(to, start + from.length) + to.length);
}
function external(url: string, text: string): string {
  return `<a href="${url}" target="_blank" rel="noopener noreferrer">${text}</a>`;
}
function journey(number: number): string {
  const id = String(number);
  return `<a class="item-link" href="?#/journey/${id}" aria-label="Journey for #${id}">Journey →</a>`;
}
function issueCell(number: number): string {
  return `${external(`${REPO}/issues/${String(number)}`, `#${String(number)}`)}${journey(number)}`;
}
function pullCell(number: number): string {
  return `${external(`${REPO}/pull/${String(number)}`, `#${String(number)}`)}${journey(number)}`;
}
function tableHtml(heads: readonly string[], rows: Rows): string {
  const headers = heads.map((head) => `<th>${head}</th>`).join('');
  const body = rows
    .map((cells) => `<tr>${cells.map((cell) => `<td>${cell}</td>`).join('')}</tr>`)
    .join('');
  return `<div class="scroll"><table><thead><tr>${headers}</tr></thead><tbody>${body}</tbody></table></div>`;
}
const WORK_HEADS: readonly string[] = Object.freeze([
  'Issue / PR',
  'Stage',
  'Priority',
  'Needs attention',
  'PRs',
  'Dependencies',
  'Blocks',
]);
function subject(number: number): string {
  return `<span class="subject">${issueCell(number)} ${TITLE}</span>`;
}
function danger(text: string): string {
  return `<span class="danger">${text}</span>`;
}
function pull(number: number, patch: Partial<PullRow> = {}): PullRow {
  return {
    number,
    title: `pull ${String(number)}`,
    url: `${REPO}/pull/${String(number)}`,
    author: 'ann',
    draft: false,
    stage: 'code-review',
    extra: [],
    prLabel: 'ok',
    checks: 'none',
    verdict: 'none',
    updatedAt: '2026-01-01T12:00:00Z',
    ...patch,
  };
}
function slots(status: SlotRow['status'], count: number): readonly SlotRow[] {
  return Array.from({ length: count }, (_, index) => ({
    slot: `${status}-${String(index)}`,
    agentID: 'agent',
    harness: 'codex',
    model: 'm-idle',
    status,
  }));
}
function working(slot: string, model: string, patch: Partial<SlotRow> = {}): SlotRow {
  return { slot, agentID: slot, harness: 'codex', model, status: 'WORKS', ...patch };
}
function run(login: string, index: number): RunRow {
  return {
    key: `${login}-${String(index)}`,
    login,
    machine: 'mac',
    worker: 'worker',
    issue: 5,
    startedAt: READ_AT,
    endedAt: NOW,
    model: 'm-one',
    result: 'completed',
    traces: [],
    markers: [],
  };
}

const CARDS: readonly RunnerCard[] = Object.freeze([
  {
    login: 'ann',
    machine: 'mac',
    status: 'RUNS',
    rows: [
      working('s1', 'm-one', { issue: 5, stage: 'red', step: 'in-red' }),
      working('s2', 'm-two'),
      ...slots('IDLE', 3),
      ...slots('EXPIRED', 4),
    ],
  },
  { login: 'bob', machine: undefined, status: 'STOPPED', rows: [working('s3', 'm-three')] },
]);
const TEAM: FactoryBoardState = Object.freeze({
  ...STATE,
  contributors: ['ann', 'bob'],
  runners: CARDS,
  pulls: [...[41, 42, 43, 44, 45].map((number) => pull(number)), pull(46, { author: 'bob' })],
  runs: Array.from({ length: 6 }, (_, index) => run('ann', index)),
});

describe('contributors tab of the workspace page', () => {
  it('[FWS-11] [regression] counts the work of each contributor and lists the working slots', () => {
    const intro =
      '<p class="meta">Select your name to see why each worker is busy, idle or stopped. The worker list below shows active reservations.</p>';
    const heads = ['Contributor', 'Working', 'Idle', 'Expired', 'Live runners', 'PRs', 'Runs'];
    const to = (search: string, tab: string, text: string): string =>
      `<a class="" href="?${search}#/${tab}">${text}</a>`;
    const people = tableHtml(heads, [
      [
        to('contributor=ann', 'runners', '@ann'),
        '2',
        '3',
        '4',
        '1',
        to('author=ann', 'prs', '5'),
        to('contributor=ann', 'runs', '6'),
      ],
      [
        to('contributor=bob', 'runners', '@bob'),
        '1',
        '0',
        '0',
        '0',
        to('author=bob', 'prs', '1'),
        to('contributor=bob', 'runs', '0'),
      ],
    ]);
    const workers = tableHtml(
      ['Contributor / machine', 'Slot', 'Issue', 'Stage', 'Step', 'Model'],
      [
        ['<a href="#/runners/ann_mac">ann / mac</a>', 's1', issueCell(5), 'red', 'in-red', 'm-one'],
        ['<a href="#/runners/ann_mac">ann / mac</a>', 's2', '—', '—', '—', 'm-two'],
        ['<a href="#/runners/bob_unknown">bob / unknown</a>', 's3', '—', '—', '—', 'm-three'],
      ],
    );
    expect([page({}, 'contributors', '', TEAM), page({}, 'contributors')]).toStrictEqual([
      `${intro}${people}<h2>Workers reporting work</h2>${workers}`,
      `${intro}${tableHtml(heads, [])}<h2>Workers reporting work</h2><p>No working slots reported.</p>`,
    ]);
  });
});

const ISSUES: Workspace = Object.freeze(
  world(
    [
      item(1, ['stage:plan', 'priority:P2']),
      item(2, ['stage:red', 'priority:P0', 'wait:owner'], { blocking: 1 }),
      item(3, ['stage:approval'], { blockedBy: 2, blocking: 5 }),
    ],
    ['priority:P0', 'priority:P2'],
  ),
);
const LINKED: FactoryBoardState = Object.freeze({
  ...STATE,
  pulls: [pull(32, { issue: 2 }), pull(33, { issue: 2 })],
});
function choices(tab: string, active: string): string {
  const types = [
    ['', 'All'],
    ['Delivery', 'Delivery'],
    ['Process', 'Process'],
    ['Decision', 'Decision'],
    ['System+change', 'System change'],
    ['Tracking', 'Tracking'],
    ['Unclassified', 'Unclassified'],
  ];
  const links = types
    .map(([value = '', text = '']) => {
      const mark = text === active ? 'on' : '';
      return `<a class="${mark}" href="?type=${value}#/${tab}">${text}</a>`;
    })
    .join('');
  return `<div class="choices">${links}</div>`;
}
function numbersOf(html: string): readonly string[] {
  return [...html.matchAll(/<span class="subject"><a [^>]*>#(\d+)<\/a>/gu)].map(
    ([, id = '']) => id,
  );
}

describe('issue lists of the workspace page', () => {
  it('[FWS-12] [regression] filters each tab, sorts and pages the work table and tells how the read went', () => {
    const rows: Rows = [
      [
        subject(2),
        'Red · Write tests',
        'P0',
        danger('Needs answer'),
        `${pullCell(32)} ${pullCell(33)}`,
        '0',
        '1',
      ],
      [subject(3), 'Human approval', 'P2', danger('Human approval · Dependency'), '—', '2', '5'],
      [subject(1), 'Plan', 'P2', '—', '—', '0', '0'],
    ];
    expect(page(ISSUES, 'issues', '', LINKED)).toBe(
      `${choices('issues', 'All')}<h2>3 open issues</h2>${tableHtml(WORK_HEADS, rows)}`,
    );
    const shown = (tab: string, search = ''): readonly unknown[] => {
      const html = page(ISSUES, tab, search);
      return [cut(html, '<div class="choices">', '</h2>'), numbersOf(html)];
    };
    expect([
      shown('questions'),
      shown('decisions'),
      shown('issues', '?type=Delivery'),
    ]).toStrictEqual([
      [`${choices('questions', 'All')}<h2>1 open issues</h2>`, ['2']],
      [`${choices('decisions', 'All')}<h2>1 open issues</h2>`, ['3']],
      [`${choices('issues', 'Delivery')}<h2>2 open issues</h2>`, ['2', '1']],
    ]);

    const many = world(Array.from({ length: 41 }, (_, index) => item(index + 1, ['stage:plan'])));
    const paged = (search: string): readonly unknown[] => {
      const html = page(many, 'issues', search);
      const ids = numbersOf(html);
      return [ids.length, ids[0], cut(html, '<div class="pager">', '</div>')];
    };
    const next = '<div class="pager"> 1 / 2 <a class="" href="?page=2#/issues">Next →</a></div>';
    const last =
      '<div class="pager"><a class="" href="?page=1#/issues">← Previous</a> 2 / 2 </div>';
    expect([
      paged(''),
      paged('?page=2'),
      paged('?page=99'),
      paged('?page=x'),
      paged('?type=Delivery&page=2'),
    ]).toStrictEqual([
      [40, '1', next],
      [1, '41', last],
      [1, '41', last],
      [40, '1', next],
      [1, '41', last.replace('?page=1', '?type=Delivery&amp;page=1')],
    ]);

    const stale: Workspace = { ...many, catalogError: true };
    expect([
      page({}, 'issues'),
      page({ catalogError: true }, 'issues'),
      cut(page(stale, 'issues'), '<p class="meta">', '</p>'),
    ]).toStrictEqual([
      '<p class="meta">Reading open issues… Showing linked PRs only.</p>',
      '<p class="meta">Issue refresh failed. Showing linked PRs only.</p>',
      `<p class="meta">Issue refresh failed. Showing previous data from <span data-since="${String(READ_AT)}">5 min</span> ago</p>`,
    ]);
  });
});

describe('attention tab of the workspace page', () => {
  it('[FWS-13] [regression] shows the urgent warnings, the waits for people and the other blockers', () => {
    const evidence = `${REPO}/issues/7`;
    const state: FactoryBoardState = {
      ...STATE,
      pulls: [pull(31, { failedChecks: 1 })],
      findings: [
        { rule: 'D-01', level: 'HIGH', text: 'a lease ended', url: evidence, at: NOW },
        { rule: 'D-06', level: 'MEDIUM', text: 'nobody sweeps', url: evidence, at: NOW },
      ],
    };
    const ws = world([
      item(1, ['stage:approval']),
      item(2, ['stage:plan', 'wait:owner'], { blocking: 3 }),
      item(3, ['stage:red', 'blocked']),
      item(4, ['stage:plan']),
    ]);
    const head = (active: 'human' | 'checks'): string => {
      const human = active === 'human' ? 'on' : '';
      const checks = active === 'checks' ? 'on' : '';
      return [
        '<h2>Urgent warnings · 1</h2><div class="action"><span class="level level-high">HIGH</span>',
        '<div><b>a lease ended</b><p>Look at the machine of the runner. The sweep releases the claim when it runs.</p></div>',
        `${external(evidence, 'Evidence ↗')}</div><a class="" href="?#/diagnostics">All diagnostics →</a>`,
        `<div class="choices"><a class="${human}" href="?#/attention">Waiting for people · 2</a>`,
        `<a class="${checks}" href="?focus=checks#/attention">Other blockers · 2</a></div>`,
      ].join('');
    };
    const waits: Rows = [
      [subject(2), 'Plan', 'P2', danger('Needs answer'), '—', '0', '3'],
      [subject(1), 'Human approval', 'P2', danger('Human approval'), '—', '0', '0'],
    ];
    const blockers: Rows = [
      [subject(3), 'Red · Write tests', 'P2', danger('Dependency'), '—', '0', '0'],
      [
        `<span class="subject">${pullCell(31)} pull 31</span>`,
        'Code review',
        '—',
        danger('Checks failed'),
        pullCell(31),
        '—',
        '—',
      ],
    ];
    expect([
      page(ws, 'attention', '', state),
      page(ws, 'attention', '?focus=checks', state),
      page({}, 'attention'),
    ]).toStrictEqual([
      `${head('human')}${tableHtml(WORK_HEADS, waits)}`,
      `${head('checks')}${tableHtml(WORK_HEADS, blockers)}`,
      '<h2>Urgent warnings · 0</h2><p>No urgent warnings right now.</p><a class="" href="?#/diagnostics">All diagnostics →</a><div class="choices"><a class="on" href="?#/attention">Waiting for people · 0</a><a class="" href="?focus=checks#/attention">Other blockers · 0</a></div><p class="meta">Reading open issues… Showing linked PRs only.</p><p class="empty">No work matches these filters.</p>',
    ]);
  });
});
