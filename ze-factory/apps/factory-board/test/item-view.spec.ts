import { describe, expect, it } from '@rstest/core';
import { isValidElement } from 'react';
import type { ReactNode } from 'react';
import type { Moment, RecordItem, Related } from '../src/model/history.ts';
import type { Catalog, WorkItem, Workspace } from '../src/model/workflow.ts';
import { itemPage } from '../src/view/item.tsx';
import { boardViewOf } from '../src/view/route.ts';
import { forks, routeSteps, stageGuide, stepGuide } from '../src/view/stages.tsx';
import { markup, rendered } from './render.ts';

interface Props {
  readonly children?: ReactNode;
  readonly [name: string]: unknown;
}

interface Extra {
  readonly linked?: RecordItem;
  readonly catalog?: Catalog;
  readonly partial?: boolean;
  readonly historyError?: boolean;
}

interface ClaimOf {
  readonly stage?: string;
  readonly worker?: string;
  readonly step?: string;
}

const MAP_PROPS: readonly string[] = Object.freeze(['items', 'data', 'counts']);
const NOW = Date.parse('2026-01-01T12:05:00Z');
const REPOSITORY = 'https://github.com/better-effect/effect';
const ISSUE_URL = `${REPOSITORY}/issues/7`;
const PULL_URL = `${REPOSITORY}/pull/9`;
const TITLE = 'refactor(tools): a sample';
const OUTSIDE = 'target="_blank" rel="noopener noreferrer"';
const SINCE = `<span data-since="${String(NOW)}">0 s</span>`;

const ISSUE: RecordItem = Object.freeze({
  number: 7,
  title: TITLE,
  state: 'OPEN',
  url: ISSUE_URL,
  kind: 'Issue',
  labels: Object.freeze([]),
  related: Object.freeze([]),
  blockers: Object.freeze([]),
  children: Object.freeze([]),
  total: 0,
  completed: 0,
  events: Object.freeze([]),
  draft: false,
  queued: false,
  checks: '',
  review: '',
  mergeable: '',
  mergeStatus: '',
  omitted: 0,
});

const PULL: RecordItem = Object.freeze({ ...ISSUE, number: 9, kind: 'PR', url: PULL_URL });

const WAITS_FOR: Related = Object.freeze({
  number: 3,
  title: 'first blocker',
  state: 'OPEN',
  url: `${REPOSITORY}/issues/3`,
});

const ELSEWHERE: Related = Object.freeze({
  number: 4,
  title: 'second blocker',
  state: 'CLOSED',
  url: 'https://github.com/other/repository/issues/4',
});

function issueOf(patch: Partial<RecordItem> = {}): RecordItem {
  return { ...ISSUE, ...patch };
}

function pullOf(patch: Partial<RecordItem> = {}): RecordItem {
  return { ...PULL, ...patch };
}

function staged(stage: string, patch: Partial<RecordItem> = {}): RecordItem {
  return issueOf({ labels: [`stage:${stage}`], ...patch });
}

function world(entry: RecordItem, extra: Extra = {}): Workspace {
  const { linked, catalog, partial = false, historyError } = extra;
  return {
    history: { entry, at: NOW, partial, ...(linked === undefined ? {} : { linked }) },
    ...(catalog === undefined ? {} : { catalog }),
    ...(historyError === undefined ? {} : { historyError }),
  };
}

function catalogOf(issues: readonly WorkItem[]): Catalog {
  return { at: NOW, issues, routes: {}, order: [], priorities: [] };
}

function openIssue(id: number, labels: readonly string[], skip?: string): WorkItem {
  const item = { number: id, title: TITLE, labels, blockedBy: 0, blocking: 0 };
  return skip === undefined ? item : { ...item, skip };
}

function skipped(stage: string, skip: string, patch: Partial<RecordItem> = {}): Workspace {
  const entry = staged(stage, patch);
  return world(entry, { catalog: catalogOf([openIssue(7, entry.labels, skip)]) });
}

function moment(minute: number, action: string, patch: Partial<Moment> = {}): Moment {
  return {
    at: `2026-01-01T12:0${String(minute)}:00Z`,
    actor: 'luna',
    action,
    source: 7,
    url: ISSUE_URL,
    note: '',
    group: 'discussion',
    ...patch,
  };
}

function claimed(minute: number, claim: ClaimOf = {}): Moment {
  const { stage = 'code-review', worker = 'luna', step } = claim;
  const at = `2026-01-01T12:0${String(minute)}:00Z`;
  return moment(minute, 'Claimed the work', {
    group: 'work',
    marker: {
      kind: 'claim',
      stage,
      worker,
      leaseUntil: '2026-01-01T12:20:00Z',
      id: minute + 1,
      createdAt: at,
      editedAt: at,
      ...(step === undefined ? {} : { step }),
    },
  });
}

function released(minute: number): Moment {
  return moment(minute, 'Released the work', {
    group: 'work',
    marker: {
      kind: 'released',
      stage: 'green',
      worker: 'luna',
      leaseUntil: 'none',
      reason: 'handoff',
      id: minute + 1,
      createdAt: `2026-01-01T12:0${String(minute)}:00Z`,
    },
  });
}

function propsOf(node: ReactNode): readonly Props[] {
  if (Array.isArray(node)) return node.flatMap((child: ReactNode) => propsOf(child));
  if (!isValidElement<Props>(node)) return [];
  return [node.props, ...propsOf(node.props.children)];
}

function mapsOf(ws: Workspace, hash = '#/journey/7', search = ''): readonly Props[] {
  const tree = itemPage(boardViewOf(hash, search), ws, NOW);
  return propsOf(tree).filter((props) => MAP_PROPS.some((name) => Object.hasOwn(props, name)));
}

function page(ws: Workspace, hash = '#/journey/7', search = ''): string {
  return rendered(itemPage)(boardViewOf(hash, search), ws, NOW);
}

function cut(html: string, from: string, to: string): string {
  const start = html.indexOf(from);
  const end = html.indexOf(to, start + from.length);
  return html.slice(start, end + to.length);
}

function masked(html: string): string {
  const [lead = '', ...maps] = html.split('<div class="map-frame"');
  const rest = maps.map((part) => `[map]${part.slice(part.indexOf('<div class="map-legend"'))}`);
  return [lead, ...rest].join('');
}

function nextOf(ws: Workspace, hash = '#/journey/7'): string {
  return cut(page(ws, hash), '<small>Likely next step</small>', '</div>');
}

function nextText(text: string): string {
  return `<small>Likely next step</small>${text}</div>`;
}

function holdsOf(ws: Workspace, hash = '#/journey/7'): string {
  return cut(page(ws, hash), '<small>What might hold it up</small>', '</div>');
}

function holdsText(content: string): string {
  return `<small>What might hold it up</small>${content}</div>`;
}

function dangers(facts: readonly string[]): string {
  return holdsText(facts.map((fact) => `<p class="danger">${fact}</p>`).join(''));
}

function whereOf(ws: Workspace, hash = '#/journey/7'): string {
  return cut(page(ws, hash), '<small>Where it is</small>', '</b>');
}

