import { describe, it, expect } from '@rstest/core';
import { boardPull } from '@better-effect/zf-job-contract/testkit';
import { sampleIssue, samplePull, sampleSnapshot, SAMPLE_TIME } from '@better-effect/zf-testkit';
import type { ItemSnapshot, TrackerComment } from '@better-effect/zf-model';
import { ok } from '@better-effect/kernel';
import { labelDiffers } from '../src/label-differs.ts';
import { optionProblems, optionsOf } from '../src/options.ts';
import type { RecordEntry } from '../src/store.ts';
import { storeOf, EMPTY_STORE } from '../src/store.ts';
import {
  fileOf,
  rig,
  hoursAgo,
  HOUR,
  said,
  sentOf,
  SESSION_GAP,
  signNames,
  traces,
} from './support/rig.ts';
import type { Item, Rig } from './support/rig.ts';
function recordsOf(records: Readonly<Record<string, RecordEntry>> | undefined) {
  return records ?? {};
}
const GREEN = 'GREEN READY round=1 worker=w model=m sha=abc';
const enabled = { sendsLabelDiffers: true };
const closed = { number: 99, open: false, labels: ['kind:decision'] };
const claim = () =>
  said(
    `CLAIM stage=green worker=w model=m lease-until=${hoursAgo(-0.2)} step=code head=${'1'.repeat(40)} run=w@c`,
    0.01,
  );
