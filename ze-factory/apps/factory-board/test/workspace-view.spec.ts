import { describe, expect, it } from '@rstest/core';
import { workflowCheck } from '@better-effect/tools-pick/workflows';
import { createElement, isValidElement } from 'react';
import type { ReactElement, ReactNode } from 'react';
import type { FactoryBoardState } from '../src/index.ts';
import type { Catalog, WorkItem, Workspace } from '../src/model/workflow.ts';
import { boardViewOf } from '../src/view/route.ts';
import { workspacePage } from '../src/view/workspace.tsx';
import { markup } from './render.ts';

interface Props {
  readonly children?: ReactNode;
  readonly [name: string]: unknown;
}
type Pairs = readonly (readonly [string, string])[];

const NOW = Date.parse('2026-01-01T12:05:00Z');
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
const INTAKE =
  'Items without a stage label. New requests wait for triage. The picker checks history to recover interrupted work and can start an unblocked new hotfix in planning.';
const DELIVERY_TEXT =
  'Intake includes new requests and work missing its stage label. Select any stage to see its items.';
const TRACKING_TEXT = 'Epics, tracking pages and shared logs are outside the worker queue.';

function item(number: number, labels: readonly string[], patch: Partial<WorkItem> = {}): WorkItem {
  return { number, title: 'chore(tools): a sample', labels, blockedBy: 0, blocking: 0, ...patch };
}
function world(issues: readonly WorkItem[], patch: Partial<Catalog> = {}): Workspace {
  return { catalog: { at: NOW, issues, routes: {}, order: [], priorities: [], ...patch } };
}
function treeOf(ws: Workspace, search: string): ReactNode {
  return workspacePage(STATE, boardViewOf('#/workflows', search), ws, NOW);
}
function page(ws: Workspace, search: string): string {
  return markup(treeOf(ws, search));
}
function cut(html: string, from: string, to: string): string {
  const start = html.indexOf(from);
  return html.slice(start, html.indexOf(to, start + from.length) + to.length);
}
function elementsOf(node: unknown): readonly ReactElement<Props>[] {
  if (Array.isArray(node)) return node.flatMap((child: unknown) => elementsOf(child));
  if (!isValidElement<Props>(node)) return [];
  return [node, ...elementsOf(node.props.children)];
}
function itemsOf(node: unknown): unknown {
  return elementsOf(node).find(({ props }) => Object.hasOwn(props, 'items'))?.props['items'];
}
function titlesOf(ws: Workspace, search: string): readonly unknown[] {
  const items = itemsOf(treeOf(ws, search));
  return Array.isArray(items) ? items.map((entry: Props) => entry['title']) : [];
}
function opened({ type, props }: ReactElement<Props>): unknown {
  let tree: unknown;
  const Probe = (): null => {
    if (typeof type === 'function') tree = Reflect.apply(type, undefined, [props]);
    return null;
  };
  markup(createElement(Probe));
  return tree;
}
function referenceOf(ws: Workspace, search: string): readonly unknown[] {
  const found = elementsOf(treeOf(ws, search)).find(({ props }) =>
    Object.hasOwn(props, 'advanced'),
  );
  return found === undefined ? [] : [found.key, itemsOf(opened(found))];
}
function referenceItems(steps: Pairs, rest = ''): readonly Props[] {
  return steps.map(([title, hint], index) => ({
    title,
    hint,
    shape: index === 1 ? 'outcome' : 'action',
    subtitle: index === 0 ? '1 item' : rest,
    tone: index === 0 ? 'now' : '',
  }));
}

