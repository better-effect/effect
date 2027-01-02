import { describe, it, expect } from '@rstest/core';
import { boardIssue, boardPull } from '@better-effect/zf-job-contract/testkit';
import { SAMPLE_REPOSITORY, sampleIssue } from '@better-effect/zf-testkit';
import { reportDue } from '../src/morning-report.ts';
import { storeOf } from '../src/store.ts';
import {
  morning,
  waiting,
  settlement,
  previous,
  PREVIOUS,
  SHA,
  HEADER,
} from './support/report-world.ts';
import { reportJob } from './support/report-job-world.ts';
import { ago, at, when, start, QUEUE, LOG, SWEEP, REPORT } from './support/queue-world.ts';
import { FIRST } from './support/decision-world.ts';
const day = '2026-12-18';
const ask = when(1, 8, '## Q516: Push?\nNever: person-acts');
const answer = when(2, 7, 'ANSWER (Q516, owner desk): A.');
const settled = when(3, 6, 'SETTLED by DL-217: Q516 needs no reply. `wait:owner` is removed.');
const merge = when(4, 8, `READY FOR OWNER MERGE sha=${SHA}`);
const lease = (age: number, until: number, id = 90, edited = age) => ({
  ...when(
    id,
    age,
    `JOB LEASE job=pr-care holder=octo/win/rev model=m vendor=codex lease-until=${ago(until)} run=none`,
  ),
  updatedAt: ago(edited),
});
const stored = { version: 1, waits: {} };
describe('the queue gets one trusted report after 05:00 UTC', () => {
  it('[QMR-01] includes 05:00 but not the minute before', () => {
    expect(reportDue(at(5) - 60000, [])).toBeUndefined();
    expect(reportDue(at(5), [])).toBe(day);
  });
  it('[QMR-02] a trusted report, including watch, prevents another comment', () => {
    expect(
      reportDue(at(0), [
        { ...REPORT, author: 'another', body: `MORNING REPORT ${day} (watch)\r\nmore` },
      ]),
    ).toBeUndefined();
    expect(reportDue(at(0), [{ ...REPORT, trusted: false }])).toBe(day);
    expect(reportDue(at(0), [{ ...REPORT, body: `quoted\n${HEADER}` }])).toBe(day);
  });
  it('[QMR-03] another runner or a missing store cannot repeat the report', async () => {
    const w = morning();
    await w.write();
    await w.write();
    w.stored.value = undefined;
    await w.write();
    expect(w.tracker.commentsOf(QUEUE)).toHaveLength(2);
  });
  it('[QMR-04] an unread queue does not advance the day', async () => {
    const w = morning();
    w.tracker.failNext('comments', 'ambiguous-write');
    await w.write();
    expect(w.tracker.commentsOf(QUEUE)).toHaveLength(1);
    expect(storeOf(w.stored.value).reportDay).toBeUndefined();
    expect(await w.write()).toContain(HEADER);
  });
  it('[QMR-05] lists five newest features, other totals and ten settlements', async () => {
    const commits = [
      ...Array.from({ length: 6 }, (_, i) => `a123456 feat(x): item-${String(i)}`),
      'aa12345 fix: repair',
      'aa12346 docs: hello',
    ];
    const w = morning({
      commits,
      stored: { ...stored, freed: Array.from({ length: 11 }, (_, i) => settlement(i + 1)) },
    });
    const t = await w.write();
    expect(t).toContain('8 changes since the last report: 6 features, 1 repair, 1 other');
    expect(t).toContain('item-4');
    expect(t).not.toContain('item-5');
    expect(t.match(/by DL-217/gu)).toHaveLength(10);
    expect(storeOf(w.stored.value).freed).toEqual([settlement(11)]);
    expect(t.trimEnd().endsWith(`<!-- main: ${SHA} -->`)).toBe(true);
  });
  it('[QMR-06] an unavailable revision never becomes zero or an unsafe range', async () => {
    for (const method of ['fetch', 'revParse', 'log'] as const) {
      const w = morning();
      w.git.failNext(method, 'broken');
      const t = await w.write();
      expect(t).toContain('Merged\n- Changes not known');
      expect(t).toContain(PREVIOUS);
    }
    const w = morning({ notes: [{ ...previous, body: previous.body.replace(PREVIOUS, '--all') }] });
    expect(await w.write()).toContain('Changes not known');
    expect(w.git.calls.some((c) => c.method === 'log')).toBe(false);
  });
  it('[QMR-07] neutralizes mentions, markup and overlong titles', async () => {
    const t = await morning({
      commits: [`abc1234 feat: @someone [hi](https://test) ${'x'.repeat(101)}`],
    }).write();
    expect(t).toContain('someone');
    expect(t).not.toContain('@someone');
    expect(t).not.toContain('[hi]');
    expect(t).not.toContain('x'.repeat(101));
  });
  it('[QMR-08] both absent and incomplete pull signals are unknown', async () => {
    const pull = boardPull(75, 1);
    const t = await morning({
      pulls: [
        pull,
        {
          ...pull,
          number: 76,
          signals: { failed: true, running: false, approved: true, conflict: undefined },
        },
      ],
    }).write();
    expect(t).toContain('State not known for 2: #75, #76');
    expect(t).toContain('Failed checks on 1: #76');
  });
  it('[QMR-09] a cut after writing the queue delays the report', async () => {
    const w = reportJob();
    await w.write(() => !w.tracker.calls.some((c) => c.method === 'editIssueBody'));
    expect(w.reports()).toEqual([]);
    expect(await w.write()).toContain(HEADER);
  });
  it('[QMR-10] opens with the exact marker', async () => {
    const w = reportJob();
    expect((await w.write()).split('\n')[0]).toBe(HEADER);
    expect(w.reports()).toHaveLength(1);
  });
  it('[QMR-11] lists a newer owner desk answer to a Never question', async () => {
    const t = await reportJob({ notes: [ask, answer] }).write();
    expect(t).toContain('You answered, but the label is still on');
    expect(t).toContain(answer.url);
  });
  it('[QMR-12] settlements, reversed order and a newer label do not count as answered', async () => {
    for (const seed of [
      { notes: [ask, settled] },
      { notes: [ask, { ...answer, createdAt: ago(10), updatedAt: ago(10) }] },
      { notes: [ask, answer], on: 2 },
    ]) {
      const t = await reportJob(seed).write();
      expect(t).toContain(HEADER);
      expect(t).not.toContain('You answered, but the label is still on');
    }
  });
  it('[QMR-13] includes process PRs and separates absent, closed and unusual links', async () => {
    const p = boardPull(10, LOG);
    const t = await morning({
      pulls: [
        p,
        { ...p, number: 3560, body: '', labels: ['kind:process'] },
        boardPull(4490, 4),
        { ...p, number: 12, body: 'Closes #5274. Refs #5273.' },
      ],
    }).write();
    expect(t).toContain('No issue for 1: #3560');
    expect(t).toContain('Closed issue for 1: #4490');
    expect(t).toContain('Other closing form for 1: #12');
  });
  it('[QMR-14] cannot assume no replies or actions on failed reads', async () => {
    for (const method of ['labelTimes', 'comments'] as const) {
      const w = reportJob({ notes: [ask, answer] });
      w.tracker.failNext(method, 'ambiguous-write');
      const t = await w.write();
      expect(t).toContain('not known');
      expect(t).not.toContain('Nothing waits for you');
      expect(t).not.toContain('Answer #1:');
    }
  });
  it('[QMR-15] warns at 1800 comments on each log', async () => {
    const logs = async (comments: number) =>
      morning({
        issues: [boardIssue(LOG, [SWEEP], { comments }), boardIssue(QUEUE, [], { comments })],
      }).write();
    expect(await logs(1799)).not.toContain('1799 comments');
    const t = await logs(1800);
    expect(t.match(/1800 comments/gu)).toHaveLength(2);
    expect(t).toContain('questionQueue');
  });
  it('[QMR-16] reports missing counts', async () => {
    expect(await morning({ issues: [boardIssue(LOG, [SWEEP])] }).write()).toContain(
      'comment count not known',
    );
  });
  it('[QMR-17] names ended jobs even when the lease started days ago', async () => {
    const withLease = async (n: ReturnType<typeof lease>) =>
      morning({ logs: { comments: [n] } }).write();
    expect(await withLease(lease(72, 0, 1, 0.2))).toContain(
      'pr-care last ran until 2026-12-18 10:00 UTC on octo/win/rev',
    );
    expect(await withLease(lease(72, -30, 1, 3))).toContain('pr-care last ran until');
    expect(await withLease(lease(72, -0.1, 1, 0))).toContain('pr-care is running');
  });
  it('[QMR-18] newest trusted creation wins over older edits and stale ends', async () => {
    const logs = {
      comments: [lease(2, -0.1, 2, 0), lease(3, 1), { ...lease(1, 0), trusted: false }],
    };
    expect(await morning({ logs }).write()).toContain('pr-care is running');
    expect(await morning({ logs: { comments: [lease(51, 49)] } }).write()).not.toContain('pr-care');
  });
  it('[QMR-19] unread logs leave jobs and runners unknown', async () => {
    const t = await morning({ logs: null }).write();
    expect(t).toContain('Runner activity not known');
    expect(t).toContain('Job leases not known');
  });
  it('[QMR-20] refreshes an older entry without replies only once', async () => {
    const w = reportJob({ notes: [ask, answer] });
    await w.write();
    const old = storeOf(w.stored.value);
    const facts = old.waits['1']?.facts;
    w.stored.value = {
      ...old,
      waits: { 1: { u: ago(1), facts: { ...facts, replies: undefined } } },
    };
    await w.write();
    await w.write();
    expect(w.tracker.calls.filter((c) => c.method === 'comments' && c.args[0] === 1)).toHaveLength(
      2,
    );
  });
});
describe('evidence, recovery and priorities', () => {
  it('[QMR-21] mentions new settlements only once and ignores expired evidence', async () => {
    const before = { ...previous, body: `${previous.body}\n- Q1 by DL-217: ${settlement(1).url}` };
    const w = morning({
      notes: [before],
      waits: [
        waiting(1, {
          replies: { settled: [settlement(1), settlement(2), { ...settlement(4), at: ago(168) }] },
        }),
      ],
      stored: { ...stored, freed: [settlement(3)] },
    });
    const t = await w.write();
    expect(t).toContain('Q2 by DL-217');
    expect(t).toContain('Q3 by DL-217');
    expect(t).not.toContain('Q1 by');
    expect(t).not.toContain('Q4 by');
  });
  it('[QMR-22] lists held, unread and refused decisions including all human actions', async () => {
    const t = await morning({
      decisions: {
        missing: new Map([
          [1, 'answer'],
          [2, 'answer'],
          [3, 'answer'],
          [4, 'answer'],
          [5, 'answer'],
          [6, 'answer'],
          [7, 'record'],
          [8, 'later-word'],
          [9, 'reopened'],
          [10, 'dependents'],
          [11, 'enforcement'],
        ]),
        ready: [12],
        failed: [13],
        unread: [14],
      },
    }).write();
    expect(t).toContain('#1, #2, #3, #4, #5, #6');
    for (const n of [7, 8, 9, 10, 11, 12, 13, 14]) expect(t).toContain(`#${String(n)}`);
    expect(t).toContain('GitHub did not close');
    expect(t).toContain('not read');
  });
  it('[QMR-23] P0 comes first even without dependents and only five owner actions appear', async () => {
    const others = Array.from({ length: 6 }, (_, i) => waiting(i + 1, { blocking: i + 1 }));
    const waits = [
      ...others,
      waiting(7, { part: 'Merges', toMerge: 33, blocking: 0 }),
      waiting(8, { part: 'Outside events', blocking: 50 }),
      waiting(9, { part: 'Merges', unknownMerge: true }),
      waiting(10, { part: 'No question on the issue' }),
    ];
    const t = await morning({ issues: [boardIssue(7, ['priority:P0'])], waits }).write();
    expect(t.indexOf('Merge #33')).toBeGreaterThan(0);
    expect(t.indexOf('Merge #33')).toBeLessThan(t.indexOf('Answer #6'));
    expect(t.match(/Answer #/gu)).toHaveLength(4);
    expect(t).not.toContain('Answer #2');
    expect(t).toContain('2 others');
    expect(t).toContain('1 merge state not known');
  });
  it('[QMR-24] ignores earlier gaps and shows a gap with no previous report', async () => {
    const logs = {
      comments: [
        start(40, 'mac', ago(39)),
        start(30, 'mac', ago(10), 2),
        start(1, 'mac', ago(0), 3),
      ],
    };
    expect((await morning({ logs }).write()).match(/No runner worked/gu)).toHaveLength(1);
    expect((await morning({ logs, notes: [] }).write()).match(/No runner worked/gu)).toHaveLength(
      2,
    );
  });
  it('[QMR-25] counts from latest durable revision even after a lost reply', async () => {
    const w = morning({ stored: { ...stored, freed: [settlement(5)] } });
    w.tracker.failNext('postComment', 'ambiguous-write', { applied: true });
    const t = await w.write();
    expect(t).toContain('Q5 by');
    const later = morning({
      notes: [
        { ...previous, id: 10, createdAt: ago(2), body: t.replace(day, '2026-12-17') },
        previous,
      ],
      stored: w.stored.value,
    });
    expect(await later.write()).not.toContain('Q5 by');
    expect(later.git.calls.find((c) => c.method === 'log')?.args[1]).toBe(`${SHA}..${SHA}`);
  });
  it('[QMR-26] silent runner leads the report and the newest open log gets the warning', async () => {
    const board = [
      boardIssue(LOG, [SWEEP], { comments: 1801 }),
      boardIssue(4000, [SWEEP], { createdAt: ago(4), comments: 1900 }),
      boardIssue(QUEUE, [], { comments: 11 }),
    ];
    const w = reportJob({ board, tracker: { comments: { [LOG]: [start(6)] } } });
    const t = await w.write();
    expect(t.split('\n')[1]).toContain('Start it again');
    expect(t).toContain('1900 comments');
    expect(t).not.toContain('1801 comments');
    expect(
      w.tracker.calls.filter((c) => c.method === 'comments' && c.args[0] === LOG),
    ).toHaveLength(1);
  });
  it('[QMR-27] only a clean merge appears as an action, unread state stays visible', async () => {
    expect(await reportJob({ notes: [merge], merge: 'clean' }).write()).toContain('Merge #50');
    const t = await reportJob({ notes: [merge], merge: 'dirty' }).write();
    expect(t).not.toContain('Merge #50');
    expect(t).not.toContain('Nothing waits for you');
    expect(await reportJob({ notes: [merge], merge: 'unknown' }).write()).toContain(
      '1 merge state not known',
    );
  });
  it('[QMR-28] lists stages in delivery priority order, without counting refs as workers', async () => {
    const issues = [
      boardIssue(1, ['stage:green']),
      boardIssue(2, ['stage:merge']),
      boardIssue(3, ['stage:code-review']),
    ];
    const t = await morning({ issues }).write();
    expect(t).toContain('merge 1, code-review 1, green 1');
    expect(t).not.toContain('Issues that a worker has now');
  });
  it('[QMR-29] on the same day the local cursor skips another queue read', async () => {
    const w = morning();
    await w.write();
    const calls = w.tracker.calls.length;
    expect(storeOf(w.stored.value).reportDay).toBe(day);
    await w.write();
    expect(w.tracker.calls).toHaveLength(calls);
  });
  it('[QMR-31] excludes a freed wait from actions but retains its settlement', async () => {
    const w = reportJob({
      notes: [{ ...ask, body: '## Q516: Push?' }, settled],
      rights: ['take-wait-off', 'take-settled-wait-off'],
      on: 8,
    });
    const t = await w.write();
    expect(w.tracker.labelsOf(1)).not.toContain('wait:owner');
    expect(t).not.toContain('Answer #1:');
    expect(t).toContain('Q516 by DL-217');
  });
  it('[QMR-32] a journal is cleared only for numbers in trusted reports including CRLF', async () => {
    const journal = {
      ...stored,
      closed: [1, 2, 3, 4, 5, 6, 7, 8],
      closing: [91, 92, 93, 94, 95, 96, LOG],
    };
    const w = morning({ stored: journal });
    const t = await w.write();
    expect(t).toContain('This job closed 8: #1, #2, #3, #4, #5, #6, #7, #8');
    expect(t).toContain('not known who closed 6: #91, #92, #93, #94, #95, #96');
    expect(storeOf(w.stored.value).closing).toEqual([LOG]);
    const b = morning({
      stored: journal,
      notes: [{ ...previous, body: t.replace(day, '2026-12-17').replaceAll('\n', '\r\n') }],
    });
    const text = await b.write();
    expect(text).not.toContain('This job closed');
    expect(text).not.toContain('#96');
  });
  it('[QMR-32] a second machine recovers only signed receipts and attributes no human close to itself', async () => {
    const receipt = `${FIRST}\nAnswer: https://github.com/${SAMPLE_REPOSITORY}/issues/77\nEnforcement: https://github.com/${SAMPLE_REPOSITORY}/issues/900\nWritten by the job \`questions\` of the runner, not by the owner.`;
    const issues = [
      sampleIssue({ number: QUEUE }),
      ...[77, 78, 79].map((number) =>
        sampleIssue({ number, state: 'closed', labels: ['kind:decision'] }),
      ),
    ];
    const w = reportJob({
      board: [boardIssue(QUEUE, [])],
      tracker: {
        issues,
        closedAt: { 77: ago(1), 78: ago(1), 79: ago(1) },
        comments: {
          77: [when(7, 2, receipt)],
          78: [when(8, 2, FIRST)],
          79: [{ ...when(9, 2, receipt), trusted: false }],
        },
      },
    });
    const t = await w.write();
    expect(t).toContain('not known who closed 1: #77');
    expect(t).not.toContain('#78');
    expect(t).not.toContain('#79');
    expect(t).not.toContain('This job closed');
  });
});
describe('durable daily receipts under partial reads', () => {
  it('[QMR-25] a settlement only clears the final link even when the issue title quotes another link', async () => {
    const storedLinks = [{ ...settlement(1), title: settlement(2).url }, settlement(2)];
    const first = morning({ stored: { ...stored, freed: storedLinks.slice(0, 1) } });
    const t = await first.write();
    const w = morning({
      notes: [{ ...previous, body: t.replace(day, '2026-12-17') }],
      stored: { ...stored, freed: storedLinks },
    });
    const later = await w.write();
    expect(later).toContain('Q2 by DL-217');
    expect(later).not.toContain('Q1 by DL-217');
  });
  it('[QMR-06] an invalid newest revision cannot replay commits since an older report', async () => {
    const broken = when(
      9,
      3,
      'MORNING REPORT 2026-12-17 (job questions)\n<!-- main: --invalid -->',
    );
    const w = morning({ notes: [previous, broken] });
    expect(await w.write()).toContain('Changes not known');
    expect(w.git.calls.some((c) => c.method === 'log')).toBe(false);
  });
  it('[QMR-22] owner waits and staged decisions are distinguished from failed reads', async () => {
    const text = await morning({
      decisions: { missing: new Map([[96, 'not-open']]), unread: [97] },
    }).write();
    expect(text).toContain('Outside the close pass 1: #96');
    expect(text).toContain('Decisions not read 1: #97');
  });
  it('[QMR-32] a failed recent-close lookup is reported explicitly', async () => {
    const w = morning();
    w.tracker.failNext('issuesWithLabel', 'ambiguous-write');
    expect(await w.write()).toContain('Recent closes on other runners not known');
  });
});
describe('history across multiple questions and runner changes', () => {
  it('[QMR-11] a newer ordinary answer does not hide the earlier Never answer', async () => {
    const later = when(8, 3, 'ANSWER (Q517, owner): B.');
    const t = await reportJob({
      notes: [ask, answer, when(7, 4, '## Q517: Ready?'), later],
    }).write();
    expect(t).toContain(answer.url);
    expect(t).not.toContain(later.url);
  });
  it('[QMR-32] a failed lookup and ten days offline do not lose another runner’s close', async () => {
    const receipt = `${FIRST}\nAnswer: https://github.com/${SAMPLE_REPOSITORY}/issues/77\nEnforcement: https://github.com/${SAMPLE_REPOSITORY}/issues/900\nWritten by the job \`questions\` of the runner, not by the owner.`;
    const issues = [
      sampleIssue({ number: QUEUE }),
      sampleIssue({ number: 77, state: 'closed', labels: ['kind:decision'] }),
    ];
    const earlier = when(9, 240, 'MORNING REPORT 2026-12-08 (job questions)');
    const failed = when(
      10,
      24,
      'MORNING REPORT 2026-12-17 (job questions)\n- Recent closes on other runners not known.',
    );
    const w = reportJob({
      board: [boardIssue(QUEUE, [])],
      tracker: {
        issues,
        closedAt: { 77: ago(220) },
        comments: { [QUEUE]: [earlier, failed], 77: [when(7, 223, receipt)] },
      },
    });
    expect(await w.write()).toContain('not known who closed 1: #77');
  });
  it('[QMR-32] the previous unread decision gets another read even after removing its label', async () => {
    const receipt = `${FIRST}\nAnswer: https://github.com/${SAMPLE_REPOSITORY}/issues/77\nEnforcement: https://github.com/${SAMPLE_REPOSITORY}/issues/900\nWritten by the job \`questions\` of the runner, not by the owner.`;
    const issues = [
      sampleIssue({ number: QUEUE }),
      sampleIssue({ number: 77, state: 'closed', labels: [] }),
    ];
    const failed = when(
      10,
      24,
      'MORNING REPORT 2026-12-17 (job questions)\n- Decisions not read 1: #77',
    );
    const w = reportJob({
      board: [boardIssue(QUEUE, [])],
      tracker: {
        issues,
        closedAt: { 77: ago(220) },
        comments: { [QUEUE]: [failed], 77: [when(7, 223, receipt)] },
      },
    });
    expect(await w.write()).toContain('not known who closed 1: #77');
  });
});
