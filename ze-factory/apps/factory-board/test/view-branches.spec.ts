import { describe, expect, it } from '@rstest/core';
import { createElement } from 'react';
import type { FactoryBoardState, RunnerCard, SlotRow } from '../src/index.ts';
import type { Catalog, WorkItem, Workspace } from '../src/model/workflow.ts';
import { Canvas, arrange } from '../src/view/canvas.tsx';
import {
  limitAdvice as limitAdviceNode,
  workerCheck as workerCheckNode,
} from '../src/view/runners.tsx';
import { forks as forksNode, stageGuide, transitionRows } from '../src/view/stages.tsx';
import { markup, rendered } from './render.ts';

const limitAdvice = rendered(limitAdviceNode);
const workerCheck = rendered(workerCheckNode);
const forks = rendered(forksNode);

const NOW = Date.parse('2026-12-22T08:00:00Z');
const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const STOPPED_AT = '2026-12-22T06:22:00Z';
const STATE: FactoryBoardState = {
  head: {
    runnersLive: 1,
    slotsWork: 0,
    slotsIdle: 1,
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
  contributors: ['bob'],
};
const CARD: RunnerCard = {
  login: 'bob',
  machine: 'linux',
  status: 'STOPPED',
  startID: 'start-7',
  rows: [],
};

function point(id: string): { id: string; title: string } {
  return { id, title: `Title of ${id}` };
}

function slot(status: SlotRow['status'], extra: Partial<SlotRow> = {}): SlotRow {
  return { slot: 'a', agentID: 'agent-a', harness: 'codex', model: 'm-1', status, ...extra };
}

function item(number: number, extra: Partial<WorkItem> = {}): WorkItem {
  return {
    number,
    title: `Issue ${String(number)}`,
    labels: ['stage:plan'],
    blockedBy: 0,
    blocking: 0,
    ...extra,
  };
}

function catalog(issues: readonly WorkItem[], verified = true): Catalog {
  return { at: NOW, verified, issues, routes: {}, order: [], priorities: [] };
}

function check(row: SlotRow, ws: Workspace, card: Partial<RunnerCard> = {}): string {
  return workerCheck({ ...STATE, runners: [{ ...CARD, ...card, rows: [row] }] }, ws, NOW);
}

function line(status: string, name: string, detail: string): string {
  return `<div><strong>bob / linux / a</strong><span class="status ${name}">${status}</span><span>${detail}</span></div>`;
}

function advice(reading: string, flag: string): string {
  const change = flag === '' ? '' : ` with a higher <code>--${flag}</code> value or omit the flag`;
  return `<section class="restart"><h3>bob / linux · Limit reached</h3><p>${reading}</p><p>On that machine, use the same director home and run <code>pnpm contribute --status</code>. If stopped, rerun your previous <code>pnpm contribute</code> command${change}. Keep your other options. Confirm a fresh start appears here.</p></section>`;
}

describe('diagrams', () => {
  it('[FBK-01] a point with no station in the director diagram stands where the layout puts it, also when its id is a name that each object has, and the known point keeps its station (exceptional)', () => {
    for (const name of ['unlisted', 'constructor']) {
      const { nodes } = arrange({ points: [point('refresh'), point(name)], links: [] });
      expect(nodes.map((node) => node.id)).toStrictEqual(['refresh', name]);
      expect(nodes[0]?.position).toStrictEqual({ x: 0, y: 110 });
      const plain = arrange({ points: [point('start'), point(name)], links: [] }).nodes[1];
      expect(Number.isFinite(plain?.position.x)).toBe(true);
      expect(Number.isFinite(plain?.position.y)).toBe(true);
      expect(nodes[1]?.position).toStrictEqual(plain?.position);
    }
  });

  it('[FBK-02] a link to a missing point and a link from a missing point are left out, the other links keep the ids of their places, and the canvas renders its frame (invalid)', () => {
    const points = [point('first'), point('second'), point('third')];
    const good = [
      { from: 'first', to: 'second' },
      { from: 'second', to: 'third' },
    ];
    const data = {
      points,
      links: [{ from: 'first', to: 'gone' }, { from: 'lost', to: 'second' }, ...good],
    };
    const { nodes, edges } = arrange(data);
    expect(edges.map(({ id, source, target }) => [id, source, target])).toStrictEqual([
      ['edge-2', 'first', 'second'],
      ['edge-3', 'second', 'third'],
    ]);
    expect(nodes.map((node) => node.position)).toStrictEqual(
      arrange({ points, links: good }).nodes.map((node) => node.position),
    );
    expect(markup(createElement(Canvas, { data }))).toContain('<div class="map-frame"');
  });

  it('[FBK-04] [regression] the director diagram puts five named points on their stations, joins them at the four pairs of sides, bends the way back from idle to refresh, and gives each link its color and width (valid)', () => {
    const { nodes, edges } = arrange({
      points: [
        { ...point('refresh'), tone: 'now' },
        point('control'),
        { ...point('pick'), shape: 'decision' },
        point('launch'),
        point('idle'),
      ],
      links: [
        { from: 'refresh', to: 'control', tone: 'now' },
        { from: 'pick', to: 'launch' },
        { from: 'pick', to: 'idle', tone: 'waiting' },
        { from: 'control', to: 'refresh', tone: '' },
        { from: 'idle', to: 'refresh' },
        { from: 'launch', to: 'control', tone: 'recovery' },
        { from: 'control', to: 'pick', tone: 'current' },
      ],
    });
    expect(nodes.map((node) => [node.id, node.position.x, node.position.y])).toStrictEqual([
      ['refresh', 0, 110],
      ['control', 250, 110],
      ['pick', 750, 110],
      ['launch', 750, 220],
      ['idle', 750, 0],
    ]);
    expect(nodes.slice(0, 3).map((node) => [node.className, node.ariaLabel])).toStrictEqual([
      ['map-card stage now', 'Title of refresh · Selected'],
      ['map-card stage', 'Title of control'],
      ['map-card decision', 'Title of pick · decision'],
    ]);
    expect(
      edges.map((edge) => [
        edge.sourceHandle,
        edge.targetHandle,
        edge.type,
        edge.style?.stroke,
        edge.style?.strokeWidth,
        edge.style?.strokeDasharray,
        edge.animated,
      ]),
    ).toStrictEqual([
      ['sright', 'tleft', 'default', 'var(--info)', 2.5, undefined, false],
      ['sbottom', 'ttop', 'default', 'var(--mute)', 1.5, undefined, false],
      ['stop', 'tbottom', 'default', 'var(--warn)', 2.5, undefined, false],
      ['sleft', 'tright', 'default', 'var(--mute)', 1.5, undefined, false],
      ['stop', 'ttop', 'smoothstep', 'var(--mute)', 1.5, '6 4', false],
      ['sleft', 'tright', 'default', 'var(--repair)', 2.5, '6 4', false],
      ['sright', 'tleft', 'default', 'var(--blue)', 2.5, undefined, true],
    ]);
  });

  it('[FBK-05] [regression] five numbered points fold into two rows and four stay in one row (valid)', () => {
    const chain = (count: number) => {
      const points = Array.from({ length: count }, (_, index) => point(String(index)));
      const links = points.slice(1).map((next, index) => ({ from: String(index), to: next.id }));
      return arrange({ points, links }).nodes.map((node) => node.position);
    };
    expect(chain(5)).toStrictEqual([
      { x: 0, y: 0 },
      { x: 250, y: 0 },
      { x: 500, y: 0 },
      { x: 500, y: 130 },
      { x: 250, y: 130 },
    ]);
    const short = chain(4);
    expect(short).toHaveLength(4);
    expect(new Set(short.map((position) => position.y)).size).toBe(1);
  });
});

describe('runners', () => {
  it('[FBK-06] [regression] the advice after a limit names the measured limit with its unit, else the limit that the matching local timer proves, else says that the record omits it, and there is no advice without a stop at a limit (valid and exceptional)', () => {
    const stop = { reason: 'cap', at: STOPPED_AT, runs: 3, outcomes: 'none' };
    const timer = { startId: 'start-7', minutes: 207, startedAt: '2026-12-22T02:55:00Z' };
    const unknown = advice(
      'This older stop record omits the limit. Check the matching director state before changing any flags.',
      '',
    );
    expect(limitAdvice(CARD, { localTimer: timer })).toBe('');
    expect(limitAdvice({ ...CARD, stop: { ...stop, reason: 'once' } }, { localTimer: timer })).toBe(
      '',
    );
    for (const [flag, unit] of [
      ['max-items', 'runs'],
      ['max-items-per-slot', 'runs for the least busy worker'],
      ['max-minutes', 'minutes'],
    ] as const) {
      const card = { ...CARD, stop: { ...stop, cap: { flag, current: 5, configured: 4 } } };
      expect(limitAdvice(card, { localTimer: timer })).toBe(
        advice(
          `<strong>--${flag} · 5 / 4 ${unit}</strong> · Measured when the director stopped taking new work.`,
          flag,
        ),
      );
    }
    const old = { ...CARD, stop };
    expect(limitAdvice(old, { localTimer: timer })).toBe(
      advice(
        '<strong>--max-minutes · 207 / 207 minutes</strong> · Elapsed at shutdown, from matching local state. The original trigger time was not recorded.',
        'max-minutes',
      ),
    );
    expect(limitAdvice(old, { localTimer: { ...timer, minutes: 208 } })).toBe(unknown);
    expect(limitAdvice(old, { localTimer: { ...timer, startId: 'start-8' } })).toBe(unknown);
    expect(limitAdvice(old, {})).toBe(unknown);
    expect(limitAdvice({ ...old, machine: undefined }, {})).toContain(
      '<h3>bob / unknown · Limit reached</h3>',
    );
  });

  it('[FBK-07] [regression] an idle slot gives the first reason that holds, in the order unknown model, failed refresh, picker not verified, match and no match, then its last result, and the common skips stand in the order of their count (valid and exceptional)', () => {
    const match = { checked: true, eligible: ['agent-z', 'agent-a'] };
    const matches = catalog([
      item(11, { ...match, baseRank: 2 }),
      item(12, { ...match, baseRank: 1 }),
    ]);
    const idle = (detail: string): string => line('IDLE', 'idle', detail);
    const noModel = idle('Model unknown. The picker cannot check this worker.');
    for (const model of ['unknown', ''])
      expect(check(slot('IDLE', { model }), { catalog: matches, catalogError: true })).toContain(
        noModel,
      );
    expect(check(slot('IDLE'), { catalog: matches, catalogError: true })).toContain(
      idle('Picker refresh failed. Retrying automatically.'),
    );
    const waiting = idle('Waiting for the picker to check available work.');
    expect(check(slot('IDLE'), {})).toContain(waiting);
    expect(check(slot('IDLE'), { catalog: catalog(matches.issues, false) })).toContain(waiting);
    expect(check(slot('IDLE'), { catalog: matches })).toContain(
      idle('First match <a href="?#/journey/12">#12</a> · waiting for a claim'),
    );
    const none = 'No match in the checked shortlist. Inspect skipped work in Picker.';
    const misses = catalog([
      item(21, { ...match, skip: 'Held' }),
      item(22, { ...match, checked: false }),
      item(23, { checked: true, eligible: ['agent-z'] }),
      item(24, { checked: true }),
    ]);
    expect(check(slot('IDLE'), { catalog: misses })).toContain(idle(none));
    const lastAt = new Date(NOW - HOUR_MS).toISOString();
    const since = `<span data-since="${String(NOW - HOUR_MS)}">1 h</span>`;
    expect(check(slot('IDLE', { lastAt, outcome: 'completed' }), { catalog: misses })).toContain(
      idle(`${none} Last result · completed · ${since} ago.`),
    );
    expect(check(slot('IDLE', { lastAt }), { catalog: misses })).toContain(
      idle(`${none} Last result · released · ${since} ago.`),
    );
    const empty =
      '<p>No worker slots reported for this view. Check the contributor filter and the runner startup record.</p>';
    expect(workerCheck(STATE, {}, NOW)).toContain(empty);
    expect(check(slot('IDLE'), {})).not.toContain(empty);
    const skips = ['Cooldown', 'Blocked', 'Held', 'Paused'].flatMap((skip, index) =>
      Array.from({ length: index + 1 }, (_, place) => item(100 * (index + 1) + place, { skip })),
    );
    expect(workerCheck(STATE, { catalog: catalog(skips) }, NOW)).toContain(
      '<p><b>Common skips across the factory</b> · Paused · 4 / Held · 3 / Blocked · 2</p>',
    );
    expect(workerCheck(STATE, { catalog: matches }, NOW)).not.toContain('Common skips');
  });

  it('[FBK-08] [regression] a slot that works, expired, did not start, holds a job or stopped says so, with the item, the times and the reason that it has (valid and exceptional)', () => {
    const startedAt = NOW - HOUR_MS;
    const until = NOW + 5 * MINUTE_MS;
    const full = slot('WORKS', {
      issue: 8,
      step: 'in-red',
      stage: 'red',
      runStartedAt: startedAt,
      leaseUntil: new Date(until).toISOString(),
      lastAt: STOPPED_AT,
    });
    expect(check(full, {})).toContain(
      line(
        'WORKS',
        'works',
        `<a href="?#/journey/8">#8</a> · in-red · started <span data-since="${String(startedAt)}">1 h</span> ago · lease <span data-until="${String(until)}">5:00</span>`,
      ),
    );
    expect(check(slot('WORKS', { stage: 'red' }), {})).toContain(line('WORKS', 'works', 'red'));
    expect(check(slot('WORKS'), {})).toContain(line('WORKS', 'works', 'Reserved'));
    expect(check(slot('EXPIRED'), {})).toContain(
      line(
        'EXPIRED',
        'expired',
        'Lease expired. Check the newest claim and whether the runner is still reporting.',
      ),
    );
    expect(check(slot('NOT STARTED'), {})).toContain(
      line(
        'NOT STARTED',
        'not-started',
        'No run reported yet. Check the local director and session host.',
      ),
    );
    expect(check(slot('JOB'), {})).toContain(
      line('JOB', 'job', 'Running a background job. This slot is busy.'),
    );
    expect(check(slot('STOPPED'), {})).toContain(
      line('STOPPED', 'stopped', 'No stop reason reported. Check the local director log.'),
    );
    const ago = `<span data-since="${String(Date.parse(STOPPED_AT))}">1 h 38 min</span>`;
    for (const [reason, sentence] of [
      ['cap', 'Limit reached. See restart instructions above.'],
      ['once', 'Single pass finished. Start another pass to continue.'],
      ['drain', 'Reason · drain'],
    ] as const) {
      const stop = { reason, at: STOPPED_AT, runs: 3, outcomes: 'none' };
      expect(check(slot('STOPPED'), {}, { stop })).toContain(
        line('STOPPED', 'stopped', `Stopped ${ago} ago after 3 runs · ${sentence}`),
      );
    }
  });
});

describe('stages', () => {
  it('[FBK-03] [regression] a stage that is not in the table gives no guide, no outcomes and no rows, also when its name is one that each object has (invalid)', () => {
    for (const stage of ['unlisted', 'constructor']) {
      expect(stageGuide(stage, 'Delivery', true)).toBe('');
      expect(forksNode(stage, 'Delivery')).toBe('');
      expect(transitionRows(stage)).toStrictEqual([]);
    }
  });

  it('[FBK-09] [regression] the outcomes of a stage show the sentence of each vote, the kind of the markers, the count for the kind of work and the running checks (valid)', () => {
    const advanced = { kind: '', detail: 'Advanced' };
    const votes = [
      [
        'first-pick',
        '<p>The AI leaves its vote in a GitHub comment. A label records which company it came from so a second vote from that company cannot count.</p>',
        '<div>Required comment markers · <code>pick</code></div>',
      ],
      [
        'agreed-pick',
        '<p>The second AI records its vote and the agreement in GitHub comments. The issue moves from stage:decide to stage:approval.</p>',
        '<div>Required comment markers · <code>pick</code><code>decided-by-models</code></div>',
      ],
      [
        'picks-differ',
        '<p>The disagreement is recorded in a comment. The wait:owner label tells workers to leave the choice to the owner.</p>',
        '<div>Required comment markers · <code>models-disagree</code></div>',
      ],
    ] as const;
    for (const [signal, sentence, markers] of votes) {
      const html = forks('decide', 'Decision', signal, '', undefined, advanced);
      expect(html).toContain(`${sentence}${markers}`);
      for (const [, foreign] of votes.filter(([other]) => other !== signal))
        expect(html).not.toContain(foreign);
    }
    expect(forks('merge', 'Delivery', 'merge-return', '', undefined, advanced)).toContain(
      '<div>Required comment markers (any one) · <code>merge-check-failed</code><code>conflict</code><code>queue-ejected</code></div>',
    );
    expect(forks('red', 'Delivery', 'red-to-plan', '', undefined, advanced)).toContain(
      '<div>Optional comment markers · <code>plan-gap</code></div>',
    );
    const repair = forks('plan', 'Delivery', 'plan-handoff-swap-repair', '', undefined, advanced);
    expect(repair).toContain('<div>Supporting evidence · <code>plan-ready</code></div>');
    expect(repair).not.toContain('comment markers');

    const features = { kind: 'Features', detail: 'Overview' };
    const all =
      '<span>Plan reviewer · 4 of 6 outcomes</span><button type="button" aria-expanded="false">Show all 6 outcomes</button>';
    expect(forks('plan-review', 'Delivery')).toContain(all);
    expect(forks('plan-review', 'Process', '', '', undefined, features)).toContain(all);
    expect(forks('plan-review', 'Delivery', '', '', undefined, features)).toContain(
      '<span>Plan reviewer · 4 of 5 outcomes</span><button type="button" aria-expanded="false">Show all 5 outcomes</button>',
    );

    expect(forks('code-review', 'Delivery', 'running')).toContain(
      '<div><b>Checks running</b> · Wait for the current checks to finish.</div>',
    );
    expect(forks('code-review', 'Delivery')).toContain('<div><b>Conflict → return the PR</b> · ');
    const firstKeys = (signal: string) =>
      transitionRows('code-review', signal)
        .slice(0, 3)
        .map((row) => row.key);
    expect(firstKeys('running')).toStrictEqual(['running', 'code-conflict', 'code-failed-check']);
    expect(firstKeys('')).toStrictEqual(['code-conflict', 'code-failed-check', 'running']);
  });
});
