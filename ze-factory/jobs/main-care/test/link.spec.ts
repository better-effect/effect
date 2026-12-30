import { describe, expect, it } from '@rstest/core';
import { isoOf } from '@better-effect/zf-model';
import type { IssueSnapshot, QueueState } from '@better-effect/zf-model';
import type { MergeGroupRun } from '@better-effect/zf-ports';
import { SAMPLE_REPOSITORY, SAMPLE_TIME } from '@better-effect/zf-testkit';
import { boardPull } from '@better-effect/zf-job-contract/testkit';
import { mainCareJob } from '../src/job.ts';
import { linkOf } from '../src/link.ts';
import {
  HOUR,
  THREE,
  callsOf,
  commentOf,
  ejected,
  groupRun,
  issueOf,
  linkText,
  mainCareKit,
  postedIn,
  queueEvent,
  sha,
  value,
} from './support/main-care-rig.ts';
import { HVQ_206_LOG } from './fixtures/queue-logs.ts';
import type { MainCareKit, RigOver } from './support/main-care-rig.ts';

const HALF = isoOf(SAMPLE_TIME - HOUR / 2);
const BEFORE = isoOf(SAMPLE_TIME - 2 * HOUR);
const COUNTS = 'read 1 failed queue runs; 1 outside their pull request; no shared cause';
const LINKED = `${COUNTS}; linked 1 to a cause`;
const KNOWN = issueOf(5131, { title: 'HVQ-206 times out' });
const GATE_LOG = [
  '##[group]❌ > nx run tools:jscpd',
  ' - src/own.ts [5:1 - 13:4]',
  '##[endgroup]',
].join('\n');

const bodyOf = (at: string, run = 1): string =>
  [
    linkText(5131, at),
    `Run: https://github.com/${SAMPLE_REPOSITORY}/actions/runs/${String(run)}`,
    'A new try can fail again until the repair of #5131 is on main. This comment asks for no answer.',
  ].join('\n');

interface Over extends RigOver {
  readonly queue?: QueueState;
  readonly open?: readonly number[];
  readonly others?: readonly IssueSnapshot[];
}

function linkKit(over: Over = {}): MainCareKit {
  const rig = mainCareKit({
    runs: [groupRun(1, 11)],
    rights: [],
    ...over,
    seed: {
      issues: [KNOWN, ...(over.others ?? [])],
      queues: { 11: over.queue ?? ejected(11, HALF, BEFORE) },
    },
  });
  rig.kit.board.pulls = (over.open ?? [11]).map((pr) => boardPull(pr, pr + 100));
  return rig;
}

const pass = async (rig: MainCareKit): Promise<string> => {
  const plan = await value(mainCareJob.prepare(rig.ports, rig.pass));
  return plan.kind === 'done' ? plan.summary : plan.kind;
};

const bodies = (rig: MainCareKit, pr = 11): readonly string[] =>
  rig.tracker.commentsOf(pr).map(({ body }) => body);

const posted = async (over: Over): Promise<readonly string[]> => {
  const rig = linkKit(over);
  await pass(rig);
  return bodies(rig);
};

const at = (time: string): readonly MergeGroupRun[] => [groupRun(1, 11, { startedAt: time })];