function whereText(text: string): string {
  return `<small>Where it is</small><b>${text}</b>`;
}

function standingOf(ws: Workspace, hash = '#/journey/7'): string {
  return cut(page(ws, hash), '<small>Where it is</small>', '</div>');
}

function standingText(where: string, rest: string): string {
  return `${whereText(where)}${rest}</div>`;
}

const MERGED_TEXT = 'GitHub merged this change. Check the linked issue for any remaining work.';
const CLOSED_TEXT = 'This record is closed. No further step is scheduled here.';
const WAIT_TEXT = 'A person needs to answer the latest question on the issue.';
const CHILDREN_TEXT =
  'Follow the unfinished child issues below. Their owners move each piece forward.';
const PARENT_TEXT =
  'The owner can check the scope and decide whether to close this tracking issue.';
const APPROVAL_TEXT = 'A person must approve or reject the proposed decision.';
const DEPENDENCY_TEXT = 'Open the unfinished dependencies below. Check again when they close.';
const QUEUED_TEXT = 'GitHub is checking the queued change. It can merge if those checks pass.';
const DRAFT_TEXT =
  'The author can keep working on the draft. It needs to be ready before final review.';
const CONFLICT_TEXT = 'The conflicting changes need to be reconciled before merging.';
const PENDING_TEXT =
  'Wait for the current automatic checks. If one fails, the developer investigates before the change can merge.';
const FAILED_TEXT =
  'Check the failed tests on the latest commit. The change needs passing checks before it can merge.';
const CHANGES_TEXT = 'The author needs to address the review comments and request another review.';
const SYSTEM_TEXT = 'A person must merge this system change.';
const SKIPPED_TEXT = 'The picker skipped this work. Check the reported reason before trying again.';
const LABELS_TEXT = 'Check the most recent handoff before correcting the conflicting labels.';
const UNSTAGED_PULL_TEXT =
  'Check the latest PR review and checks. No delivery stage has been recorded for this change.';
const HOTFIX_TEXT =
  'A free worker checks the history. A new unblocked hotfix without a PR can enter planning automatically.';
const PROCESS_TEXT =
  'Check the latest process request and its validation results. These tasks may have no delivery stage.';
const UNSTAGED_TEXT =
  'Check the last handoff. A worker can restore a missing stage from history. New work without a handoff waits for intake.';
const UNKNOWN_TEXT = 'Check the latest recorded update for the next action.';
const RED_TEXT = 'A test writer reproduces the problem or defines the new behavior.';
const GREEN_TEXT = 'The developer proposes a patch. The director applies it and runs the tests.';
const REVIEW_TEXT = 'A reviewer checks the latest code and test results.';

function linkedTo(stage: string, patch: Partial<RecordItem>, labels: readonly string[] = []) {
  return world(staged(stage, { labels: [`stage:${stage}`, ...labels] }), { linked: pullOf(patch) });
}

const SETTLED_STEPS: readonly (readonly [Workspace, string])[] = Object.freeze([
  [
    world(issueOf({ labels: ['wait:batch'] })),
    'Follow the batch issue. Individual work resumes if the batch releases this issue.',
  ],
  [world(issueOf({ state: 'MERGED', labels: ['wait:owner'] })), MERGED_TEXT],
  [world(issueOf({ state: 'CLOSED', labels: ['wait:owner'] })), CLOSED_TEXT],
  [world(issueOf({ labels: ['wait:owner'], events: [claimed(0)] })), WAIT_TEXT],
  [
    world(staged('approval', { events: [claimed(0)] })),
    'luna has the reservation. Watch for a handoff or a release.',
  ],
  [world(staged('green', { events: [claimed(0, { worker: '' })] })), GREEN_TEXT],
  [world(issueOf({ labels: ['epic'], total: 3, completed: 1 })), CHILDREN_TEXT],
  [world(issueOf({ labels: ['epic'], total: 3, completed: 3 })), PARENT_TEXT],
  [world(staged('approval', { blockers: [WAITS_FOR] })), APPROVAL_TEXT],
  [skipped('green', 'open dependencies', { blockers: [WAITS_FOR] }), DEPENDENCY_TEXT],
  [world(issueOf({ labels: ['scope:tools'], blockers: [WAITS_FOR] })), DEPENDENCY_TEXT],
]);

const PULL_STEPS: readonly (readonly [Workspace, string])[] = Object.freeze([
  [linkedTo('merge', { queued: true, draft: true }), QUEUED_TEXT],
  [linkedTo('merge', { queued: true, state: 'CLOSED' }), QUEUED_TEXT],
  [linkedTo('code-review', { draft: true, mergeable: 'CONFLICTING' }), DRAFT_TEXT],
  [linkedTo('code-review', { mergeable: 'CONFLICTING', checks: 'PENDING' }), CONFLICT_TEXT],
  [linkedTo('code-review', { checks: 'PENDING' }), PENDING_TEXT],
  [linkedTo('merge', { checks: 'PENDING' }), PENDING_TEXT],
  [linkedTo('red', { checks: 'PENDING' }), RED_TEXT],
  [linkedTo('code-review', { checks: 'ERROR', review: 'CHANGES_REQUESTED' }), FAILED_TEXT],
  [linkedTo('code-review', { checks: 'FAILURE' }), FAILED_TEXT],
  [linkedTo('code-review', { review: 'CHANGES_REQUESTED' }), CHANGES_TEXT],
  [linkedTo('merge', {}, ['system-change']), SYSTEM_TEXT],
  [linkedTo('code-review', { state: 'CLOSED', draft: true }), REVIEW_TEXT],
  [
    world(staged('code-review'), {
      linked: pullOf({ draft: true }),
      catalog: catalogOf([openIssue(7, ['stage:code-review'], 'cooldown')]),
    }),
    DRAFT_TEXT,
  ],
]);

const UNSTAGED_STEPS: readonly (readonly [Workspace, string])[] = Object.freeze([
  [skipped('green', 'cooldown'), SKIPPED_TEXT],
  [skipped('green', ''), GREEN_TEXT],
  [world(issueOf(), { catalog: catalogOf([openIssue(7, [], 'No stage label')]) }), UNSTAGED_TEXT],
  [world(issueOf({ labels: ['stage:red', 'stage:green'] })), LABELS_TEXT],
  [world(issueOf({ labels: ['priority:hotfix'] })), HOTFIX_TEXT],
  [world(issueOf({ labels: ['process'] })), PROCESS_TEXT],
  [world(issueOf()), UNSTAGED_TEXT],
  [world(staged('plan')), 'The planner writes or updates the plan.'],
  [
    world(staged('plan-review')),
    'A reviewer checks the plan and decides whether new tests are needed.',
  ],
  [world(staged('red')), RED_TEXT],
  [world(staged('red-review')), 'A reviewer checks the tests.'],
  [world(staged('green')), GREEN_TEXT],
  [world(staged('code-review')), REVIEW_TEXT],
  [
    world(staged('merge')),
    'The merge worker checks whether the approved version can join the queue.',
  ],
  [world(staged('decide')), 'Independent reviewers consider the options.'],
  [world(staged('unheard')), UNKNOWN_TEXT],
]);