describe('workflow map of the workspace page', () => {
  it('[FWS-01] [regression] gives each stage its title, counts, tone, hint and link', () => {
    const ws = world([
      item(1, ['stage:plan']),
      item(2, ['stage:plan', 'wait:owner']),
      item(3, ['stage:red', 'blocked']),
      item(4, ['scope:tools']),
    ]);
    const rows = [
      ['no stage', 'Intake', '1 open · 0 flagged', ''],
      ['plan', 'Define the expected result', '2 open · 1 flagged', 'now'],
      ['plan-review', 'Plan review', '0 open · 0 flagged', ''],
      ['red', 'Test the requirement', '1 open · 1 flagged', 'waiting'],
      ['red-review', 'Review tests', '0 open · 0 flagged', ''],
      ['green', 'Implement the plan', '0 open · 0 flagged', ''],
      ['code-review', 'Code review', '0 open · 0 flagged', ''],
      ['merge', 'Merge', '0 open · 0 flagged', ''],
    ] as const;
    expect(itemsOf(treeOf(ws, '?flow=Delivery&node=plan'))).toStrictEqual(
      rows.map(([node, title, subtitle, tone]) => ({
        title,
        shape: node === 'no stage' ? 'terminal' : 'stage',
        subtitle,
        hint: node === 'no stage' ? INTAKE : workflowCheck('Delivery', node, false),
        tone,
        href: `?flow=Delivery&detail=Overview&node=${node.replace(' ', '+')}&kind=#/workflows`,
      })),
    );
  });

  it('[FWS-02] [regression] names the stages by the kind of work or by the flow', () => {
    const delivery = (first: string, plan: string, red: string, green: string, merge = 'Merge') => [
      first,
      plan,
      'Plan review',
      red,
      'Review tests',
      green,
      'Code review',
      merge,
    ];
    const refactor = item(1, ['stage:plan'], { title: 'refactor(tools): a sample' });
    expect([
      titlesOf(world([refactor]), '?kind=Refactors'),
      titlesOf(world([item(1, ['system-change', 'stage:merge'])]), '?flow=System+change'),
      titlesOf(world([item(1, ['process', 'stage:red'])]), '?flow=Process'),
      titlesOf(world([item(1, ['stage:decide'])]), '?flow=Decision'),
      titlesOf(world([item(1, ['stage:decide']), item(2, ['kind:decision'])]), '?flow=Decision'),
    ]).toStrictEqual([
      delivery(
        'Intake',
        'Record current behavior',
        'Cover existing behavior',
        'Refactor in small steps',
      ),
      delivery(
        'Intake',
        'Assess scope and rollback',
        'Test safety boundaries',
        'Change the protected system',
        'Human merge',
      ),
      delivery(
        'Process requests',
        'Identify a process failure',
        'Test the affected routes',
        'Update the procedure',
      ),
      ['Decide', 'Human approval'],
      ['Intake', 'Decide', 'Human approval'],
    ]);
  });
});

const PROCESS_STEPS: Pairs = Object.freeze([
  ['Route request', 'Identify which workflow or instruction the request changes.'],
  ['Check schema', 'Check that the updated process has all required fields.'],
  ['Check links', 'Check that references point to existing instructions and steps.'],
  ['Run agent evals', 'Exercise the updated instructions with representative tasks.'],
  ['Report gaps', 'Record anything the checks missed or could not verify.'],
]);
const TRACKING_STEPS: Pairs = Object.freeze([
  ['Tracking issue', 'This record groups work. The picker considers individual tasks separately.'],
  ['Inspect linked issues', 'Open the journey for the parent and follow the child issue links.'],
  ['Check child progress', 'Look at completed children and outstanding blockers on the parent.'],
]);
const CONFLICT_STEPS: Pairs = Object.freeze([
  ['Multiple labels', 'More than one stage label is present.'],
  ['Inspect the last handoff', 'Check the latest workflow event on the issue and its linked PR.'],
  ['Resolve the conflict', 'Confirm the correct stage before changing any labels.'],
]);
const UNKNOWN_STEPS: Pairs = Object.freeze([
  ['Check issue labels', 'The current labels do not establish a workflow.'],
  [
    'Read workflow history',
    'Open a journey to check for earlier handoffs, reviews and linked work.',
  ],
  ['Confirm the route', 'Determine the correct workflow before assigning a stage.'],
]);
function intakeSteps(first: string): Pairs {
  return [
    [first, 'The issue has no stage label. It may be new or have previous work.'],
    [
      'Check workflow history',
      'The picker looks for previous handoffs and reviews. A claim or a hold can prevent repair.',
    ],
    [
      'Restore or triage',
      'A clear history can restore the stage. A new unblocked hotfix without a PR can enter planning. Other new requests wait for triage.',
    ],
  ];
}