const item = (number = 7, comments: readonly TrackerComment[] = [said(GREEN, 3)]): Item => ({
  number,
  comments,
});
function check(
  label: string,
  notes: readonly TrackerComment[],
  patch: Partial<ItemSnapshot> = {},
  now = SAMPLE_TIME,
) {
  const snapshot = sampleSnapshot({
    issue: sampleIssue({ number: 7, labels: [`stage:${label}`] }),
    issueComments: notes,
    ...patch,
  });
  return labelDiffers({ snapshot, label, now });
}
const approval = 'VERDICT: APPROVED\nstage=code-review sha=abc';
function approved(hours: number) {
  const note = said(approval, hours);
  return samplePull(12, {
    headSha: 'abc',
    branch: 'issue-7',
    body: 'Closes #7',
    reviews: [{ ...note, submittedAt: note.createdAt, state: 'APPROVED', commitId: 'abc' }],
  });
}
const on = () => rig({ items: [item()], options: enabled });
const list = (n: number) => Array.from({ length: n }, (_, i) => item(i + 1));
describe('heal compares the label with trusted stage history', () => {
  it('[HRN-01] waits one full hour', () => {
    expect(check('green', [said(GREEN)], {}, SAMPLE_TIME - 1)).toBe(false);
    expect(check('green', [said(GREEN)])).toBe(true);
  });
  it('[HRN-02] agreement in each work stage is quiet', () => {
    for (const stage of [
      'plan',
      'plan-review',
      'red',
      'red-review',
      'green',
      'code-review',
      'merge',
    ]) {
      expect(check(stage, [said(`ANSWER (owner): stage=${stage}`, 3)])).toBe(false);
    }
  });
  it('[HRN-03] recognizes only the matching transition and only while it is latest', () => {
    for (const [text, label] of [
      ['PLAN FILES ADDED: patch', 'green'],
      ['PLAN FILES ADDED: patch', 'red'],
      ['SYNC x: news', 'plan'],
      ['PLAN AMENDMENT', 'plan-review'],
      ['SETTLED by owner', 'plan'],
    ] as const) {
      const notes = [said(GREEN, 4), said(text, 3)];
      expect(check(label, notes)).toBe(false);
      expect(check('merge', notes)).toBe(true);
      expect(check(label, [...notes, said('QUESTION Q1: next?', 2)])).toBe(true);
    }
  });
  it('[HRN-04] skips active work, holds and ambiguous stages', () => {
    expect(check('green', [said(GREEN, 4), claim()])).toBe(false);
    expect(check('green', [said(GREEN)], { claimRefs: ['claim/green-7'] })).toBe(false);
    for (const extra of ['wait:owner', 'stage:red'])
      expect(
        check('green', [said(GREEN)], { issue: sampleIssue({ labels: ['stage:green', extra] }) }),
      ).toBe(false);
  });
  it('[HRN-05] no record gives no sign', () => {
    expect(check('green', [])).toBe(false);
  });
  it('[HRN-06] an unavailable pull or its comments gives no verdict', async () => {
    for (const fail of ['pull', 'comments'] as const) {
      const r = on();
      r.board.pulls = [{ ...boardPull(12, 7), headSha: 'abc' }];
      if (fail === 'comments')
        r.tracker.pull = () => async () => {
          r.tracker.failNext('comments', 'ambiguous-write');
          return Promise.resolve(ok(approved(28)));
        };
      else r.tracker.failNext('pull', 'ambiguous-write');
      const { plan } = await r.pass();
      expect(plan.kind).toBe('done');
      expect(JSON.stringify(plan)).toContain('1 record');
    }
  });
  it('[HRN-07] observes by default and sends only by option', async () => {
    expect(JSON.stringify((await rig({ items: [item()] }).pass()).plan)).toContain(
      'label-differs: 1 (#7)',
    );
    expect(fileOf((await on().pass()).plan).hits[0]?.signs).toMatchObject([
      { sign: 'label-differs' },
    ]);
  });
  it('[HRN-08] scans 30 then the remaining issue', async () => {
    const r = rig({ items: list(31) });
    await r.pass();
    expect(Object.keys(recordsOf(storeOf(r.stored.value).records))).toHaveLength(30);
    await r.pass();
    expect(Object.keys(recordsOf(storeOf(r.stored.value).records))).toHaveLength(31);
  });
  it('[HRN-09] reads records without tracker writes', async () => {
    const r = on();
    expect((await r.pass()).plan.kind).toBe('ask-model');
    expect(
      r.tracker.calls.map((c) => c.method).filter((m) => !['comments', 'heldItems'].includes(m)),
    ).toStrictEqual([]);
  });
  it('[HRN-10] an observed difference cannot restart a completed sign', async () => {
    const r = rig({ items: [item(7, [said(GREEN, 3), ...traces(6)])] });
    await r.completedPass();
    expect(JSON.stringify(await r.completedPass())).toContain('label-differs: 1');
  });
  it('[HRN-11] upgrades an old store without resetting marks', () => {
    const read = { a: { step: 2, seenAt: 1 } };
    expect(
      storeOf({
        version: 1,
        read,
        facts: {},
        loneRefs: [],
        weeklyAt: null,
        sessionAt: 8,
        sent: null,
      }),
    ).toMatchObject({ read, sessionAt: 8, records: {} });
  });
  it('[HRN-12] refuses closed, mislabeled and unknown work and ignores an untrusted answer', () => {
    expect(
      check('green', [said(GREEN)], {
        issue: sampleIssue({ state: 'closed', labels: ['stage:green'] }),
      }),
    ).toBe(false);
    expect(check('green', [said(GREEN)], { issue: sampleIssue({ labels: ['stage:red'] }) })).toBe(
      false,
    );
    expect(check('other', [said(GREEN)])).toBe(false);
    expect(check('green', [said(GREEN, 3), said('ANSWER (owner): stage=green', 2, false)])).toBe(
      true,
    );
  });
  it('[HRN-13] ages answers, staged settlements and pull reviews', () => {
    for (const text of ['ANSWER (owner): stage=red', 'SETTLED by owner stage=red']) {
      expect(check('green', [said(GREEN, 3), said(text, 0.5)])).toBe(false);
      expect(check('green', [said(GREEN, 3), said(text, 1)])).toBe(true);
    }
    expect(check('green', [said(GREEN, 3)], { pull: approved(0.5) })).toBe(false);
  });
  it('[HRN-14] excuses only a closed decision blocker in plan', () => {
    expect(check('plan', [said(GREEN)], { blockers: [closed] })).toBe(false);
    expect(check('green', [said(GREEN)], { blockers: [closed] })).toBe(true);
    expect(check('plan', [said(GREEN)], { blockers: [{ ...closed, open: true }] })).toBe(true);
    expect(check('plan', [said(GREEN)], { blockers: [{ ...closed, labels: [] }] })).toBe(true);
  });
  it('[HRN-15] skips ambiguous PRs, cut passes and unread blockers', async () => {
    const r = on();
    r.board.pulls = [boardPull(12, 7), boardPull(13, 7)];
    expect((await r.pass()).plan.kind).toBe('done');
    expect((await on().pass({ mayGoOn: () => false })).plan.kind).toBe('done');
    const p = rig({ items: [{ ...item(), labels: ['stage:plan'] }], options: enabled });
    p.tracker.failNext('dependencies', 'ambiguous-write');
    expect(JSON.stringify((await p.pass()).plan)).toContain('1 record');
  });
});