describe('likely next step of the item page', () => {
  it('[FIV-01] [regression] names the next step for each state in its order of precedence', () => {
    const rows = [...SETTLED_STEPS, ...PULL_STEPS, ...UNSTAGED_STEPS];
    expect(rows.map(([ws]) => nextOf(ws))).toStrictEqual(rows.map(([, text]) => nextText(text)));
    expect([
      nextOf(world(pullOf({ checks: 'PENDING' })), '#/journey/9'),
      nextOf(world(pullOf()), '#/journey/9'),
    ]).toStrictEqual([nextText(PENDING_TEXT), nextText(UNSTAGED_PULL_TEXT)]);
  });
});

const PULL_OF_EPIC: Workspace = Object.freeze(
  world(pullOf(), { linked: issueOf({ labels: ['epic'], total: 3, completed: 1 }) }),
);
const EVERY_FACT = Object.freeze(['stage:red', 'stage:green', 'wait:owner']);
const TROUBLED_PULL: Partial<RecordItem> = Object.freeze({
  draft: true,
  mergeable: 'CONFLICTING',
  checks: 'FAILURE',
  review: 'CHANGES_REQUESTED',
  mergeStatus: 'BLOCKED',
});

describe('facts that hold an item up', () => {
  it('[FIV-02] [regression] lists each fact alone and all facts in their order', () => {
    const rows: readonly (readonly [Workspace, readonly string[]])[] = [
      [skipped('green', 'cooldown'), ['Picker · cooldown']],
      [world(issueOf({ labels: ['epic'], total: 3, completed: 1 })), ['2 unfinished child issues']],
      [world(issueOf({ labels: ['wait:owner'] })), ['Waiting for an answer']],
      [world(issueOf({ labels: ['wait:batch'] })), ['Waiting for batch']],
      [world(staged('green', { blockers: [WAITS_FOR] })), ['1 open dependency']],
      [world(staged('green', { blockers: [WAITS_FOR, ELSEWHERE] })), ['2 open dependencies']],
      [world(issueOf({ labels: ['stage:red', 'stage:green'] })), ['Conflicting stage labels']],
      [linkedTo('code-review', { draft: true }), ['Draft PR']],
      [linkedTo('code-review', { mergeable: 'CONFLICTING' }), ['Merge conflict']],
      [linkedTo('code-review', { checks: 'PENDING' }), ['Checks · PENDING']],
      [linkedTo('code-review', { review: 'REVIEW_REQUIRED' }), ['Review · REVIEW REQUIRED']],
      [linkedTo('code-review', { mergeStatus: 'BLOCKED' }), ['GitHub blocks merging']],
      [
        world(issueOf({ labels: EVERY_FACT, blockers: [WAITS_FOR, ELSEWHERE] }), {
          linked: pullOf(TROUBLED_PULL),
          catalog: catalogOf([openIssue(7, EVERY_FACT, 'cooldown')]),
        }),
        [
          'Picker · cooldown',
          'Waiting for an answer',
          '2 open dependencies',
          'Conflicting stage labels',
          'Draft PR',
          'Merge conflict',
          'Checks · FAILURE',
          'Review · CHANGES REQUESTED',
          'GitHub blocks merging',
        ],
      ],
      [
        skipped('green', 'cooldown', {
          labels: ['epic', 'wait:owner'],
          total: 3,
          completed: 1,
          blockers: [WAITS_FOR],
        }),
        ['2 unfinished child issues', 'Waiting for an answer', '1 open dependency'],
      ],
    ];
    expect(rows.map(([ws]) => holdsOf(ws))).toStrictEqual(rows.map(([, facts]) => dangers(facts)));
    expect([
      holdsOf(linkedTo('code-review', { checks: 'SUCCESS', review: 'APPROVED' })),
      holdsOf(linkedTo('code-review', { ...TROUBLED_PULL, state: 'CLOSED' })),
      holdsOf(world(issueOf({ state: 'CLOSED', labels: EVERY_FACT, blockers: [WAITS_FOR] }))),
    ]).toStrictEqual([
      holdsText('No blocker reported in the available data.'),
      holdsText('No blocker reported in the available data.'),
      holdsText('Finished or closed.'),
    ]);
    const reported = catalogOf([openIssue(7, ['stage:green'], 'cooldown')]);
    expect([
      holdsOf(
        world(staged('green'), {
          catalog: catalogOf([openIssue(7, ['stage:red'], 'cooldown')]),
        }),
      ),
      holdsOf(skipped('green', 'cooldown', { state: 'CLOSED' })),
      holdsOf(
        world(pullOf(), { linked: staged('green', { state: 'CLOSED' }), catalog: reported }),
        '#/journey/9',
      ),
      holdsOf(
        world(pullOf({ state: 'CLOSED' }), { linked: staged('green'), catalog: reported }),
        '#/journey/9',
      ),
    ]).toStrictEqual([
      holdsText('No blocker reported in the available data.'),
      holdsText('Finished or closed.'),
      holdsText('No blocker reported in the available data.'),
      holdsText('Finished or closed.'),
    ]);
    const skippedEpic = catalogOf([openIssue(7, ['epic'], 'cooldown')]);
    expect([
      holdsOf(PULL_OF_EPIC, '#/journey/9'),
      holdsOf({ ...PULL_OF_EPIC, catalog: skippedEpic }, '#/journey/9'),
      holdsOf(skipped('green', '')),
    ]).toStrictEqual([
      holdsText('No blocker reported in the available data.'),
      holdsText('No blocker reported in the available data.'),
      holdsText('No blocker reported in the available data.'),
    ]);
  });
});

describe('place of an item', () => {
  it('[FIV-03] [regression] says where a closed, tracked, unstaged and staged item is', () => {
    const rows: readonly (readonly [string, string])[] = [
      [whereOf(world(staged('green', { state: 'CLOSED' }))), 'CLOSED'],
      [whereOf(world(staged('green', { state: 'MERGED' }))), 'MERGED'],
      [whereOf(world(issueOf({ labels: ['epic'] }))), 'Tracking work'],
      [whereOf(world(issueOf({ total: 2 }))), 'Tracking work'],
      [whereOf(world(pullOf({ queued: true, draft: true })), '#/journey/9'), 'In merge queue'],
      [whereOf(world(pullOf({ draft: true })), '#/journey/9'), 'Draft'],
      [whereOf(world(pullOf()), '#/journey/9'), 'Open PR'],
      [whereOf(world(issueOf())), 'No stage assigned'],
      [whereOf(world(staged('red-review'))), 'Test review'],
      [whereOf(world(staged('code-review', { total: 3 }))), 'Code review'],
      [whereOf(PULL_OF_EPIC, '#/journey/9'), 'Open PR'],
    ];
    expect(rows.map(([where]) => where)).toStrictEqual(rows.map(([, text]) => whereText(text)));
    expect(standingOf(world(staged('code-review', { events: [claimed(0)] })))).toBe(
      standingText('Code review', 'luna · Working'),
    );
    const unnamed = world(staged('code-review', { events: [claimed(0, { step: '' })] }));
    const onPull = world(pullOf({ events: [claimed(0)] }), { linked: staged('code-review') });
    expect([standingOf(unnamed), standingOf(onPull, '#/journey/9')]).toStrictEqual([
      standingText('Code review', 'luna · '),
      standingText('Code review', '<p>PR #9 · OPEN</p>'),
    ]);
  });
});