describe('reference path of work with no stage map', () => {
  it('[FWS-03] [regression] gives each kind of work its steps and a key that resets its state', () => {
    const conflict = world([item(1, ['stage:plan', 'stage:red'])]);
    const hotfix = world([item(1, ['scope:tools', 'priority:hotfix'])]);
    const process = world([item(1, ['process'])]);
    expect([
      referenceOf(process, '?flow=Process'),
      referenceOf(process, '?flow=Process&detail=Advanced'),
      referenceOf(world([item(1, ['epic'])]), '?flow=Tracking'),
      referenceOf(conflict, '?flow=Delivery&detail=Advanced'),
      referenceOf(world([item(1, ['scope:tools'])]), '?flow=Delivery&detail=Advanced'),
      referenceOf(hotfix, '?kind=Hotfixes&detail=Advanced'),
      referenceOf(world([item(1, [])]), '?flow=Unclassified'),
    ]).toStrictEqual([
      ['Processno stage', referenceItems(PROCESS_STEPS)],
      ['Processno stage', referenceItems(PROCESS_STEPS, 'process-docs-by-request')],
      ['Trackingno stage', referenceItems(TRACKING_STEPS)],
      ['Deliveryconflicting stages', referenceItems(CONFLICT_STEPS)],
      ['Deliveryno stage', referenceItems(intakeSteps('Intake'))],
      ['Deliveryno stageHotfixes', referenceItems(intakeSteps('Unstaged hotfix'))],
      ['Unclassifiedno stage', referenceItems(UNKNOWN_STEPS)],
    ]);
    expect(page(process, '?flow=Process')).toContain(
      '<p aria-live="polite"><b>Route request</b> · Identify which workflow or instruction the request changes.</p>',
    );
  });
});

describe('advanced view of a stage', () => {
  it('[FWS-04] [regression] explains each stage and each missing or unknown stage', () => {
    const facts = (labels: readonly string[], flow: string, patch: Partial<Catalog> = {}) => {
      const html = page(world([item(1, labels)], patch), `?flow=${flow}&detail=Advanced`);
      return html.slice(html.indexOf('<section class="stage-inspector">') + 33);
    };
    const rows: readonly (readonly [string, string])[] = [
      [
        facts(['stage:plan', 'stage:red'], 'Delivery'),
        '<p>Multiple stage labels are present. Check the latest marker before correcting the routing label.</p>',
      ],
      [
        facts(['process'], 'Process'),
        '<p><code>process</code> or <code>kind:process-polish</code> identifies the work. The route below describes actions, with no stage label for individual steps.</p>',
      ],
      [facts(['epic'], 'Tracking'), `<p>${TRACKING_TEXT} No stage label is present.</p>`],
      [facts(['epic', 'stage:plan'], 'Tracking'), `<p>${TRACKING_TEXT} Reported stage · plan</p>`],
      [
        facts(['stage:decide'], 'Decision'),
        '<p>Two AI reviewers each choose an option without seeing the other’s vote. They must come from different companies. Neither can come from the company behind the AI that asked the question.</p>',
      ],
      [
        facts(['stage:approval'], 'Decision'),
        '<p>The reviewers have made a recommendation. A person must accept or reject it before the issue can close.</p>',
      ],
      [
        facts(['kind:decision'], 'Decision'),
        '<p>This decision has no stage yet. Check its history to see whether voting has started.</p>',
      ],
      [
        facts(['scope:tools'], 'Delivery'),
        '<div class="note">No routing label. Marker history is required before calling this backlog.</div>',
      ],
      [
        facts(['stage:plan'], 'Delivery', { order: ['plan'], routes: { plan: ['a', 'b'] } }),
        '<div class="note">Routing label <code>stage:plan</code> · <small>Stage priority 1 · 2 rules</small><br/>',
      ],
      [
        facts(['stage:unheard', 'scope:tools'], 'Delivery'),
        '<div class="note">Routing label <code>stage:unheard</code> · <small>Outside pick order</small><br/>Check the latest issue history and route below.</div>',
      ],
    ];
    expect(rows.map(([html, text]) => html.slice(0, text.length))).toStrictEqual(
      rows.map(([, text]) => text),
    );
  });

  it('[FWS-05] [regression] shows the links, the check, the decision line and the rule lists', () => {
    const routes = { merge: ['a'], 'in-merge-after-an-ejection': ['b', 'c'] };
    const merge = page(
      world([item(1, ['stage:merge'])], { routes }),
      '?flow=Delivery&detail=Advanced',
    );
    for (const text of [
      '<strong>Merge · What happens next?</strong><a href="?flow=Delivery&amp;node=merge&amp;kind=#/how-it-works/workflows">Stage instructions →</a>',
      '<a href="?flow=Delivery&amp;detail=Advanced&amp;node=merge&amp;kind=#/workflows" aria-current="step">Merge <small>1</small></a>',
      `<p>${workflowCheck('Delivery', 'merge', false)}</p>`,
      '<details><summary>merge · 1 conditions in order</summary><ol><li>a</li></ol></details><details><summary>in merge after an ejection · 2 conditions in order</summary><ol><li>b</li><li>c</li></ol></details>',
    ])
      expect(merge).toContain(text);
    const decision = (label: string): string =>
      cut(
        page(world([item(1, [label])]), '?flow=Decision&detail=Advanced'),
        '<p>GitHub labels',
        '</p>',
      );
    expect([decision('stage:decide'), decision('kind:decision')]).toStrictEqual([
      '<p>GitHub labels · <code>kind:decision</code> <code>stage:decide</code> · <small>Outside pick order</small></p>',
      '<p>GitHub labels · <code>kind:decision</code> No stage label · <small>Outside pick order</small></p>',
    ]);
    const ws = world([item(1, ['stage:plan'])]);
    expect(page(ws, '?flow=Delivery&detail=Detailed')).toBe(
      page(ws, '?flow=Delivery&detail=Advanced'),
    );
  });
});