describe('the record cache and the label-differs mark', () => {
  it('[HRN-16] refreshes only changed pulls and skips an unrelated pull with no stage marker', async () => {
    const r = rig({ items: [item(), item(8, [])] });
    let reads = 0;
    r.tracker.pull = () => async () => {
      reads++;
      return Promise.resolve(ok(approved(28)));
    };
    const pull = { ...boardPull(12, 7), updatedAt: hoursAgo(3), headSha: 'abc' };
    r.board.pulls = [pull, boardPull(14, 8)];
    await r.pass();
    await r.pass();
    expect(reads).toBe(1);
    r.board.pulls = [{ ...pull, updatedAt: hoursAgo(2) }];
    await r.pass();
    expect(reads).toBe(2);
  });
  it('[HRN-17] a ref or current label supersedes a cached mismatch', async () => {
    const r = rig({ items: [item()] });
    await r.pass();
    r.board.claimRefs = ['claim/green-7'];
    expect(JSON.stringify(await r.pass())).not.toContain('label-differs: 1');
    r.board.claimRefs = [];
    r.set([{ ...item(), labels: ['stage:code-review'] }]);
    expect(JSON.stringify(await r.pass())).not.toContain('label-differs: 1');
    expect(recordsOf(storeOf(r.stored.value).records)['7']?.stage).toBe('code-review');
    const unread = rig({ items: [item()] });
    expect(JSON.stringify(await unread.pass())).toContain('label-differs: 1');
    unread.touch(7, ['stage:plan']);
    unread.tracker.failNext('dependencies', 'ambiguous-write');
    const summary = JSON.stringify(await unread.pass());
    expect(summary).toContain('1 records not read');
    expect(summary).not.toContain('label-differs');
  });
  it('[HRN-18] spends a mark once and forgets it on agreement', async () => {
    const r = on();
    expect((await r.completedPass()).kind).toBe('ask-model');
    expect((await r.completedPass()).kind).toBe('done');
    r.touch(7, ['stage:code-review']);
    await r.completedPass();
    r.touch(7, ['stage:green']);
    expect((await r.completedPass()).kind).toBe('ask-model');
    r.touch(7, ['stage:red']);
    expect((await r.completedPass()).kind).toBe('ask-model');
    r.touch(7, ['stage:green']);
    expect((await r.completedPass()).kind).toBe('ask-model');
  });
  it('[HRN-19] sorts the observed numbers and the existing hits first', async () => {
    const items = [item(19), item(1), item(5)];
    expect(JSON.stringify(await rig({ items }).pass())).toContain('label-differs: 3 (#1, #5, #19)');
    const r = rig({ items: [...items, item(20, traces(6))], options: enabled });
    expect(fileOf((await r.pass()).plan).hits[0]?.issue).toBe(20);
    const unmarked = { ...item(30, []), labels: ['stage:code-review'] };
    const other = await rig({ items: [item(1), unmarked], options: enabled }).pass();
    expect(signNames(other.plan, 30)).toStrictEqual(['marker-missing']);
    expect(sentOf(other.plan)).toStrictEqual([30, 1]);
    const loops = [item(40, [said(GREEN, 3), ...traces(6)]), item(2, traces(6))];
    const same = await rig({ items: loops, options: enabled }).pass();
    expect(signNames(same.plan, 40)).toStrictEqual(['label-differs', 'too-many-runs']);
    expect(sentOf(same.plan)).toStrictEqual([2, 40]);
  });
  it('[HRN-20] the last unread issue precedes changes to the first thirty', async () => {
    const r = rig({ items: list(31) });
    await r.pass();
    r.set(list(31).map((i) => ({ ...i, updatedAt: hoursAgo(0.1) })));
    await r.pass();
    expect(Object.keys(recordsOf(storeOf(r.stored.value).records))).toHaveLength(31);
  });
  it('[HRN-21] requires a boolean switch and rejects malformed records', () => {
    expect(optionProblems({ sendsLabelDiffers: 'yes' })).not.toHaveLength(0);
    expect(optionsOf(undefined).sendsLabelDiffers).toBe(false);
    expect(
      storeOf({ ...EMPTY_STORE, sessionAt: 7, records: { 7: { since: 'yesterday' } } }),
    ).toStrictEqual(EMPTY_STORE);
  });
  it('[HRN-22] rechecks decision blockers for a stored plan difference', async () => {
    const r = rig({ items: [{ ...item(), labels: ['stage:plan'] }] });
    let open = true;
    r.tracker.dependencies = () => async () => Promise.resolve(ok([{ ...closed, open }]));
    expect(JSON.stringify(await r.pass())).toContain('label-differs: 1');
    open = false;
    expect(JSON.stringify(await r.pass())).not.toContain('label-differs: 1');
  });
  it('[HRN-23] starts with the most recently touched unread issue', async () => {
    const r = rig({ items: list(31).map((i) => ({ ...i, updatedAt: hoursAgo(32 - i.number) })) });
    await r.pass();
    const records = recordsOf(storeOf(r.stored.value).records);
    expect(records['31']).toBeDefined();
    expect(records['1']).toBeUndefined();
  });
  it('[HRN-24] [regression] an open dependency prevents hotfix intake', () => {
    const issue = sampleIssue({
      labels: ['stage:green', 'priority:hotfix'],
      createdAt: hoursAgo(3),
    });
    expect(check('green', [], { issue, blockers: [{ ...closed, open: true }] })).toBe(false);
    expect(check('green', [], { issue })).toBe(true);
  });
  it('[HRN-25] [regression] an unjudged record retains its mark on a failed read', async () => {
    const r = on();
    expect((await r.completedPass()).kind).toBe('ask-model');
    r.touch(7, ['stage:plan']);
    r.tracker.failNext('dependencies', 'ambiguous-write');
    await r.completedPass();
    expect(Object.keys(storeOf(r.stored.value).read).some((k) => k.includes('label-differs'))).toBe(
      true,
    );
  });
  it('[HRN-26] waits 24 hours after approval even when reusing the cached decision', async () => {
    const notes = [said(GREEN, 30)];
    const pull = approved(24);
    expect(check('code-review', notes, { pull }, SAMPLE_TIME - 1)).toBe(false);
    expect(check('code-review', notes, { pull })).toBe(true);
    expect(check('green', notes, { pull: approved(2) })).toBe(true);
    expect(check('code-review', [said('RED READY round=1 worker=w model=m sha=abc', 3)])).toBe(
      true,
    );
    const r = rig({
      items: [{ ...item(7, notes), labels: ['stage:code-review'] }],
      options: enabled,
    });
    r.board.pulls = [{ ...boardPull(12, 7), headSha: 'abc', updatedAt: hoursAgo(5) }];
    r.tracker.pull = () => async () => Promise.resolve(ok(approved(23)));
    expect((await r.pass()).plan.kind).toBe('done');
    await r.clock.advance(HOUR);
    expect((await r.pass()).plan.kind).toBe('ask-model');
  });
  it('[HRN-27] a temporary hold preserves the report across a subsequent release', async () => {
    const pulls = [boardPull(12, 7), boardPull(13, 7)];
    const lease = `lease-until=${hoursAgo(-4.5)} step=code head=${'1'.repeat(40)} run=w@d`;
    const held = said(`CLAIM stage=green worker=w model=m ${lease}`, -4);
    const holds: readonly (readonly [string, (r: Rig) => void, (r: Rig) => void])[] = [
      [
        'wait:owner',
        (r) => {
          r.touch(7, ['stage:green', 'wait:owner']);
        },
        (r) => {
          r.touch(7, ['stage:green']);
        },
      ],
      [
        'a live claim',
        (r) => {
          r.add(7, [held]);
        },
        () => undefined,
      ],
      [
        'a claim ref',
        (r) => {
          r.board.claimRefs = ['claim/green-7'];
        },
        (r) => {
          r.board.claimRefs = [];
        },
      ],
      [
        'a second pull request',
        (r) => {
          r.board.pulls = pulls;
        },
        (r) => {
          r.board.pulls = [];
        },
      ],
    ];
    for (const [hold, comes, goes] of holds) {
      const r = on();
      expect((await r.completedPass()).kind, hold).toBe('ask-model');
      comes(r);
      expect(JSON.stringify(await r.completedPass()), hold).not.toContain('label-differs: 1');
      await r.clock.advance(SESSION_GAP);
      goes(r);
      const after = await r.completedPass();
      expect(after.kind, hold).toBe('done');
      expect(JSON.stringify(after), hold).toContain('label-differs: 1');
    }
  });
});