function branchOf(ws: Workspace): Props | undefined {
  return mapsOf(ws)[1];
}

function branchProps(patch: Props = {}): Props {
  return {
    role:
      patch['stage'] === 'merge'
        ? {
            actor: 'Merge reviewer',
            goal: 'Compare the latest commit with the approved version. Check readiness again. The merge queue tests the change alongside other changes before it can land.',
          }
        : {
            actor: 'Code reviewer',
            goal: 'Check for conflicts first, then failed checks. While checks run, stay here. Once they finish, verify the latest code against the plan and the approved tests.',
          },
    stage: 'code-review',
    flow: 'Delivery',
    signal: '',
    step: '',
    counts: undefined,
    options: { kind: 'Refactors', detail: 'Overview' },
    ...patch,
  };
}

function counted(issues: readonly WorkItem[]): Workspace {
  return world(staged('code-review'), { catalog: catalogOf(issues) });
}

describe('props of the branches map', () => {
  it('[FIV-04] [regression] gives the branches their signal, live step and open counts', () => {
    const signals: readonly (readonly [Workspace, Props])[] = [
      [
        linkedTo('code-review', { mergeable: 'CONFLICTING', checks: 'FAILURE' }),
        { signal: 'code-conflict' },
      ],
      [linkedTo('code-review', { checks: 'ERROR' }), { signal: 'code-failed-check' }],
      [linkedTo('code-review', { checks: 'FAILURE' }), { signal: 'code-failed-check' }],
      [linkedTo('code-review', { checks: 'PENDING' }), { signal: 'running' }],
      [linkedTo('code-review', { checks: 'SUCCESS', queued: true }), {}],
      [linkedTo('code-review', { state: 'CLOSED', mergeable: 'CONFLICTING' }), {}],
      [linkedTo('merge', { queued: true }), { stage: 'merge', signal: 'queued' }],
      [linkedTo('merge', { checks: 'FAILURE' }), { stage: 'merge' }],
    ];
    expect(signals.map(([ws]) => branchOf(ws))).toStrictEqual(
      signals.map(([, patch]) => branchProps(patch)),
    );
    const steps = [
      claimed(0, { step: 'review-the-code' }),
      claimed(0),
      claimed(0, { stage: 'green', step: 'in-green' }),
    ];
    expect(
      steps.map((event) => branchOf(world(staged('code-review', { events: [event] })))),
    ).toStrictEqual([branchProps({ step: 'review-the-code' }), branchProps(), branchProps()]);
    const review = openIssue(7, ['stage:code-review']);
    expect([
      branchOf(counted([review])),
      branchOf(counted([review, openIssue(8, ['stage:code-review'])])),
      branchOf(
        counted([
          review,
          openIssue(8, ['stage:code-review', 'process']),
          openIssue(10, ['stage:red']),
        ]),
      ),
      branchOf(counted([])),
      branchOf(world(staged('code-review'))),
    ]).toStrictEqual([
      branchProps({ counts: { 'code-review': 1 } }),
      branchProps({ counts: { 'code-review': 2 } }),
      branchProps({ counts: { 'code-review': 1, red: 1 } }),
      branchProps({ counts: {} }),
      branchProps(),
    ]);
  });
});

function trailStep(index: number, title: string, tone = 'past'): Props {
  return {
    title,
    href: `?moment=${String(index)}#/journey/7`,
    subtitle: `luna · #7 · 2026-01-01 12:0${String(index)} UTC`,
    tone,
  };
}

function lastNode(title: string): Props {
  return { title, tone: 'current', shape: 'stage' };
}

function card(minute: number, action: string, note = ''): string {
  const text = note === '' ? '' : `<p>${note}</p>`;
  return `<li><div><b>luna</b> · ${action}</div><small>2026-01-01 12:0${String(minute)} UTC · <a href="${ISSUE_URL}" ${OUTSIDE}>#7 ↗</a></small>${text}</li>`;
}

const HANDOFF_NOTE = 'RED READY round=1 worker=luna model=opus sha=abc';
const WALK: readonly Moment[] = Object.freeze([
  claimed(0, { step: 'review-the-code' }),
  moment(1, 'Commented', { note: HANDOFF_NOTE }),
  claimed(2, { stage: 'green', step: '' }),
  released(3),
  moment(4, 'Added stage:code-review', { group: 'stage' }),
  moment(5, 'Review · approved', { group: 'code' }),
  moment(6, 'Posted a note', { group: 'work', note: `${HANDOFF_NOTE}\r\nmore` }),
]);
const EARLY: readonly Props[] = Object.freeze([
  trailStep(0, 'Code review · review the code'),
  trailStep(2, 'Implementation · reserved'),
]);

function walked(events: readonly Moment[], search = ''): Props | undefined {
  return mapsOf(world(staged('code-review', { events })), '#/journey/7', search)[0];
}

function olderOf(search: string, events: readonly Moment[] = WALK): string {
  const html = page(world(staged('code-review', { events })), '#/journey/7', search);
  return cut(html, '<details data-lesson="prior-7"', '</details>');
}

function older(count: number, open: string, rows: readonly (readonly [number, string])[]): string {
  const links = rows.map(
    ([index, title]) =>
      `<a href="?moment=${String(index)}#/journey/7"><b>${title}</b><small>luna · #7 · 2026-01-01 12:0${String(index)} UTC</small></a>`,
  );
  return `<details data-lesson="prior-7"${open}><summary>+ ${String(count)} earlier steps</summary><div class="trail">${links.join('')}</div></details>`;
}

describe('actual path of the item page', () => {
  it('[FIV-05] [regression] draws the last four steps and folds the older ones', () => {
    const late: readonly Props[] = [
      trailStep(3, 'Released · handoff'),
      trailStep(4, 'Code review'),
      trailStep(5, 'Review · approved'),
      trailStep(6, 'Posted a note'),
    ];
    const last = lastNode('Now · Code review');
    expect([
      walked([]),
      walked([claimed(0)]),
      walked(WALK.slice(0, 5)),
      walked(WALK.slice(0, 6)),
      walked(WALK),
      walked(WALK, '?moment=4'),
    ]).toStrictEqual([
      { items: [last] },
      { items: [trailStep(0, 'Code review · reserved'), last] },
      { items: [...EARLY, trailStep(3, 'Released · handoff'), trailStep(4, 'Code review'), last] },
      { items: [EARLY[1], ...late.slice(0, 3), last] },
      { items: [...late, last] },
      { items: [late[0], trailStep(4, 'Code review', 'now'), late[2], late[3], last] },
    ]);
    expect(mapsOf(world(staged('code-review', { state: 'CLOSED' })))[0]).toStrictEqual({
      items: [{ title: 'Final state · CLOSED', tone: 'past', shape: 'terminal' }],
    });
    const folded: readonly (readonly [number, string])[] = [
      [0, 'Code review · review the code'],
      [2, 'Implementation · reserved'],
    ];
    expect([
      olderOf(''),
      olderOf('?moment=0'),
      olderOf('?moment=2'),
      olderOf('?moment=3'),
      olderOf('', WALK.slice(0, 6)),
    ]).toStrictEqual([
      older(2, '', folded),
      older(2, ' open=""', folded),
      older(2, ' open=""', folded),
      older(2, '', folded),
      older(1, '', folded.slice(0, 1)),
    ]);
    const four = page(world(staged('code-review', { events: WALK.slice(0, 5) })));
    expect(cut(four, '<h3>Actual path</h3>', '<div class="map-frame"')).toBe(
      '<h3>Actual path</h3><a href="?#/journey/7">All activity ↓</a></div><div class="map-frame"',
    );
    expect(four.indexOf('<ul class="record-events">')).toBe(-1);
    const chosen = page(world(staged('code-review', { events: WALK })), '#/journey/7', '?moment=1');
    expect(cut(chosen, '<ul class="record-events">', '</ul>')).toBe(
      `<ul class="record-events">${card(1, 'Commented', HANDOFF_NOTE)}</ul>`,
    );
  });
});

