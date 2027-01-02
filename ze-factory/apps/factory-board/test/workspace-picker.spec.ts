import { describe, expect, it } from '@rstest/core';
import type { FactoryBoardState, PullRow } from '../src/index.ts';
import type { Catalog, WorkItem, Workspace } from '../src/model/workflow.ts';
import { boardViewOf } from '../src/view/route.ts';
import { workspacePage } from '../src/view/workspace.tsx';
import { markup } from './render.ts';

const NOW = Date.parse('2026-01-01T12:05:00Z');
const REPO = 'https://github.com/better-effect/effect';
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
  return { number, title: 'chore(tools): a sample', labels, blockedBy: 0, blocking: 0, ...patch };
}
function pull(number: number, stage: string): PullRow {
  return {
    number,
    title: `pull ${String(number)}`,
    url: `${REPO}/pull/${String(number)}`,
    author: 'ann',
    draft: false,
    stage,
    extra: [],
    prLabel: 'ok',
    checks: 'none',
    verdict: 'none',
    updatedAt: '2026-01-01T12:00:00Z',
  };
}
function world(issues: readonly WorkItem[], patch: Partial<Catalog> = {}): Workspace {
  return { catalog: { at: NOW, issues, routes: {}, order: [], priorities: [], ...patch } };
}
function page(ws: Workspace, search: string, tab = 'workflows', state = STATE): string {
  return markup(workspacePage(state, boardViewOf(`#/${tab}`, search), ws, NOW));
}
function cut(html: string, from: string, to: string): string {
  const start = html.indexOf(from);
  return html.slice(start, html.indexOf(to, start + from.length) + to.length);
}
function ready(count: number): readonly WorkItem[] {
  return Array.from({ length: count }, (_, index) =>
    item(index + 1, ['stage:plan'], { checked: true, baseRank: index }),
  );
}
const HOT: readonly WorkItem[] = Object.freeze(
  [21, 22, 23, 24].map((id) =>
    item(id, ['priority:hotfix'], { skip: 'No stage label', baseRank: id }),
  ),
);
function picker(ws: Workspace, search = ''): string {
  return page(ws, search, 'picker');
}
function orderOf(issues: readonly WorkItem[], search = ''): readonly string[] {
  const list = cut(
    picker(world(issues, { verified: true }), search),
    '<ol class="picks">',
    '</ol>',
  );
  return [...list.matchAll(/>#(\d+)<\/a>/gu)].map(([, id = '']) => id);
}

describe('shared order of the picker page', () => {
  it('[FWS-08] [regression] tells an unread, a failed, an unchecked and an empty list apart', () => {
    const empty = (verified: boolean): string =>
      cut(picker(world([], { verified })), ' ago</p>', '<ol class="picks">');
    expect([picker({}), picker({ catalogError: true }), empty(true), empty(false)]).toStrictEqual([
      '<p role="status">Reading open issues and PRs…</p>',
      '<p class="cause">Issue list unavailable. Retrying shortly.</p>',
      ' ago</p><p>No tasks passed the picker checks.</p><ol class="picks">',
      ' ago</p><p>Waiting for the picker to check the list.</p><ol class="picks">',
    ]);
    const label = (patch: Partial<Catalog>): string =>
      cut(picker(world([], patch)), '<p class="meta">', ' · 0 skipped');
    expect([
      label({}),
      label({ verified: true }),
      label({ verified: true, poolSize: 1 }),
      label({ verified: true, poolSize: 2 }),
    ]).toStrictEqual(
      [
        'First estimate · Checking who is busy and what is blocked',
        'Estimate only · No free workers reported',
        'Checked for 1 idle worker',
        'Checked for 2 idle workers',
      ].map((text) => `<p class="meta">${text} · 0 skipped`),
    );
  });

  it('[FWS-09] [regression] puts three skipped rows after the first pick, also with no pick', () => {
    expect([
      orderOf([...ready(2), ...HOT]),
      orderOf(HOT),
      orderOf([...ready(2), ...HOT], '?skipped=hide'),
      orderOf(ready(12)),
    ]).toStrictEqual([
      ['1', '21', '22', '23', '2'],
      ['21', '22', '23'],
      ['1', '2'],
      ready(10).map(({ number }) => String(number)),
    ]);
    const long = picker(world(ready(12), { verified: true }));
    expect(long).toContain(
      '<summary>Remaining candidates · 2</summary><ol class="picks"><li class=""><div class="rank">11</div>',
    );
    const unchecked = world([item(1, ['stage:plan'])]);
    expect(picker(unchecked)).toContain('<details open=""><summary>Not checked yet · 1</summary>');
    expect(picker(world(unchecked.catalog?.issues ?? [], { verified: true }))).toContain(
      '<details><summary>Not checked yet · 1</summary>',
    );
    const plain = item(1, ['priority:P2'], { skip: 'No stage label' });
    expect(picker(world([plain], { verified: true }))).toContain(
      '<small>No stage · No stage label · A free runner checks history for a recoverable stage. Ordinary backlog waits for intake.</small>',
    );
  });
});

describe('rare texts of the workspace pages', () => {
  it('[FWS-10] [regression] names unstaged work, a missing rank, the process rules, unlinked PRs and a skipped hotfix', () => {
    const head = (labels: readonly string[], flow: string): string =>
      cut(
        page(world([item(1, labels)]), `?flow=${flow}`),
        '<div class="bar work-list-title">',
        '</div>',
      );
    const headOf = (name: string, flow: string): string =>
      `<div class="bar work-list-title"><h3>${name} · 1 item</h3><a href="?flow=${flow}&amp;detail=Advanced&amp;node=no+stage&amp;kind=#/workflows">Explore this stage →</a></div>`;
    expect([
      head(['epic'], 'Tracking'),
      head(['process'], 'Process'),
      head([], 'Unclassified'),
    ]).toStrictEqual([
      headOf('Tracking records', 'Tracking'),
      headOf('Process requests', 'Process'),
      headOf('Unclassified work', 'Unclassified'),
    ]);

    const staged = { ...STATE, pulls: [pull(31, 'plan')] };
    expect(
      cut(
        page({}, '?flow=Delivery&detail=Advanced', 'workflows', staged),
        '<div class="note">',
        '<br/>',
      ),
    ).toBe(
      '<div class="note">Routing label <code>stage:plan</code> · <small>Rank unavailable</small><br/>',
    );

    const routes = { 'process-docs-by-request': ['first rule', 'second rule'] };
    expect(
      cut(
        page(world([item(1, ['process'])], { routes }), '?flow=Process&detail=Advanced'),
        '<details class="technical-reference">',
        '</details></details>',
      ),
    ).toBe(
      '<details class="technical-reference"><summary>How the factory tracks this stage</summary><details><summary>process docs by request · 2 conditions in order</summary><ol><li>first rule</li><li>second rule</li></ol></details></details>',
    );

    const unlinked = { ...STATE, pulls: [pull(31, 'plan'), pull(32, 'red')] };
    const verified = world([], { verified: true });
    const row = (number: number): string =>
      `<li><div class="pick-links"><span><a href="${REPO}/pull/${String(number)}" target="_blank" rel="noopener noreferrer">PR #${String(number)}</a><a class="item-link" href="?#/journey/${String(number)}" aria-label="Journey for #${String(number)}">Journey →</a></span><b>pull ${String(number)}</b></div></li>`;
    expect([
      cut(page(verified, '', 'picker', unlinked), '<details><summary>PRs', '</ol></details>'),
      page(verified, '?skipped=hide', 'picker', unlinked).includes('PRs outside the picker report'),
    ]).toStrictEqual([
      `<details><summary>PRs outside the picker report · 2</summary><ol class="picks">${row(31)}${row(32)}</ol></details>`,
      false,
    ]);

    const guidance = (skip: string): string =>
      cut(
        picker(world([item(21, ['priority:hotfix'], { skip })], { verified: true })),
        '<small>',
        '</small>',
      );
    expect([guidance('No stage label'), guidance('In progress · alice')]).toStrictEqual([
      '<small>No stage · No stage label · A free runner checks history first. A new unblocked hotfix without a PR enters planning after verification.</small>',
      '<small>No stage · In progress · alice</small>',
    ]);
  });
});