it('[HRN-28] leaves a fresh claim out when refreshing an otherwise unchanged plan', async () => {
  const r = rig({ items: [{ ...item(), labels: ['stage:plan'] }] });
  expect(JSON.stringify(await r.pass())).toContain('label-differs: 1');
  r.tracker.addComment(7, claim());
  expect(JSON.stringify(await r.pass())).not.toContain('label-differs: 1');
});
it('[HRN-29] [regression] does not infer hotfix intake for a markerless issue with a pull', async () => {
  const r = rig({ items: [{ ...item(7, []), labels: ['stage:green', 'priority:hotfix'] }] });
  r.board.pulls = [boardPull(12, 7)];
  expect(JSON.stringify(await r.pass())).not.toContain('label-differs: 1');
  expect(r.tracker.calls.some((c) => c.method === 'pull')).toBe(false);
});
it('[HRN-30] ages approval and subsequent answers independently', () => {
  const pull = approved(26);
  expect(
    check('code-review', [said(GREEN, 28), said('ANSWER (owner): stage=merge', 2)], { pull }),
  ).toBe(true);
  expect(
    check('code-review', [said(GREEN, 28), said('ANSWER (owner): stage=merge', 0.5)], { pull }),
  ).toBe(false);
});
it('[HRN-31] processes a changed record before refreshing unchanged hotfixes', async () => {
  const hot = list(30).map((i) => ({ ...i, labels: ['stage:green', 'priority:hotfix'] }));
  const r = rig({ items: [...hot, { ...item(31), updatedAt: hoursAgo(5) }] });
  await r.pass();
  await r.pass();
  r.set([...hot, { ...item(31), updatedAt: hoursAgo(3) }]);
  await r.pass();
  expect(recordsOf(storeOf(r.stored.value).records)['31']?.updatedAt).toBe(hoursAgo(3));
});