const HISTORY: readonly Moment[] = Object.freeze([
  moment(0, 'Added stage:plan', { group: 'stage' }),
  moment(1, 'Commented', { note: HANDOFF_NOTE }),
  moment(2, 'Submitted a plan', { group: 'code' }),
  moment(3, 'Approved the work', { group: 'work' }),
  moment(4, 'Requested changes', { group: 'code' }),
  moment(5, 'Pushed a commit', { group: 'code', note: 'small fix' }),
  claimed(6, { step: 'review-the-code' }),
  moment(7, 'Posted a note', { group: 'work', note: HANDOFF_NOTE }),
  moment(8, 'Review · approved', { group: 'code' }),
]);
const STOPS: readonly (readonly [number, string])[] = Object.freeze([
  [0, 'Planning'],
  [2, 'Submitted a plan'],
  [3, 'Approved the work'],
  [4, 'Requested changes'],
  [6, 'Code review · review the code'],
  [7, 'Posted a note'],
  [8, 'Review · approved'],
]);
const CARDS: readonly string[] = Object.freeze([
  card(0, 'Added stage:plan'),
  card(1, 'Commented', HANDOFF_NOTE),
  card(2, 'Submitted a plan'),
  card(3, 'Approved the work'),
  card(4, 'Requested changes'),
  card(5, 'Pushed a commit', 'small fix'),
  card(6, 'Claimed the work'),
  card(7, 'Posted a note', HANDOFF_NOTE),
  card(8, 'Review · approved'),
]);
const NO_MATCH = '<li>No matching events in this part of the journey.</li>';

const BOTH_RECORDS: Workspace = Object.freeze(
  world(
    staged('code-review', {
      events: [
        moment(0, 'Added stage:plan', { group: 'stage' }),
        moment(2, 'Submitted a plan', { group: 'code' }),
      ],
    }),
    {
      linked: pullOf({
        events: [
          moment(1, 'Requested changes', { group: 'code', source: 9, url: PULL_URL }),
          moment(3, 'Approved the work', { group: 'work', source: 9, url: PULL_URL }),
        ],
      }),
    },
  ),
);

function pullCard(minute: number, action: string): string {
  return card(minute, action).replace(ISSUE_URL, PULL_URL).replace('>#7 ↗', '>#9 ↗');
}

function recorded(search: string): string {
  return page(world(staged('code-review', { events: HISTORY })), '#/journey/7', search);
}

function stopLink(index: number, title: string, current: string): string {
  return `<a href="?moment=${String(index)}#/journey/7"${current}><b>${title}</b><small>#7 · 2026-01-01 12:0${String(index)}</small><span>luna</span></a>`;
}

function path(selected: number): string {
  const links = STOPS.map(([index, title]) =>
    stopLink(index, title, index === selected ? ' aria-current="step"' : ''),
  );
  return `<nav class="record-path" aria-label="Recorded milestones">${links.join('')}</nav>`;
}

function filters(active: string, selected = ''): string {
  const moved = selected === '' ? '' : `moment=${selected}&amp;`;
  const links = [
    ['all', 'All'],
    ['work', 'Work &amp; labels'],
    ['code', 'Commits &amp; reviews'],
    ['discussion', 'Comments'],
  ].map(
    ([key, title]) =>
      `<a class="${key === active ? 'on' : ''}" href="?${moved}show=${String(key)}#/journey/7">${String(title)}</a>`,
  );
  return `<div class="choices">${links.join('')}</div>`;
}

function listed(indexes: readonly number[]): string {
  const cards = indexes.map((index) => CARDS[index]).join('');
  return `<ol class="record-events">${cards === '' ? NO_MATCH : cards}</ol>`;
}

describe('recorded path of the item page', () => {
  it('[FIV-06] [regression] filters the events and stops at the selected point', () => {
    const rows: readonly (readonly [string, number, string, readonly number[]])[] = [
      ['', -1, 'All activity · 9', [8, 7, 6, 5, 4, 3, 2, 1, 0]],
      ['?show=work', -1, 'All activity · 3', [7, 6, 3]],
      ['?show=code', -1, 'All activity · 4', [8, 5, 4, 2]],
      ['?show=discussion', -1, 'All activity · 1', [1]],
      ['?moment=0', 0, 'Added stage:plan · 2', [1, 0]],
      ['?moment=4', 4, 'Requested changes · 2', [5, 4]],
      ['?moment=8', 8, 'Review · approved · 1', [8]],
      ['?moment=1', -1, 'All activity · 9', [8, 7, 6, 5, 4, 3, 2, 1, 0]],
      ['?moment=soon', -1, 'All activity · 9', [8, 7, 6, 5, 4, 3, 2, 1, 0]],
      ['?moment=2&show=discussion', 2, 'Submitted a plan · 0', []],
    ];
    const seen = rows.map(([search]) => {
      const html = recorded(search);
      return [
        cut(html, '<nav class="record-path"', '</nav>'),
        cut(html, '</nav></section><section><h3>', '</h3>'),
        cut(html, '<ol class="record-events">', '</ol>'),
      ];
    });
    expect(seen).toStrictEqual(
      rows.map(([, selected, heading, indexes]) => [
        path(selected),
        `</nav></section><section><h3>${heading}</h3>`,
        listed(indexes),
      ]),
    );
    expect(
      ['', '?show=work', '?show=code', '?moment=2&show=discussion'].map((search) =>
        cut(recorded(search), '<div class="choices">', '</div>'),
      ),
    ).toStrictEqual([filters('all'), filters('work'), filters('code'), filters('discussion', '2')]);
    const both = page(BOTH_RECORDS);
    expect([
      cut(both, '<nav class="record-path"', '</nav>'),
      cut(both, '<ol class="record-events">', '</ol>'),
    ]).toStrictEqual([
      `<nav class="record-path" aria-label="Recorded milestones">${[
        stopLink(0, 'Planning', ''),
        stopLink(1, 'Requested changes', '').replace('#7 ·', '#9 ·'),
        stopLink(2, 'Submitted a plan', ''),
        stopLink(3, 'Approved the work', '').replace('#7 ·', '#9 ·'),
      ].join('')}</nav>`,
      `<ol class="record-events">${[
        pullCard(3, 'Approved the work'),
        card(2, 'Submitted a plan'),
        pullCard(1, 'Requested changes'),
        card(0, 'Added stage:plan'),
      ].join('')}</ol>`,
    ]);
    const blank = world(staged('code-review', { events: [claimed(0, { step: '' })] }));
    expect(cut(page(blank), '<nav class="record-path"', '</nav>')).toBe(
      `<nav class="record-path" aria-label="Recorded milestones">${stopLink(0, 'Claimed the work', '')}</nav>`,
    );
  });
});