const TITLE = 'refactor(tools): a sample';
const WORK: Workspace = Object.freeze(
  world(
    [
      item(1, ['stage:plan', 'priority:P0'], { title: TITLE }),
      item(2, ['process', 'priority:P2'], { title: TITLE }),
    ],
    { priorities: ['priority:P0', 'priority:P2', 'priority:P3'] },
  ),
);

describe('header and work list of the workflow page', () => {
  it('[FWS-06] [regression] shows the kind, the other flows, the goal and the other labels', () => {
    const level = (name: string, mark: string): string =>
      `<a ${mark}href="?flow=Delivery&amp;detail=${name}&amp;node=plan&amp;kind=Refactors#/workflows">${name}</a>`;
    expect(cut(page(WORK, '?kind=Refactors'), '<h2>', '<div class="map-frame"')).toBe(
      [
        '<h2>Refactors · Delivery</h2><nav aria-label="Workflow detail" class="choices">',
        level('Overview', 'aria-current="page" class="on" '),
        level('Advanced', 'class="" '),
        '</nav></div><nav aria-label="Routes for this work type" class="route-links">Also in refactors',
        '<a href="?detail=Overview&amp;flow=Process&amp;kind=Refactors#/workflows">Process · 1</a></nav>',
        '<p><b>Improve the structure without changing behavior</b> · Compare behavior before and after, including public interfaces.</p>',
        `<p>${DELIVERY_TEXT}</p><div class="map-frame"`,
      ].join(''),
    );
    const plain = page(world([item(1, ['scope:tools'])]), '?flow=Delivery');
    expect(plain).toContain('<h2>Delivery workflow</h2>');
    expect(plain).not.toContain('route-links');
    expect(plain).toContain(`</nav></div><p>${INTAKE}</p>`);
    const unheard = page(world([item(1, ['stage:unheard', 'scope:tools'])]), '?flow=Delivery');
    expect(unheard).toContain(
      '<nav class="stage-links" aria-label="Other routing labels"><a href="?flow=Delivery&amp;detail=Overview&amp;node=unheard&amp;kind=#/workflows">unheard · 1</a></nav>',
    );
  });

  it('[FWS-07] [regression] heads the work list with its scope, priorities and links', () => {
    const head = (search: string): string =>
      cut(page(WORK, search), '<div class="bar work-list-title">', '</div>');
    const open = '<div class="bar work-list-title">';
    const explore =
      '<a href="?flow=Delivery&amp;detail=Advanced&amp;node=plan&amp;kind=Refactors#/workflows">Explore this stage →</a>';
    expect([
      head('?kind=Refactors'),
      head('?kind=Refactors&flow=Delivery'),
      head('?flow=Delivery&detail=Advanced'),
    ]).toStrictEqual([
      `${open}<h3>Refactors · All stages · 2 items</h3><span class="meta">P0 · 1  /  P2 · 1</span>${explore}</div>`,
      `${open}<h3>Plan · 1 item</h3><span class="meta">P0 · 1</span>${explore}<a href="?detail=Overview&amp;kind=Refactors#/workflows">All refactors · 2</a></div>`,
      `${open}<h3>Plan · 1 item</h3><span class="meta">P0 · 1</span></div>`,
    ]);
  });
});