it('[HRN-32] does not let thirty markerless pulls starve an older issue', async () => {
  const items = list(30).map((i) => item(i.number, []));
  const r = rig({ items: [...items, { ...item(31), updatedAt: hoursAgo(5) }] });
  r.board.pulls = items.map((i) => ({
    ...boardPull(100 + i.number, i.number),
    updatedAt: hoursAgo(2),
  }));
  await r.pass();
  expect(JSON.stringify(await r.pass())).toContain('label-differs: 1 (#31)');
  expect(r.tracker.calls.some((c) => c.method === 'pull')).toBe(false);
});

it('[HRN-33] reevaluates a plan mismatch when a decision blocker reopens', async () => {
  const r = rig({ items: [{ ...item(), labels: ['stage:plan'] }] });
  let open = false;
  r.tracker.dependencies = () => async () => Promise.resolve(ok([{ ...closed, open }]));
  expect(JSON.stringify(await r.pass())).not.toContain('label-differs: 1');
  open = true;
  expect(JSON.stringify(await r.pass())).toContain('label-differs: 1');
});
it('[HRN-34] rotates failed reads behind issues never inspected and recovers after the outage', async () => {
  const plans = list(30).map((i) => ({ ...i, labels: ['stage:plan'] }));
  const r = rig({ items: [...plans, { ...item(31), updatedAt: hoursAgo(5) }] });
  for (let i = 0; i < 60; i++) r.tracker.failNext('dependencies', 'ambiguous-write');
  expect(JSON.stringify(await r.pass())).toContain('30 records not read');
  expect(JSON.stringify(await r.pass())).toContain('label-differs: 1 (#31)');
  await r.pass();
  expect(JSON.stringify(await r.pass())).toContain('label-differs: 31');
});

it('[HRN-35] stops excusing a transition after a newer owner answer sets a stage', () => {
  for (const [text, label] of [
    ['PLAN FILES ADDED: patch', 'green'],
    ['SYNC x: news', 'plan'],
  ] as const) {
    const notes = [said(GREEN, 4), said(text, 3), said('ANSWER (owner): stage=red', 2)];
    expect(check(label, notes)).toBe(true);
  }
});