function outcomes(
  title: string,
  hint: string,
  paths: readonly (readonly [string, string])[],
  height: number,
): Props {
  const points = paths.flatMap(([condition, target], index) => [
    { id: `outcome-${String(index)}`, title: condition, shape: 'outcome' },
    { id: `to-${String(index)}`, title: target, shape: 'action' },
  ]);
  const links = [...paths.keys()].flatMap((index) => [
    { from: 'current', to: `outcome-${String(index)}` },
    { from: `outcome-${String(index)}`, to: `to-${String(index)}` },
  ]);
  const current = { id: 'current', title, hint, tone: 'current', shape: 'stage' };
  return { data: { points: [current, ...points], links }, height };
}

function outcomeList(paths: readonly (readonly [string, string])[]): string {
  const rows = paths.map(
    ([condition, target]) => `<p><strong>${condition}</strong> → ${target}</p>`,
  );
  return `<details><summary>Read the possible outcomes</summary>${rows.join('')}</details>`;
}

const OPEN_CHILDREN: readonly (readonly [string, string])[] = Object.freeze([
  ['Child issues still open', 'Follow the unfinished work below'],
  ['All child issues closed', 'Owner checks the scope and can close the parent'],
]);
const PULL_PATHS: readonly (readonly [string, string])[] = Object.freeze([
  ['One linked issue identified', 'Follow its workflow'],
  ['No issue identified', 'Inspect PR checks and review on GitHub'],
]);
const OWNER_PATHS: readonly (readonly [string, string])[] = Object.freeze([
  ['No reply yet', 'Wait for the owner'],
  ['Owner replies', 'Check the latest handoff and stage'],
]);
const LABEL_PATHS: readonly (readonly [string, string])[] = Object.freeze([
  ['Labels disagree', 'Resolve the conflict before choosing a step'],
]);
const PROCESS_PATHS: readonly (readonly [string, string])[] = Object.freeze([
  ['Request received', 'Follow the process instructions'],
  ['Work submitted', 'Check the validation results'],
]);
const LOST_PATHS: readonly (readonly [string, string])[] = Object.freeze([
  ['Clear handoff in history', 'Recover the recorded stage'],
  ['Unclear or incomplete history', 'Wait for intake'],
]);
const HOTFIX_PATHS: readonly (readonly [string, string])[] = Object.freeze([
  ['Clear handoff in history', 'Recover the recorded stage'],
  ['New hotfix without a PR, history or blockers', 'Planning after the picker checks eligibility'],
  ['Unclear or incomplete history', 'Wait for intake'],
]);

describe('possible outcomes of an item with no stage graph', () => {
  it('[FIV-07] [regression] maps and lists the outcomes of each kind of item', () => {
    const rows: readonly (readonly [
      Workspace,
      string,
      string,
      string,
      readonly (readonly [string, string])[],
      number,
    ])[] = [
      [
        world(issueOf({ labels: ['epic'], total: 3, completed: 1 })),
        '#/journey/7',
        'Tracking work',
        CHILDREN_TEXT,
        OPEN_CHILDREN,
        260,
      ],
      [
        world(issueOf({ labels: ['epic'], total: 3, completed: 3 })),
        '#/journey/7',
        'Tracking work',
        PARENT_TEXT,
        OPEN_CHILDREN.slice(1),
        180,
      ],
      [world(pullOf()), '#/journey/9', 'Open PR', UNSTAGED_PULL_TEXT, PULL_PATHS, 260],
      [
        world(issueOf({ labels: ['wait:owner'] })),
        '#/journey/7',
        'No stage assigned',
        WAIT_TEXT,
        OWNER_PATHS,
        260,
      ],
      [
        world(issueOf({ labels: ['stage:red', 'stage:green'] })),
        '#/journey/7',
        'Conflicting stage labels',
        LABELS_TEXT,
        LABEL_PATHS,
        180,
      ],
      [
        world(issueOf({ labels: ['process'] })),
        '#/journey/7',
        'No stage assigned',
        PROCESS_TEXT,
        PROCESS_PATHS,
        260,
      ],
      [world(issueOf()), '#/journey/7', 'No stage assigned', UNSTAGED_TEXT, LOST_PATHS, 260],
      [
        world(issueOf({ labels: ['priority:hotfix'] })),
        '#/journey/7',
        'No stage assigned',
        HOTFIX_TEXT,
        HOTFIX_PATHS,
        365,
      ],
      [
        world(pullOf(), { linked: issueOf() }),
        '#/journey/9',
        'Open PR',
        UNSTAGED_PULL_TEXT,
        LOST_PATHS,
        260,
      ],
      [PULL_OF_EPIC, '#/journey/9', 'Open PR', UNSTAGED_PULL_TEXT, LOST_PATHS, 260],
    ];
    expect(rows.map(([ws, hash]) => mapsOf(ws, hash)[1])).toStrictEqual(
      rows.map(([, , title, hint, paths, height]) => outcomes(title, hint, paths, height)),
    );
    expect(
      rows.map(([ws, hash]) => {
        const html = page(ws, hash);
        return [
          cut(html, '<section aria-label="Possible transitions">', '<div class="map-frame"'),
          cut(html, '<details><summary>Read the possible outcomes</summary>', '</details>'),
        ];
      }),
    ).toStrictEqual(
      rows.map(([, , , hint, paths]) => [
        `<section aria-label="Possible transitions"><p>${hint}</p><div class="map-frame"`,
        outcomeList(paths),
      ]),
    );
  });
});

function afterSummary(ws: Workspace, hash = '#/journey/7'): string {
  const html = page(ws, hash);
  const end = '</p></section>';
  return html.slice(html.indexOf(end) + end.length, html.indexOf('<div class="record-grid">'));
}

function warning(text: string): string {
  return `<p class="meta">${text}</p>`;
}

function relation(title: string, rows: readonly string[]): string {
  return `<section class="relations"><h3>${title}</h3>${rows.join('')}</section>`;
}

const WAITS_ROW = '<div><small>OPEN</small> <a href="?#/journey/3">#3 · first blocker</a></div>';
const ELSEWHERE_ROW = `<div><small>CLOSED</small> <a href="${ELSEWHERE.url}" ${OUTSIDE}>#4 · second blocker</a></div>`;
const SHUT: RecordItem = Object.freeze(issueOf({ state: 'CLOSED' }));

