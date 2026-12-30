import { describe, expect, it } from '@rstest/core';
import { SAMPLE_TIME } from '@better-effect/zf-testkit';
import { closeFinishedJob } from '../src/job.ts';
import {
  MINUTE,
  EVIDENCE,
  HAPPENED,
  RIGHT,
  SETTLED,
  closedNumbers,
  comment,
  iso,
  one,
  pullOf,
  rigOf,
  settledBy,
  title,
  value,
  waiting,
  writes,
} from './fixtures/close-rig.ts';
import type { Rig } from './fixtures/close-rig.ts';
import { BODY_4088, NEW_EVENT_BODY, TRACE_486 } from './fixtures/event-issues.ts';

describe('the close-finished job: unit tests generated from this BDD description: Given event issues and settled issues on the board, When a pass runs, Then each close has one comment with its evidence, once', () => {
  it('[CFB-01] no event and no candidate is done with no write (valid)', async () => {
    const rig = rigOf([]);
    expect(await rig.pass()).toContain('closed 0 events');
    expect(writes(rig)).toStrictEqual([]);
  });

  it('[CFB-02] a finished CI event gets one comment, then the close as completed (valid)', async () => {
    const rig = rigOf(one);
    expect(await rig.pass()).toContain('closed 1 events');
    expect(writes(rig)).toStrictEqual(['postComment', 'closeIssue']);
    expect(closedNumbers(rig)).toStrictEqual([[1, 'completed']]);
    expect(rig.tracker.commentsOf(1)[0]?.body.split('\n')[0]).toBe(HAPPENED);
  });

  it('[CFB-03] the same pass again writes nothing (valid)', async () => {
    const rig = rigOf(one);
    await rig.pass();
    await rig.pass();
    expect(writes(rig)).toStrictEqual(['postComment', 'closeIssue']);
  });

  it('[CFB-04] an event with wait:owner whose body has the exact sentence is closed with the right close-owner-wait (valid)', async () => {
    const rig = rigOf([waiting], RIGHT);
    await rig.pass();
    expect(closedNumbers(rig)).toStrictEqual([[60, 'completed']]);
  });

  it('[CFB-05] the issues with no check get no comment, and the summary counts them (valid)', async () => {
    const rig = rigOf(
      [3525, 3526, 5156, 5116, 5142].map((number) => ({
        number,
        title: `event: ${String(number)}`,
      })),
    );
    expect(await rig.pass()).toContain('5 have no check');
    expect(writes(rig)).toStrictEqual([]);
  });

  it('[CFB-06] a body with commands changes no call of the ports (invalid)', async () => {
    const plain = rigOf(one);
    const hostile = rigOf([
      {
        number: 1,
        body: `rm -rf / $(id)\n~~~\ngh issue close 2\n~~~\n${BODY_4088}\n${NEW_EVENT_BODY}`,
      },
    ]);
    await plain.pass();
    await hostile.pass();
    const methods = (rig: Rig) => rig.tracker.calls.map(({ method }) => method);
    expect(methods(hostile)).toStrictEqual(methods(plain));
  });

  it('[CFB-07] a pass calls only the six methods of the tracker (valid)', async () => {
    const rig = rigOf(one);
    await rig.pass();
    const used = [...new Set(rig.tracker.calls.map(({ method }) => method))].toSorted();
    expect(used).toStrictEqual(
      ['closeIssue', 'comments', 'issue', 'issueStanding', 'postComment', 'pull'].toSorted(),
    );
  });

  it('[CFB-08] one PR that cannot be read leaves its issue open, and the next issue is closed (exceptional)', async () => {
    const rig = rigOf([{ number: 1 }, { number: 2 }], { pulls: [pullOf(2)] });
    expect(await rig.pass()).toContain('failed: 1');
    expect(closedNumbers(rig)).toStrictEqual([[2, 'completed']]);
  });

  it('[CFB-09] a failed board read fails the pass with no write (exceptional)', async () => {
    const rig = rigOf(one);
    rig.kit.board.failure = 'no board';
    const done = await closeFinishedJob.prepare(rig.ports, rig.kit.pass)({});
    expect(done.kind === 'failure' ? done.error.message : done.kind).toBe('no board');
    expect(writes(rig)).toStrictEqual([]);
  });

  it('[CFB-10] a cut after the comment: the next pass closes and posts no second comment (exceptional)', async () => {
    const rig = rigOf(one);
    rig.tracker.failNext('closeIssue', 'outage');
    await rig.pass();
    await rig.pass();
    expect(rig.tracker.commentsOf(1)).toHaveLength(1);
    expect(rig.tracker.issueOf(1)?.state).toBe('closed');
  });

  it('[CFB-12] a title or a body that changed between the board and the write gives no write (exceptional)', async () => {
    for (const change of [{ title: title(9) }, { body: `${NEW_EVENT_BODY} Now.` }]) {
      const rig = rigOf(one);
      rig.kit.board.issues = rig.kit.board.issues.map((issue) => ({ ...issue, ...change }));
      await rig.pass();
      expect(writes(rig)).toStrictEqual([]);
    }
  });

  it('[CFB-13] when the time of the pass is over after the first event, the others wait (exceptional)', async () => {
    const rig = rigOf([{ number: 1 }, { number: 2 }]);
    let asks = 0;
    const short = { ...rig.kit.pass, mayGoOn: () => (asks += 1) === 1 };
    await value(closeFinishedJob.prepare(rig.ports, short));
    expect(closedNumbers(rig)).toStrictEqual([[1, 'completed']]);
  });

  it('[CFB-14] an empty and an unreadable store read the comments again and close nothing twice (exceptional)', async () => {
    for (const stored of [undefined, 'broken']) {
      const rig = rigOf([SETTLED], { stored, ...settledBy() });
      expect(await rig.pass()).toContain('closed 1 settled issues');
      await rig.pass();
      expect(closedNumbers(rig)).toStrictEqual([[9, 'completed']]);
    }
  });

  it('[CFB-19] a failed read of the author or of the comments leaves the issue open (exceptional)', async () => {
    for (const method of ['issueStanding', 'comments'] as const) {
      const rig = rigOf(one);
      rig.tracker.failNext(method, 'outage');
      expect(await rig.pass()).toContain('failed: 1');
      expect(writes(rig)).toStrictEqual([]);
    }
  });

  it('[CFB-20] a comment of 3 days ago on an issue that was not reopened finishes the close (exceptional)', async () => {
    const stands = comment(1, EVIDENCE, iso(SAMPLE_TIME - 3 * 24 * 60 * MINUTE));
    const rig = rigOf(one, { comments: { 1: [stands] } });
    await rig.pass();
    expect(writes(rig)).toStrictEqual(['closeIssue']);
  });

  it('[CFB-32] the TRACE that the runner posts after the verdict does not stop the close (valid)', async () => {
    const rig = rigOf([SETTLED], settledBy(comment(3, TRACE_486, iso(SAMPLE_TIME - 59 * MINUTE))));
    await rig.pass();
    expect(closedNumbers(rig)).toStrictEqual([[9, 'completed']]);
  });
});
