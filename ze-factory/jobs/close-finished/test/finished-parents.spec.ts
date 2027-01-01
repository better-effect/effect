import { describe, it, expect } from '@rstest/core';
import type { ParentIssue, SubIssue } from '@better-effect/zf-ports';
import { SAMPLE_TIME } from '@better-effect/zf-testkit';
import { checklistOf } from '../src/checklist.ts';
import { closeFinishedJob } from '../src/job.ts';
import {
  claimed,
  closedNumbers,
  comment,
  iso,
  MINUTE,
  rigOf,
  value,
  writes,
} from './fixtures/close-rig.ts';
import type { Item, Over, Rig } from './fixtures/close-rig.ts';

const REST = 48 * 60 * MINUTE;
const old = iso(SAMPLE_TIME - REST);
const child = (number: number, patch: Partial<SubIssue> = {}): SubIssue => ({
  number,
  open: false,
  reason: 'completed',
  closedAt: old,
  ...patch,
});
const children = [child(100), child(101, { reason: 'not planned' })];
const epic = (number = 1, body = '', labels = ['epic'], subIssues = 2): ParentIssue => ({
  number,
  body,
  labels,
  title: 'Work',
  subIssues,
});
function rig(
  parent = epic(),
  rows: readonly SubIssue[] = children,
  extras: readonly Item[] = [],
  over: Over = {},
) {
  return rigOf([parent, ...extras], {
    finishedParents: [parent],
    subIssues: { [parent.number]: rows },
    ...over,
  });
}
function many(count: number) {
  const parents = Array.from({ length: count }, (_, i) => epic(i + 1));
  return rigOf(parents, {
    finishedParents: parents,
    subIssues: Object.fromEntries(parents.map((p) => [p.number, children])),
  });
}
const note = (r: Rig) => r.tracker.commentsOf(1).at(-1)?.body;
const only = (body: string) => ({ comments: { 1: [comment(1, body)] } });
const finished =
  'Finished: all 2 sub-issues of this epic are closed.\n- #100 (completed)\n- #101 (not planned)';
const boxes = Array.from({ length: 15 }, (_, i) => `- [ ] #${String(3259 + i)} · Process`).join(
  '\n',
);
const firstLine =
  'After each merged child, measure the baseline numbers of the epic again on a window of the same length.';
const integration = `<!-- ai-sdlc-review:T1 -->\nParent #3245\n\nProcess changes first. Each child changes documents only, and a person merges its PR.\n## Children\n${boxes}\n## Integration checks\n\n${firstLine} Keep the change when the numbers do not get worse.\n\nClose after every child has evidence.`;
const linked =
  '- [ ] #3276 · Coordinate with #3059, #3108, #3115, #3122 and PRs #3075 and #3112 before moving files';
const done = async (r: Rig) => {
  await r.pass();
  return closedNumbers(r).length === 1;
};
const item = (number: number, state: 'closed' | 'open'): Item => ({ number, state, title: 'Task' });