describe('item page around the summary', () => {
  it('[FIV-08] [regression] shows the loading states, the warnings and the related records', () => {
    const choose =
      '<p>Choose Journey beside an item in <a href="?#/issues">Issues</a> or <a href="?#/prs">PRs</a> to see its history.</p>';
    const reading = '<p role="status">Reading the history of #7…</p>';
    const unnumbered = boardViewOf('#/journey/7', '');
    expect([
      page(world(SHUT), '#/journey'),
      rendered(itemPage)(
        { ...unnumbered, route: { tab: 'journey', card: 'soon' } },
        world(SHUT),
        NOW,
      ),
      page({}),
      page({ historyError: true }),
      page(world(issueOf({ number: 8 }))),
    ]).toStrictEqual([
      choose,
      choose,
      reading,
      `<p class="cause">Could not read #7. Check the number or <a href="${REPOSITORY}/issues/7" ${OUTSIDE}>open GitHub ↗</a>. Retrying automatically.</p>`,
      reading,
    ]);
    const stale = 'Refresh failed. Showing the previous history.';
    const partial = 'The linked record could not be loaded.';
    const omitted = '5 other GitHub events are not shown.';
    const many = 'Showing the first 100 children.';
    const crowded = issueOf({ state: 'CLOSED', total: 1, omitted: 2 });
    expect([
      afterSummary(world(SHUT)),
      afterSummary(world(SHUT, { historyError: true })),
      afterSummary(world(SHUT, { partial: true })),
      afterSummary(world(SHUT, { linked: pullOf({ omitted: 5 }) })),
      afterSummary(world(issueOf({ state: 'CLOSED', total: 1 }))),
      afterSummary(
        world(crowded, { historyError: true, partial: true, linked: pullOf({ omitted: 3 }) }),
      ),
    ]).toStrictEqual([
      '',
      warning(stale),
      warning(partial),
      warning(omitted),
      warning(many),
      warning(`${stale} ${partial} ${omitted} ${many}`),
    ]);
    const family = issueOf({
      state: 'CLOSED',
      blockers: [WAITS_FOR, ELSEWHERE],
      parent: ELSEWHERE,
      related: [{ ...WAITS_FOR, number: 9 }, WAITS_FOR],
      children: [WAITS_FOR, ELSEWHERE],
      total: 2,
    });
    expect(afterSummary(world(family, { linked: pullOf() }))).toBe(
      [
        relation('Waiting on', [WAITS_ROW, ELSEWHERE_ROW]),
        relation('Parent', [ELSEWHERE_ROW]),
        relation('Related work', [WAITS_ROW]),
        `<details><summary>Child issues · 2</summary>${relation('Open a child journey', [WAITS_ROW, ELSEWHERE_ROW])}</details>`,
      ].join(''),
    );
    const owner = issueOf({
      blockers: [WAITS_FOR],
      parent: ELSEWHERE,
      children: [WAITS_FOR, ELSEWHERE],
      total: 2,
    });
    const closing = pullOf({ state: 'CLOSED', related: [{ ...WAITS_FOR, number: 7 }, WAITS_FOR] });
    expect(afterSummary(world(closing, { linked: owner }), '#/journey/9')).toBe(
      [
        relation('Waiting on', [WAITS_ROW]),
        relation('Parent', [ELSEWHERE_ROW]),
        relation('Related work', [WAITS_ROW]),
        `<details><summary>Child issues · 2</summary>${relation('Open a child journey', [WAITS_ROW, ELSEWHERE_ROW])}</details>`,
      ].join(''),
    );
  });
});

const COMPLETED = '<span style="color:var(--ok)">● Completed</span>';
const IN_PROGRESS = '<span style="color:var(--blue)">● In progress</span>';
const BRANCHES_NOTE =
  '<p class="meta">These branches describe the workflow. A blocker can prevent the next step from starting.</p>';

function mapMark(tones: string): string {
  return `[map]<div class="map-legend" aria-label="Diagram key">${tones}</div>`;
}

function head(number: number, url: string, tags: readonly string[], title = TITLE): string {
  const spans = tags.map((tag) => `<span>${tag}</span>`).join('');
  return `<section class="box record"><div class="bar"><h2>#${String(number)} · ${title}</h2><a href="${url}" ${OUTSIDE}>GitHub ↗</a></div><div class="tags">${spans}</div>`;
}

function actual(number: number, tones: string): string {
  return `<div class="bar"><h3>Actual path</h3><a href="?#/journey/${String(number)}">All activity ↓</a></div>${mapMark(tones)}`;
}

function status(where: string, holds: string, next: string, catalog: string): string {
  return `<div class="record-status"><div><small>Where it is</small>${where}</div><div>${holdsText(holds)}<div>${nextText(next)}</div><p class="meta">History read ${SINCE} ago · ${catalog}</p>`;
}

function intakeText(hint: string, paths: readonly (readonly [string, string])[]): string {
  return `<section aria-label="Possible transitions"><p>${hint}</p>${mapMark(IN_PROGRESS)}${outcomeList(paths)}</section>`;
}

function emptyRecord(number: number): string {
  return `<div class="record-grid"><section><div class="bar"><h3>Recorded path</h3><a href="?#/journey/${String(number)}">Full history</a></div><p class="meta">Choose a point to see what happened until the next one.</p><nav class="record-path" aria-label="Recorded milestones"></nav></section><section><h3>All activity · 0</h3>${filters('all').replaceAll('journey/7', `journey/${String(number)}`)}<p class="meta">Newest first · Times in UTC</p><ol class="record-events">${NO_MATCH}</ol></section></div>`;
}