describe('the link of an ejected pull request: unit tests generated from this BDD description: Given a pull request that the queue ejected for the cause of an open issue, When the job runs, Then the pull request gets one comment for this ejection', () => {
  it('[RQL-01] an ejected pull request with the key of an open cause gets one comment with the time and the run, also after a filing in the same pass (valid)', async () => {
    const rig = linkKit();
    expect(await pass(rig)).toBe(LINKED);
    expect(bodies(rig)).toStrictEqual([bodyOf(HALF)]);

    const queues = Object.fromEntries(
      THREE.map((run) => [run.pull, ejected(run.pull, HALF, BEFORE)]),
    );
    const filed = mainCareKit({ seed: { queues } });
    filed.kit.board.pulls = THREE.map((run) => boardPull(run.pull, run.pull + 100));
    expect(await pass(filed)).toBe(
      'read 3 failed queue runs; 3 outside their pull request; filed #14; linked 3 to a cause',
    );
    for (const { pull } of THREE) expect(bodies(filed, pull)[0]).toContain('#14.');
  });

  it('[RQL-02] the same pass again says nothing, and a second ejection for the same cause gets a second comment (valid)', async () => {
    const minutes = (count: number): string => isoOf(SAMPLE_TIME - count * (HOUR / 60));
    const second = groupRun(2, 11, { startedAt: minutes(20) });
    const rig = linkKit({ runs: [groupRun(1, 11), second] });
    await pass(rig);
    expect(await pass(rig)).not.toContain('linked');
    expect(bodies(rig)).toStrictEqual([bodyOf(HALF)]);

    const first = ejected(11, HALF, BEFORE);
    const again = [
      queueEvent('added', minutes(25)),
      queueEvent('removed', minutes(15), 'failed_checks'),
    ];
    rig.queues[11] = { ...first, events: [...first.events, ...again] };
    await pass(rig);
    expect(bodies(rig)).toStrictEqual([bodyOf(HALF), bodyOf(minutes(15), 2)]);
  });

  it('[RQL-03] a pull request that is in the queue, merged or closed gets none (invalid)', async () => {
    const out = ejected(11, HALF, BEFORE);
    expect(await posted({ queue: { ...out, entry: 'QUEUED' } })).toStrictEqual([]);
    const added = queueEvent('added', isoOf(SAMPLE_TIME - HOUR / 4));
    expect(await posted({ queue: { ...out, events: [...out.events, added] } })).toStrictEqual([]);
    expect(await posted({ queue: { ...out, events: [] } })).toStrictEqual([]);
    const closed = linkKit({ open: [] });
    await pass(closed);
    expect(callsOf(closed.tracker, 'queueState')).toStrictEqual([]);
    expect(postedIn(closed.tracker)).toStrictEqual([]);
    expect(await posted({})).toStrictEqual([bodyOf(HALF)]);
    const failure = queueEvent('added', isoOf(SAMPLE_TIME - HOUR / 4), 'failed_checks');
    expect(await posted({ queue: { ...out, events: [...out.events, failure] } })).toStrictEqual([]);
  });

  it('[RQL-13] the order in which the tracker lists the events changes nothing, and two failed runs of one pull request read its queue once (valid)', async () => {
    const out = ejected(11, HALF, BEFORE);
    const events = [queueEvent('added', isoOf(SAMPLE_TIME - 9 * HOUR)), ...out.events];
    expect(await posted({ queue: { ...out, events: events.toReversed() } })).toStrictEqual([
      bodyOf(HALF),
    ]);
    const added = queueEvent('added', isoOf(SAMPLE_TIME - HOUR / 4));
    expect(await posted({ queue: { ...out, events: [added, ...out.events] } })).toStrictEqual([]);
    const later = groupRun(2, 11, { startedAt: isoOf(SAMPLE_TIME - HOUR / 1.5) });
    const rig = linkKit({ runs: [groupRun(1, 11), later] });
    await pass(rig);
    expect(bodies(rig)).toStrictEqual([bodyOf(HALF, 2)]);
    expect(callsOf(rig.tracker, 'queueState')).toStrictEqual([[11]]);
  });

  it('[RQL-04] an ejection with the reason checks_timed_out and no failed run of this pull request gets none (invalid)', async () => {
    const queue = ejected(11, HALF, BEFORE, 'checks_timed_out');
    expect(await posted({ queue, runs: [groupRun(1, 11, { state: 'passed' })] })).toStrictEqual([]);
    expect(await posted({ queue, runs: [groupRun(1, 12)] })).toStrictEqual([]);
    expect(await posted({})).toStrictEqual([bodyOf(HALF)]);
    const later = isoOf(SAMPLE_TIME - HOUR / 1.5);
    const runs = [groupRun(1, 11), groupRun(2, 12, { startedAt: later })];
    expect(await posted({ runs })).toStrictEqual([bodyOf(HALF)]);
  });

  it('[RQL-05] an ejection whose run names a file of the pull request gets none, also after an older run with the cause, and a run with no known key gets none (invalid)', async () => {
    const inside = linkKit({ files: { 11: ['test/stop-replay.spec.ts'] } });
    await pass(inside);
    expect(bodies(inside)).toStrictEqual([]);
    expect(callsOf(inside.tracker, 'issuesWithLabel')).toStrictEqual([]);
    const own = groupRun(2, 11, { startedAt: isoOf(SAMPLE_TIME - HOUR / 1.5) });
    const runs = [groupRun(1, 11), own];
    expect(
      await posted({ runs, logs: { 2: GATE_LOG }, files: { 11: ['src/own.ts'] } }),
    ).toStrictEqual([]);
    expect(await posted({ logs: { 1: GATE_LOG } })).toStrictEqual([]);
    expect(await posted({ runs: [own, groupRun(1, 11)] })).toStrictEqual([bodyOf(HALF, 2)]);
  });

  it('[RQL-06] linkOf reads only a trusted comment whose first line is the whole form, and takes the newest one (invalid)', () => {
    const line = linkText(5131, HALF);
    const wrong = [
      commentOf(1, line, false),
      commentOf(2, `> ${line}`),
      commentOf(3, `\`\`\`\n${line}\n\`\`\``),
      commentOf(4, `    ${line}`),
      commentOf(5, `text\n${line}`),
      commentOf(6, `${line} More.`),
      commentOf(7, line.slice(0, -1)),
      commentOf(8, line.replace('#5131', '#x')),
      commentOf(9, line.replace('#5131', '#5131, #5132')),
      commentOf(9, line.replace('a cause', 'causes')),
      commentOf(9, linkText(5131, HALF, 5132).replace(', #', ',#')),
    ];
    expect(linkOf(wrong)).toBeUndefined();
    const older = commentOf(9, linkText(5, BEFORE));
    expect(linkOf([...wrong, older, commentOf(10, `${line}\r\nmore`)])).toStrictEqual({
      causes: [5131],
      at: HALF,
    });
    expect(linkOf([older, commentOf(11, line, false)])).toStrictEqual({ causes: [5], at: BEFORE });
    expect(linkOf([commentOf(12, linkText(5, HALF, 60, 700))])).toStrictEqual({
      causes: [5, 60, 700],
      at: HALF,
    });
  });

  it('[RQL-07] the text of the comment has no question mark and no request (valid)', async () => {
    const rig = linkKit();
    await pass(rig);
    const [text = ''] = bodies(rig);
    expect(text).not.toContain('?');
    expect(text).not.toMatch(/please|can you|should/iu);
    expect(text.endsWith('This comment asks for no answer.')).toBe(true);
  });

  it('[RQL-08] a queue state that fails for one pull request leaves the others their link (exceptional)', async () => {
    const queues = Object.fromEntries(
      THREE.map((run) => [run.pull, ejected(run.pull, HALF, BEFORE)]),
    );
    const rig = mainCareKit({
      rights: [],
      seed: { issues: [KNOWN], queues },
    });
    rig.kit.board.pulls = THREE.map((run) => boardPull(run.pull, run.pull + 100));
    rig.tracker.failNext('queueState', 'outage');
    expect(await pass(rig)).toBe(
      'read 3 failed queue runs; 3 outside their pull request; no right file-p0 for `test zf-heavy-queue:test HVQ-206` (#11, #12, #13); linked 2 to a cause; 1 not read for a link',
    );
    expect(postedIn(rig.tracker)).toHaveLength(2);
  });

  it('[RQL-09] a removal by a person with an old failed run gives no link, and nothing is queued (invalid)', async () => {
    const old = { startedAt: isoOf(SAMPLE_TIME - 22 * HOUR) };
    const rig = linkKit({
      runs: [groupRun(1, 11, old)],
      queue: ejected(11, HALF, BEFORE, 'manual'),
      rights: ['queue-again'],
    });
    await pass(rig);
    expect(postedIn(rig.tracker)).toStrictEqual([]);
    expect(callsOf(rig.tracker, 'queuePull')).toStrictEqual([]);
    expect(await posted({ runs: [groupRun(1, 11, old)] })).toStrictEqual([]);
    expect(await posted({})).toStrictEqual([bodyOf(HALF)]);
  });

  it('[RQL-10] only the reasons failed_checks and checks_timed_out give a link (invalid, valid)', async () => {
    for (const reason of [null, 'manual', 'FAILED_CHECKS', 'merge_conflict', 'failed_checks_x']) {
      expect(await posted({ queue: ejected(11, HALF, BEFORE, reason) })).toStrictEqual([]);
    }
    for (const reason of ['failed_checks', 'checks_timed_out']) {
      expect(await posted({ queue: ejected(11, HALF, BEFORE, reason) })).toStrictEqual([
        bodyOf(HALF),
      ]);
    }
  });

  it('[RQL-11] only a run that started after the newest added event and before the removal gives a link (invalid)', async () => {
    const step = (time: string, by: number): string => isoOf(Date.parse(time) + by);
    expect(await posted({ runs: at(step(BEFORE, -1000)) })).toStrictEqual([]);
    expect(await posted({ runs: at(BEFORE) })).toStrictEqual([]);
    expect(await posted({ runs: at(step(BEFORE, 1000)) })).toStrictEqual([bodyOf(HALF)]);
    expect(await posted({ runs: at(step(HALF, -1000)) })).toStrictEqual([bodyOf(HALF)]);
    expect(await posted({ runs: at(HALF) })).toStrictEqual([]);
    expect(await posted({ runs: at(step(HALF, 1000)) })).toStrictEqual([]);
    const out = ejected(11, HALF, BEFORE);
    expect(await posted({ queue: { ...out, events: out.events.slice(1) } })).toStrictEqual([]);
    const newer = queueEvent('added', isoOf(SAMPLE_TIME - 0.75 * HOUR));
    const [first, last] = out.events;
    const events = first === undefined || last === undefined ? [] : [first, newer, last];
    expect(await posted({ queue: { ...out, events } })).toStrictEqual([]);
    const [added] = events;
    const same =
      added === undefined || last === undefined ? [] : [added, { ...added, at: HALF }, last];
    expect(await posted({ queue: { ...out, events: same } })).toStrictEqual([]);
  });

  it('[RQL-14] when the newest group run of the stay did not fail, an older failed run gives no link (invalid)', async () => {
    const older = groupRun(1, 11, { startedAt: isoOf(Date.parse(HALF) - 2000) });
    const newest = { startedAt: isoOf(Date.parse(HALF) - 1000) };
    for (const state of ['running', 'cancelled', 'passed'] as const) {
      const late = groupRun(2, 11, { ...newest, state });
      expect([state, await posted({ runs: [late, older] })]).toStrictEqual([state, []]);
    }
    const other = groupRun(2, 12, { ...newest, state: 'running' });
    expect(await posted({ runs: [other, older] })).toStrictEqual([bodyOf(HALF)]);
  });

  it('[RQL-15] a run that starts in the second of the removal, two runs of one group and two runs in one second give no link, because nobody knows which one counts (invalid)', async () => {
    const runAt = (id: number, before: number, over: Partial<MergeGroupRun> = {}) =>
      groupRun(id, 11, { startedAt: isoOf(Date.parse(HALF) - before), ...over });
    const older = runAt(1, 2000);
    expect(await posted({ runs: [older, runAt(2, 0, { state: 'running' })] })).toStrictEqual([]);
    expect(await posted({ runs: [older, runAt(2, 0)] })).toStrictEqual([]);
    expect(await posted({ runs: [older, runAt(2, 1000, { headSha: sha(1) })] })).toStrictEqual([]);
    expect(await posted({ runs: [older, runAt(2, 2000)] })).toStrictEqual([]);
    expect(await posted({ runs: [older, runAt(2, 1000)] })).toStrictEqual([bodyOf(HALF, 2)]);
  });

  it('[RQL-12] a run with the keys of two open causes names both in one comment, a cause that is known later gives one more that names all, and a repaired one gives none (valid)', async () => {
    const TWO_LOG = `${GATE_LOG}\n${HVQ_206_LOG}`;
    const other = issueOf(6000, { title: 'tools:jscpd fails often' });
    const both = linkText(5131, HALF, 6000);
    const lineOf = (rig: MainCareKit) => bodies(rig).map((body) => body.split('\n')[0]);
    const rig = linkKit({ logs: { 1: TWO_LOG }, others: [other] });
    await pass(rig);
    expect(lineOf(rig)).toStrictEqual([both]);
    expect(bodies(rig)[0]).toContain('until the repair of #5131, #6000 is on main.');
    await value(rig.tracker.closeIssue(5131, 'completed'));
    expect(await pass(rig)).not.toContain('linked');
    expect(lineOf(rig)).toStrictEqual([both]);

    const later = linkKit({ logs: { 1: TWO_LOG }, others: [other] });
    later.tracker.addComment(11, commentOf(1, linkText(5131, HALF)));
    expect(await pass(later)).toContain('linked 1 to a cause');
    expect(lineOf(later)).toStrictEqual([linkText(5131, HALF), both]);
    expect(await pass(later)).not.toContain('linked');
    const next = linkKit({ logs: { 1: TWO_LOG }, others: [other] });
    next.tracker.addComment(11, commentOf(1, linkText(5131, HALF)));
    await value(next.tracker.closeIssue(5131, 'completed'));
    await pass(next);
    expect(lineOf(next)).toStrictEqual([linkText(5131, HALF), both]);
    const old = linkKit({ logs: { 1: TWO_LOG }, others: [other] });
    old.tracker.addComment(11, commentOf(1, linkText(6, BEFORE)));
    await pass(old);
    expect(lineOf(old)).toStrictEqual([linkText(6, BEFORE), both]);
  });
});