describe('checklists: unit tests generated from this BDD description: Given a tracker issue body, When the job reads its checklist, Then it sees each task on its own line and resolves local references', () => {
  it('[CFC-01] all fifteen empty boxes of the integration epic count (valid)', () => {
    expect(checklistOf(integration)).toStrictEqual(
      Array.from({ length: 15 }, (_, i) => ({ ticked: false, issues: [3259 + i] })),
    );
  });
  it('[CFC-02] a local sub-issue takes precedence over incidental references (valid)', async () => {
    expect(checklistOf(linked)).toStrictEqual([
      { ticked: false, issues: [3276, 3059, 3108, 3115, 3122, 3075, 3112] },
    ]);
    expect(await done(rig(epic(1, linked), [child(3276), child(3275)], [item(3115, 'open')]))).toBe(
      true,
    );
  });
  it('[CFC-03] unnamed boxes require a tick (valid, invalid)', () => {
    expect(checklistOf('- [ ] test\n- [x] ship')).toStrictEqual([
      { ticked: false, issues: [] },
      { ticked: true, issues: [] },
    ]);
  });
  it('[CFC-04] code, quote and comment lines count, while inline prose is ignored (valid, invalid)', () => {
    expect(
      checklistOf('~~~\n- [ ] test\n~~~\n> - [ ] test\n<!--\n- [ ] test\n-->\nprose [ ]'),
    ).toHaveLength(3);
  });
  it('[CFC-05] nested items and Windows endings preserve their tick (valid)', () => {
    expect(checklistOf('  * [X] #2\r\n    - [x] #4')).toStrictEqual([
      { ticked: true, issues: [2] },
      { ticked: true, issues: [4] },
    ]);
  });
  it('[CFC-06] an external number never identifies a local issue (invalid)', () => {
    expect(checklistOf('- [ ] other/repo#5')).toStrictEqual([{ ticked: false, issues: [] }]);
  });
  it('[CFC-07] empty body has no items (valid)', () => {
    expect(checklistOf('')).toStrictEqual([]);
  });
  it('[CFC-08] every named non-child must be closed (invalid, valid)', async () => {
    const p = epic(1, '- [ ] after #100, build #200');
    for (const state of ['open', 'closed'] as const)
      expect(
        await done(rig(p, [child(3), child(4)], [item(100, 'closed'), item(200, state)])),
      ).toBe(state === 'closed');
  });
  it('[CFC-09] ordered and unordered lists count (valid)', () => {
    expect(checklistOf('+ [ ] a\n1. [ ] b\n12) [ ] c\n* [X] d')).toHaveLength(4);
  });
  it('[CFC-10] malformed boxes are ignored (invalid)', () => {
    expect(checklistOf('-[ ] a\n- [] b\n- [y] c\n1 [ ] d')).toStrictEqual([]);
  });
  it('[CFC-11] comments at the beginning and inside the text hide nothing (valid)', () => {
    expect(
      checklistOf('<!-- ai-sdlc-review:C059 -->\n- [ ] #1\n<!-- a -->\n- [ ] #2\n<!-- b -->'),
    ).toHaveLength(2);
  });
  it('[CFC-12] dependency labels require local numbers at line start (valid, invalid)', () => {
    for (const line of [
      'Depends on #1 and #2',
      '**Blocked by:** #1, #2',
      '- **Depends on**: #1 #2',
    ])
      expect(checklistOf(line)).toStrictEqual([{ ticked: false, issues: [1, 2] }]);
    expect(checklistOf('Depends on something\nThis depends on #1')).toStrictEqual([]);
  });
});
describe('finished parents: unit tests generated from this BDD description: Given parents with closed children, When the job runs, Then it closes only an eligible epic with evidence and reports all other parents', () => {
  it('[CFM-01] the close lists each child and reason (valid)', async () => {
    const r = rig();
    expect(await r.pass()).toContain('closed 1 epics');
    expect(note(r)).toBe(finished);
    expect(closedNumbers(r)).toStrictEqual([[1, 'completed']]);
  });
  it('[CFM-02] no repeat writes (valid)', async () => {
    const r = rig();
    await r.pass();
    await r.pass();
    expect(writes(r)).toStrictEqual(['postComment', 'closeIssue']);
  });
  it('[CFM-03] an open child overrides a finished count (invalid)', async () => {
    const r = rig(epic(), [child(1), child(2, { open: true })]);
    expect(await r.pass()).toContain('left 1 epics open');
    expect(writes(r)).toStrictEqual([]);
  });
  it('[CFM-04] an unchecked task or linked open work keeps an epic open (invalid)', async () => {
    for (const body of ['- [ ] build', '- [x] #9']) {
      const r = rig(epic(1, body), children, [item(9, 'open')]);
      expect(await r.pass()).toContain('left 1 epics open');
      expect(writes(r)).toStrictEqual([]);
    }
  });
  it('[CFM-05] a standing epic stays open (invalid)', async () => {
    const r = rig(epic(1, '', ['epic', 'epic:lint']));
    expect(await r.pass()).toContain('left 1 epics open');
    expect(writes(r)).toStrictEqual([]);
  });
  it('[CFM-06] the tracker limit bars closure (invalid, valid)', async () => {
    for (const count of [99, 100])
      expect(
        await done(
          rig(
            epic(1, '', ['epic'], count),
            Array.from({ length: count }, (_, i) => child(i + 10)),
          ),
        ),
      ).toBe(count === 99);
  });
  it('[CFM-07] owner holds apply without exception (invalid)', async () => {
    const r = rig(epic(1, '', ['epic', 'wait:owner']));
    expect(await r.pass()).toContain('left 1 epics open');
    expect(writes(r)).toStrictEqual([]);
  });
  it('[CFM-08] one comment for a parent with a stage (valid)', async () => {
    const r = rig(epic(1, '', ['stage:plan']));
    expect(await r.pass()).toContain('1 parents still have a stage');
    await r.pass();
    expect(writes(r)).toStrictEqual(['postComment']);
    expect(note(r)).toBe(
      'All 2 sub-issues of this issue are closed, and it still has a stage. The job close-finished leaves it open.',
    );
  });
  it('[CFM-09] ordinary parents without a stage get no comment (invalid)', async () => {
    const r = rig(epic(1, '', []));
    expect(await r.pass()).toContain('1 parents without a stage');
    expect(writes(r)).toStrictEqual([]);
  });
  it('[CFM-10] a failed child or checklist read leaves other parents eligible (exceptional)', async () => {
    for (const method of ['subIssues', 'issue'] as const) {
      const parents = [epic(1, '- [ ] #9'), epic(2)];
      const r = rigOf([...parents, item(9, 'closed')], {
        finishedParents: parents,
        subIssues: { 1: children, 2: children },
      });
      r.tracker.failNext(method, 'outage');
      expect(await r.pass()).toContain('epics failed: #1');
      expect(closedNumbers(r)).toStrictEqual([[2, 'completed']]);
    }
  });
  it('[CFM-11] a retry uses the evidence already posted (exceptional)', async () => {
    const r = rig();
    r.tracker.failNext('closeIssue', 'outage');
    await r.pass();
    await r.pass();
    expect(writes(r)).toStrictEqual(['postComment', 'closeIssue', 'closeIssue']);
  });
  it('[CFM-12] a lost lease stops later parents (exceptional)', async () => {
    const r = many(2);
    await value(
      closeFinishedJob.prepare(r.ports, {
        ...r.kit.pass,
        mayGoOn: () => closedNumbers(r).length === 0,
      }),
    );
    expect(closedNumbers(r)).toStrictEqual([[1, 'completed']]);
  });
  it('[CFM-13] a reopened epic stays open (valid)', async () => {
    const r = rig(epic(), children, [], { reopened: [1] });
    expect(await r.pass()).toContain('left 1 epics open');
    expect(writes(r)).toStrictEqual([]);
  });
  it('[CFM-14] live claims and changed labels defer the close (exceptional)', async () => {
    const r = rig(epic(), children, [], { comments: { 1: [claimed(SAMPLE_TIME + MINUTE)] } });
    await r.pass();
    expect(writes(r)).toStrictEqual([]);
    await r.kit.clock.advance(2 * MINUTE);
    r.tracker.setLabels(1, ['epic', 'other']);
    await r.pass();
    expect(writes(r)).toStrictEqual([]);
    r.tracker.setLabels(1, ['epic']);
    expect(await done(r)).toBe(true);
  });
  it('[CFM-15] questions with or without answers need a person (invalid)', async () => {
    for (const replies of [[], [comment(2, 'ANSWER yes')]]) {
      const r = rig(epic(), children, [], {
        comments: { 1: [comment(1, 'QUESTION one'), ...replies] },
      });
      expect(await r.pass()).toContain('epics for a person: #1');
      expect(writes(r)).toStrictEqual([]);
    }
  });
  it('[CFM-16] only trusted non-run text holds an epic (invalid, valid)', async () => {
    for (const body of [
      "Please don't close this epic.",
      'Do not auto-close this.',
      'This epic must not be closed yet.',
      'Keep this epic\nopen until the release',
      'Not finished: two more sub-issues are coming.',
      'Wait with the close: I will add the docs work.',
      'Hold this one until I have looked at it.',
      'I will close this myself.',
      'Finished: no, wait.',
      'ok',
    ]) {
      expect(await done(rig(epic(), children, [], only(body)))).toBe(false);
      expect(
        await done(
          rig(epic(), children, [], { comments: { 1: [{ ...comment(1, body), trusted: false }] } }),
        ),
      ).toBe(true);
    }
    const released = comment(4, 'RELEASED stage=plan worker=a lease-until=none reason=done');
    expect(
      await done(
        rig(epic(), children, [], { comments: { 1: [claimed(SAMPLE_TIME + MINUTE), released] } }),
      ),
    ).toBe(true);
  });
  it('[CFM-17] even a comment older than the children holds (invalid)', async () => {
    const r = rig(epic(), children, [], {
      comments: { 1: [comment(1, 'old', iso(SAMPLE_TIME - REST - MINUTE))] },
    });
    expect(await r.pass()).toContain('epics for a person: #1');
    expect(writes(r)).toStrictEqual([]);
  });
  it('[CFM-18] integration work is quoted once and listed again (valid)', async () => {
    const r = rig(epic(1, integration));
    for (let i = 0; i < 2; i += 1) expect(await r.pass()).toContain('epics for a person: #1');
    expect(writes(r)).toStrictEqual(['postComment']);
    expect(note(r)).toContain('Open: `After each merged child, measure the baseline numbers');
  });
  it('[CFM-19] the previous comment permits a close when the part is gone (valid)', async () => {
    const r = rig(epic(1, integration));
    await r.pass();
    expect(
      await done(rig(epic(), children, [], { comments: { 1: r.tracker.commentsOf(1) } })),
    ).toBe(true);
  });
  it('[CFM-20] the latest close must be at least 48 hours old (invalid, valid)', async () => {
    const r = rig(epic(), [child(2), child(3, { closedAt: iso(SAMPLE_TIME - REST + MINUTE) })]);
    expect(await r.pass()).toContain('1 epics rest');
    expect(writes(r)).toStrictEqual([]);
    await r.kit.clock.advance(MINUTE);
    expect(await done(r)).toBe(true);
  });
  it('[CFM-21] a missing time keeps the parent resting (exceptional)', async () => {
    const r = rig(epic(), [child(2), { number: 3, open: false, reason: 'completed' }]);
    expect(await r.pass()).toContain('1 epics rest');
    expect(writes(r)).toStrictEqual([]);
  });
  it('[CFM-22] local children and checked work count as done (valid)', async () => {
    expect(await done(rig(epic(1, '- [ ] #100 #999\n- [x] no issue')))).toBe(true);
  });
  it('[CFM-23] blocked work never closes (invalid)', async () => {
    for (const label of ['blocked', 'wait:batch'])
      expect(await done(rig(epic(1, '', ['epic', label])))).toBe(false);
    const r = rigOf([{ ...epic(), blockedBy: 1 }], {
      finishedParents: [epic()],
      subIssues: { 1: children },
    });
    expect(await r.pass()).toContain('left 1 epics open');
    expect(writes(r)).toStrictEqual([]);
  });
  it('[CFM-24] hostile input stays in one bounded code span (invalid)', async () => {
    const r = rig(epic(1, `## Done when\n\`@octo\` ${'a'.repeat(300)}`));
    await r.pass();
    expect(note(r)).toMatch(/\nOpen: `[^`\n]{1,200}`$/u);
  });
  it('[CFM-25] a summary shows five numbers and counts the rest (valid)', async () => {
    const r = many(7);
    for (let n = 1; n <= 7; n += 1) r.tracker.addComment(n, comment(n, 'pending'));
    expect(await r.pass()).toContain('epics for a person: #1, #2, #3, #4, #5 and 2 more');
  });
  it('[CFM-26] trusted comments precede open parts (invalid)', async () => {
    const r = rig(epic(1, integration), children, [], only('pending'));
    expect(await r.pass()).toContain('epics for a person: #1');
    expect(writes(r)).toStrictEqual([]);
  });
  it('[CFM-27] surviving descendants are named once and permit closure later (invalid, valid)', async () => {
    const r = rig(epic(), [child(312, { openBelow: 3 }), child(512, { openBelow: 1 })]);
    for (let i = 0; i < 2; i += 1)
      expect(await r.pass()).toContain('epics with open issues below a closed one: #1');
    expect(writes(r)).toStrictEqual(['postComment']);
    expect(note(r)).toContain('Below: #312 (3), #512 (1)');
    expect(
      await done(rig(epic(), children, [], { comments: { 1: r.tracker.commentsOf(1) } })),
    ).toBe(true);
  });
  it('[CFM-28] too many or too few rows prevent closure (exceptional)', async () => {
    for (const count of [1, 5]) {
      const r = rig(epic(1, '', ['epic'], count));
      expect(await r.pass()).toContain('left 1 epics open');
      expect(writes(r)).toStrictEqual([]);
    }
  });
  it('[CFM-29] other repositories are distinct and named in the evidence (invalid, valid)', async () => {
    const rows = [child(100, { repository: 'other/repo' }), child(101)];
    expect(await done(rig(epic(1, '- [ ] #100'), rows, [item(100, 'open')]))).toBe(false);
    const r = rig(epic(), rows);
    expect(await done(r)).toBe(true);
    expect(note(r)).toContain('- other/repo#100 (completed)');
    expect(await done(rig(epic(), rows, [], { comments: { 1: r.tracker.commentsOf(1) } }))).toBe(
      true,
    );
  });
  it('[CFM-30] the pass reports a failed parent list and keeps earlier counts (exceptional)', async () => {
    const r = rig();
    r.tracker.failNext('finishedParents', 'outage');
    const summary = await r.pass();
    expect(summary).toContain('closed 0 events');
    expect(summary).toContain('the finished parents were not read');
    expect(writes(r)).toStrictEqual([]);
  });
  it('[CFM-31] title, dependency and exact label names affect the result (invalid, valid)', async () => {
    const r = rig({ ...epic(), title: 'Verify work' });
    expect(await r.pass()).toContain('epics for a person: #1');
    expect(await done(rig(epic(1, 'Depends on #100 and #9'), children, [item(9, 'open')]))).toBe(
      false,
    );
    expect(
      await done(rig(epic(1, '**Blocked by:** #100, #9'), children, [item(9, 'closed')])),
    ).toBe(true);
    const stage = rig(epic(1, '', ['epics', 'stage:code-review']));
    expect(await stage.pass()).toContain('1 parents still have a stage');
    expect(writes(stage)).toStrictEqual(['postComment']);
  });
});