describe('whole item pages', () => {
  it('[FIV-09] [regression] renders an open issue, a merged PR, a tracking issue and a lone PR', () => {
    const active = staged('code-review', {
      events: [claimed(0, { step: 'review-the-code' })],
    });
    const linked = pullOf({ title: TITLE, checks: 'SUCCESS', review: 'APPROVED' });
    const catalog = catalogOf([openIssue(7, active.labels)]);
    const graph = forks(
      'code-review',
      'Delivery',
      '',
      'review-the-code',
      { 'code-review': 1 },
      { kind: 'Refactors', detail: 'Overview' },
    );
    expect(masked(page(world(active, { linked, catalog })))).toBe(
      [
        head(7, ISSUE_URL, ['Issue', 'OPEN', 'Delivery', 'Refactors', 'stage:code-review']),
        `<p>Linked PR · <a href="?#/journey/9">#9 · ${TITLE}</a></p>`,
        actual(7, `${COMPLETED}${IN_PROGRESS}`),
        status(
          '<b>Code review</b>luna · review-the-code<p>PR #9 · OPEN · Checks SUCCESS · APPROVED</p>',
          'No blocker reported in the available data.',
          'luna has the reservation. Watch for a handoff or a release.',
          `Picker snapshot ${SINCE} ago`,
        ),
        '<h3>What can happen next</h3>',
        masked(markup(graph)),
        markup(stageGuide('code-review', 'Delivery')),
        markup(stepGuide(routeSteps('code-review'), false)),
        '</section>',
        '<div class="record-grid"><section><div class="bar"><h3>Recorded path</h3><a href="?#/journey/7">Full history</a></div><p class="meta">Choose a point to see what happened until the next one.</p><nav class="record-path" aria-label="Recorded milestones">',
        stopLink(0, 'Code review · review the code', ''),
        `</nav></section><section><h3>All activity · 1</h3>${filters('all')}<p class="meta">Newest first · Times in UTC</p><ol class="record-events">${card(0, 'Claimed the work')}</ol></section></div>`,
      ].join(''),
    );
    const merged = pullOf({ state: 'MERGED', labels: ['scope:tools'] });
    expect(masked(page(world(merged), '#/journey/9'))).toBe(
      [
        head(9, PULL_URL, ['PR', 'MERGED', 'Delivery', 'Refactors', 'scope:tools']),
        actual(9, COMPLETED),
        status(
          '<b>MERGED</b><p>PR #9 · MERGED</p>',
          'Finished or closed.',
          MERGED_TEXT,
          'Picker report unavailable',
        ),
        '</section>',
        emptyRecord(9),
      ].join(''),
    );
    const epic = issueOf({
      labels: ['epic'],
      total: 2,
      completed: 1,
      children: [WAITS_FOR, ELSEWHERE],
    });
    const listedEpic = { ...openIssue(7, epic.labels), checked: true };
    expect(masked(page(world(epic, { catalog: catalogOf([listedEpic]) })))).toBe(
      [
        head(7, ISSUE_URL, ['Issue', 'OPEN', 'Tracking', 'Refactors', 'epic']),
        '<p><b>1 of 2 child issues closed</b></p><progress value="1" max="2"></progress>',
        actual(7, IN_PROGRESS),
        status(
          '<b>Tracking work</b>',
          '<p class="danger">1 unfinished child issues</p>',
          CHILDREN_TEXT,
          `Picker snapshot ${SINCE} ago · On the picker shortlist`,
        ),
        `<h3>What can happen next</h3>${BRANCHES_NOTE}`,
        intakeText(CHILDREN_TEXT, OPEN_CHILDREN),
        '</section>',
        `<details><summary>Child issues · 2</summary>${relation('Open a child journey', [WAITS_ROW, ELSEWHERE_ROW])}</details>`,
        emptyRecord(7),
      ].join(''),
    );
    expect(masked(page(world(pullOf()), '#/journey/9'))).toBe(
      [
        head(9, PULL_URL, ['PR', 'OPEN', 'Unclassified', 'Refactors']),
        actual(9, IN_PROGRESS),
        status(
          '<b>Open PR</b><p>PR #9 · OPEN</p>',
          'No blocker reported in the available data.',
          UNSTAGED_PULL_TEXT,
          'Picker report unavailable',
        ),
        '<h3>What can happen next</h3>',
        intakeText(UNSTAGED_PULL_TEXT, PULL_PATHS),
        '</section>',
        emptyRecord(9),
      ].join(''),
    );
    const feature = 'feat(core): a sample';
    const request = pullOf({ title: feature, labels: ['scope:tools'] });
    const reviewed = world(request, { linked: active, catalog });
    const tags = ['PR', 'OPEN', 'Delivery', 'Refactors', 'stage:code-review', 'scope:tools'];
    expect(masked(page(reviewed, '#/journey/9'))).toBe(
      [
        head(9, PULL_URL, tags, feature),
        `<p>Linked Issue · <a href="?#/journey/7">#7 · ${TITLE}</a></p>`,
        actual(9, `${COMPLETED}${IN_PROGRESS}`),
        status(
          '<b>Code review</b>luna · review-the-code<p>PR #9 · OPEN</p>',
          'No blocker reported in the available data.',
          'luna has the reservation. Watch for a handoff or a release.',
          `Picker snapshot ${SINCE} ago`,
        ),
        '<h3>What can happen next</h3>',
        masked(markup(graph)),
        markup(stageGuide('code-review', 'Delivery')),
        markup(stepGuide(routeSteps('code-review'), false)),
        '</section>',
        '<div class="record-grid"><section><div class="bar"><h3>Recorded path</h3><a href="?#/journey/9">Full history</a></div><p class="meta">Choose a point to see what happened until the next one.</p><nav class="record-path" aria-label="Recorded milestones">',
        stopLink(0, 'Code review · review the code', '').replace('journey/7', 'journey/9'),
        `</nav></section><section><h3>All activity · 1</h3>${filters('all').replaceAll('journey/7', 'journey/9')}<p class="meta">Newest first · Times in UTC</p><ol class="record-events">${card(0, 'Claimed the work')}</ol></section></div>`,
      ].join(''),
    );
    expect(mapsOf(reviewed, '#/journey/9')).toStrictEqual([
      {
        items: [
          {
            ...trailStep(0, 'Code review · review the code'),
            href: '?moment=0#/journey/9',
          },
          lastNode('Now · Code review'),
        ],
      },
      branchProps({ step: 'review-the-code', counts: { 'code-review': 1 } }),
    ]);
    expect([
      standingOf(linkedTo('code-review', { queued: true })),
      standingOf(linkedTo('code-review', { review: 'CHANGES_REQUESTED' })),
    ]).toStrictEqual([
      standingText('Code review', '<p>PR #9 · OPEN · Queued</p>'),
      standingText('Code review', '<p>PR #9 · OPEN · CHANGES REQUESTED</p>'),
    ]);
    const shortlisted = { ...openIssue(7, []), checked: true };
    const shut = page(world(SHUT, { catalog: catalogOf([shortlisted]) }));
    expect(cut(shut, '<p class="meta">History read', '</p>')).toBe(
      `<p class="meta">History read ${SINCE} ago · Picker snapshot ${SINCE} ago</p>`,
    );
  });
});

describe('names with no known entry', () => {
  it('[FIV-10] [regression] shows an unknown or inherited name as text and never a function', () => {
    const labelled = [staged('unheard'), staged('constructor')];
    expect(
      labelled.map((entry) => [
        whereOf(world(entry)),
        nextOf(world(entry)),
        mapsOf(world(entry))[0],
      ]),
    ).toStrictEqual(
      ['unheard', 'unknown stage'].map((name) => [
        whereText(name),
        nextText(UNKNOWN_TEXT),
        { items: [lastNode(`Now · ${name}`)] },
      ]),
    );
    const names = ['constructor', 'toString'];
    const seen = names.map((name) => {
      const events = [
        claimed(0, { stage: name, step: 'review-the-code' }),
        claimed(1, { stage: name }),
        moment(2, `Added stage:${name}`, { group: 'stage' }),
      ];
      const ws = world(staged('green', { events }));
      return [mapsOf(ws)[0], cut(page(ws), '<nav class="record-path"', '</nav>')];
    });
    expect(seen).toStrictEqual(
      names.map((name) => [
        {
          items: [
            trailStep(0, `${name} · review the code`),
            trailStep(1, `${name} · reserved`),
            trailStep(2, name),
            lastNode('Now · Implementation'),
          ],
        },
        `<nav class="record-path" aria-label="Recorded milestones">${[
          stopLink(0, `${name} · review the code`, ''),
          stopLink(1, 'Claimed the work', ''),
          stopLink(2, name, ''),
        ].join('')}</nav>`,
      ]),
    );
  });
});
