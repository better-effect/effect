import { createHash } from 'node:crypto';
import { expect, it } from '@rstest/core';
import { isValidElement } from 'react';
import { boardViewOf } from '../src/view/route.ts';
import { pulse, workflowReference, workspacePage } from '../src/view/workspace.tsx';
import { markup } from './render.ts';

const NOW = Date.parse('2026-01-01T12:05:00Z');
const item = (number, labels, patch = {}) => ({
  number,
  title: 'refactor(tools): tech debt sample',
  labels,
  blockedBy: 0,
  blocking: number % 3,
  ...patch,
});
const routes = {
  plan: ['a'],
  merge: ['a'],
  'in-merge-after-an-ejection': ['b', 'c'],
  'process-docs-by-request': ['d'],
  'in-plan-by-kind-of-issue': ['e'],
};
const world = (issues, patch = {}) => ({
  catalog: {
    at: NOW - 60000,
    issues,
    routes,
    order: ['plan', 'merge'],
    priorities: ['priority:hotfix', 'priority:P0', 'priority:P2'],
    ...patch,
  },
});
const LABELS = [
  ['stage:plan', 'priority:P0'],
  ['stage:plan', 'wait:owner'],
  ['stage:red', 'blocked'],
  ['scope:tools'],
  ['stage:plan', 'stage:red'],
  ['process'],
  ['process', 'stage:red'],
  ['epic'],
  ['epic', 'stage:plan'],
  ['stage:decide'],
  ['kind:decision'],
  ['stage:approval'],
  ['stage:merge'],
  ['system-change', 'stage:merge'],
  ['system-change'],
  ['stage:unheard'],
  ['priority:hotfix'],
  ['priority:hotfix', 'stage:plan'],
  ['kind:tooling', 'stage:green'],
  [],
];
const ISSUES = LABELS.map((labels, index) => item(index + 1, labels));
const ready = Array.from({ length: 45 }, (_, i) =>
  item(i + 1, ['stage:plan'], {
    checked: true,
    baseRank: i,
    createdAt: '2026-01-01T00:00:00Z',
    eligible: ['a'],
    held: i === 2,
  }),
);
const hot = [61, 62, 63, 64].map((id) =>
  item(id, ['priority:hotfix'], { skip: 'No stage label', baseRank: id }),
);
const other = [
  item(70, ['priority:P2'], { skip: 'No stage label' }),
  item(71, ['stage:plan'], { skip: 'Held', repair: 1, claimRef: true, blockedBy: 2 }),
  item(72, ['stage:plan'], { blockedBy: 1, claimRef: true }),
];
const WORLDS = [
  {},
  { catalogError: true },
  { ...world(ISSUES), catalogError: true },
  world([]),
  world([], { verified: true, poolSize: 1 }),
  world([], { verified: true, poolSize: 2 }),
  world(ISSUES),
  world(ISSUES, { verified: true }),
  world([...ready, ...hot, ...other], { verified: true, poolSize: 3 }),
  world([...hot, ...other]),
  world(ready.slice(0, 2)),
  ...ISSUES.map((entry) => world([entry])),
];
const pull = (number, patch) => ({
  number,
  title: 'feat: pull',
  url: 'https://github.com/x/y/pull/' + number,
  author: 'a',
  draft: false,
  stage: 'plan',
  extra: [],
  prLabel: 'ok',
  checks: '',
  verdict: '',
  updatedAt: '',
  ...patch,
});
const EMPTY = {
  head: { slotsWork: 0, slotsIdle: 0, questionsWaiting: undefined },
  runners: [],
  pulls: [],
  findings: [],
  contributors: [],
  runs: [],
};
const slot = (status, patch = {}) => ({ slot: status, model: 'm', status, ...patch });
const RICH = {
  head: { slotsWork: 1, slotsIdle: 2, questionsWaiting: 3 },
  runners: [
    {
      login: 'a',
      machine: undefined,
      status: 'RUNS',
      rows: [
        slot('WORKS', { issue: 1, stage: 'plan', step: 'in-plan' }),
        slot('IDLE'),
        slot('EXPIRED'),
        slot('WORKS'),
      ],
    },
  ],
  pulls: [
    pull(101, { issue: 1, failedChecks: 2 }),
    pull(102, { issue: 999 }),
    pull(103, {}),
    pull(104, { issue: 61 }),
  ],
  findings: [
    { rule: 'D-01', level: 'HIGH', text: 't', url: 'https://github.com/x', at: NOW },
    { rule: 'D-02', level: 'MEDIUM', text: 'u', url: 'u', at: NOW },
  ],
  contributors: ['a', 'b'],
  runs: [{ login: 'a' }],
};
const FLOWS = ['Delivery', 'Process', 'Decision', 'System change', 'Tracking', 'Unclassified'];
const KINDS = ['Bug fixes', 'Tech debt', 'Hotfixes', 'Refactors', 'Features', 'Tooling', 'Unheard'];
const q = (fields) => '?' + new URLSearchParams(fields).toString();
const workflows = [
  '',
  '?process=',
  '?process=team/x',
  '?process=missing.md',
  '?node=plan',
  '?detail=Detailed&flow=Delivery',
];
for (const detail of ['Overview', 'Advanced']) {
  for (const flow of FLOWS)
    for (const node of ['', 'plan', 'no stage', 'merge', 'decide', 'unheard'])
      workflows.push(q({ flow, detail, node }));
  for (const kind of KINDS)
    workflows.push(
      q({ kind, detail }),
      q({ kind, detail, node: 'plan' }),
      q({ kind, detail, flow: 'Delivery' }),
    );
}
const PAGES = [
  ['workflows', workflows],
  ['picker', ['', '?skipped=hide', '?detail=Advanced&phase=2']],
  ['contributors', ['']],
  ['attention', ['', '?focus=checks', '?page=2']],
  ['issues', ['', '?type=Process', '?page=2', '?page=99']],
  ['questions', ['']],
  ['decisions', ['']],
];
const itemsOf = (node) => {
  if (Array.isArray(node)) return node.flatMap(itemsOf);
  if (!isValidElement(node)) return [];
  const own = Object.hasOwn(node.props, 'items') ? [node.key, node.props.items] : [node.key];
  return [...own, ...itemsOf(node.props.children)];
};
const shown = (make) => {
  try {
    const node = make();
    return markup(node) + JSON.stringify(itemsOf(node));
  } catch (error) {
    return 'threw ' + String(error);
  }
};

it('[TMP-01] prints one digest for each workspace', () => {
  const lines = WORLDS.map((ws, index) => {
    const hash = createHash('sha256');
    let states = 0;
    let threw = 0;
    const add = (make) => {
      const text = shown(make);
      states += 1;
      if (text.startsWith('threw ')) threw += 1;
      hash.update(text);
    };
    for (const state of [EMPTY, RICH]) {
      for (const [tab, searches] of PAGES)
        for (const search of searches)
          add(() => workspacePage(state, boardViewOf('#/' + tab, search), ws, NOW));
      for (const loaded of [true, false])
        for (const stale of [true, false]) add(() => pulse(state, ws, loaded, stale));
      for (const flow of FLOWS)
        for (const node of ['', 'merge'])
          add(() =>
            workflowReference(state, ws, new URLSearchParams({ flow, node, kind: 'Refactors' })),
          );
    }
    return [index, states, threw, hash.digest('hex').slice(0, 16)].join(' ');
  });
  expect(lines.join(String.fromCharCode(10))).toBe('');
});
