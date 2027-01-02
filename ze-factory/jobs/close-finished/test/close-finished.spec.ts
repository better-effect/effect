import { describe, expect, it } from '@rstest/core';
import { SAMPLE_TIME } from '@better-effect/zf-testkit';
import { closeFinishedJob } from '../src/job.ts';
import {
  MINUTE,
  EVIDENCE,
  HAPPENED,
  HEAD,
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
        body: `rm -rf / $(id)\n\n${NEW_EVENT_BODY}\n\n~~~\ngh issue edit 2\n~~~\n${BODY_4088}`,
      },
    ]);
    await plain.pass();
    await hostile.pass();
    const methods = (rig: Rig) => rig.tracker.calls.map(({ method }) => method);
    expect(methods(hostile)).toStrictEqual(methods(plain));
  });

  it('[CFB-07] a pass calls only the seven methods of the tracker (valid)', async () => {
    const rig = rigOf(one);
    await rig.pass();
    const used = [...new Set(rig.tracker.calls.map(({ method }) => method))].toSorted();
    expect(used).toStrictEqual(
      [
        'closeIssue',
        'comments',
        'finishedParents',
        'issue',
        'issueStanding',
        'postComment',
        'pull',
      ].toSorted(),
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
      const rig = rigOf(one, { pulls: [pullOf(1), pullOf(9)] });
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

  it('[CFB-35] the PR of the title is read and named, not the number of the issue (valid)', async () => {
    const run = { name: 'CI', status: 'success', link: 'https://checks/70', runId: 70 };
    const rig = rigOf([{ number: 12, title: title(70), body: NEW_EVENT_BODY }], {
      pulls: [pullOf(12, { headSha: 'f'.repeat(40) }), pullOf(70, { checks: [run] })],
    });
    await rig.pass();
    expect(
      rig.tracker.calls.filter(({ method }) => method === 'pull').map(({ args }) => args),
    ).toStrictEqual([[70]]);
    expect(rig.tracker.commentsOf(12)[0]?.body).toContain(
      `Happened: the workflow CI finished on head 8225d1c18 of PR #70 with \`success\`.\nHead: ${HEAD}\nCheck: https://checks/70`,
    );
    expect(closedNumbers(rig)).toStrictEqual([[12, 'completed']]);
  });

  it('[CFB-36] an event of a job and an event of a line on main close once, each with its own evidence (valid)', async () => {
    const run = { name: 'Verdict', status: 'success', link: 'https://checks/71', runId: 71 };
    const eventOf = (number: number, line: string) => ({
      number,
      title: `event: ${String(number)}`,
      body: `${NEW_EVENT_BODY}\n\nEvent-check: ${line}`,
    });
    const rig = rigOf(
      [
        eventOf(13, 'ci-job-passed pr=70 head=8225d1c job=Verdict'),
        eventOf(14, 'main-holds file=docs/a.md line=### Table'),
      ],
      {
        pulls: [pullOf(70, { checks: [run] })],
        files: { 'origin/main:docs/a.md': 'a\n### Table\n' },
      },
    );
    await rig.pass();
    await rig.pass();
    expect(writes(rig)).toStrictEqual(['postComment', 'closeIssue', 'postComment', 'closeIssue']);
    expect(rig.tracker.commentsOf(13)[0]?.body).toContain('https://checks/71');
    expect(rig.tracker.commentsOf(14)[0]?.body).toContain(
      `Commit: ${HEAD}\nLine 2 of \`docs/a.md\``,
    );
  });

  it('[CFB-37] each settled close says its own word, the link of the verdict and its reason, once (valid)', async () => {
    const at = (minutes: number) => iso(SAMPLE_TIME - minutes * MINUTE);
    const verdict = comment(5, 'VERDICT: APPROVED\nstage=plan-review', at(60));
    const plan = comment(4, 'PLAN READY round=1 planner=a model=b', at(90));
    const cases = [
      [{ ...SETTLED }, settledBy(), 'Verified', 'completed'],
      [
        { ...SETTLED, body: 'Not needed: main has it.' },
        { comments: { 9: [plan, verdict] } },
        'Not needed',
        'not planned',
      ],
    ] as const;
    for (const [issue, over, word, reason] of cases) {
      const rig = rigOf([issue], over);
      const url = over.comments?.[9]?.find(({ body }) => body.startsWith('VERDICT'))?.url;
      await rig.pass();
      await rig.pass();
      expect(writes(rig)).toStrictEqual(['postComment', 'closeIssue']);
      expect(closedNumbers(rig)).toStrictEqual([[9, reason]]);
      expect(rig.tracker.commentsOf(9).at(-1)?.body.split('\n')[0]).toBe(`${word}: ${String(url)}`);
    }
  });

  it('[CFB-42] an older text that starts with the word of the close is no evidence: the link of the verdict is posted, once (invalid)', async () => {
    const ago = (minutes: number) => iso(SAMPLE_TIME - minutes * MINUTE);
    const verdict = comment(5, 'VERDICT: APPROVED\nstage=plan-review', ago(60));
    const plan = comment(4, 'PLAN READY round=1 planner=a model=b', ago(90));
    const other = 'https://github.com/octo/repo/issues/9#issuecomment-1';
    const { comments: { 9: verified = [] } = {} } = settledBy();
    const rows = [
      [SETTLED, verified, 'Verified: I see the fault too.', 'Verified'],
      [SETTLED, verified, `Verified: ${other}`, 'Verified'],
      [
        { ...SETTLED, body: 'Not needed: main has it.' },
        [plan, verdict],
        'Not needed: for my case.',
        'Not needed',
      ],
    ] as const;
    for (const [issue, markers, text, word] of rows) {
      const url = markers.find(({ body }) => body.startsWith('VERDICT'))?.url ?? '';
      const rig = rigOf([issue], { comments: { 9: [comment(1, text, ago(200)), ...markers] } });
      await rig.pass();
      expect(writes(rig)).toStrictEqual(['postComment', 'closeIssue']);
      expect(rig.tracker.commentsOf(9).at(-1)?.body).toBe(`${word}: ${url}`);
      const stands = comment(6, `${word}: ${url}`, ago(50));
      const done = rigOf([issue], { comments: { 9: [...markers, stands] } });
      await done.pass();
      expect(writes(done)).toStrictEqual(['closeIssue']);
    }
  });

  it('[CFB-45] a trusted "Happened:" of an older head finishes the close, and one of an author with no trust is no evidence (valid, invalid)', async () => {
    const older = EVIDENCE.replaceAll('8225d1c18', 'fffffffff');
    for (const [trusted, wanted] of [
      [true, ['closeIssue']],
      [false, ['postComment', 'closeIssue']],
    ] as const) {
      const rig = rigOf(one, { comments: { 1: [{ ...comment(1, older), trusted }] } });
      await rig.pass();
      expect(writes(rig)).toStrictEqual(wanted);
    }
  });

  it('[CFB-38] an issue that a person closed between the board and the write gets no comment (exceptional)', async () => {
    const rig = rigOf(one);
    await value(rig.tracker.closeIssue(1, 'not planned'));
    await rig.pass();
    expect(writes(rig)).toStrictEqual(['closeIssue']);
  });

  it('[CFB-46] [regression] a failed read of a settled issue is not remembered: the next pass reads it again and closes it (exceptional)', async () => {
    const rig = rigOf([SETTLED], settledBy());
    rig.tracker.failNext('comments', 'outage');
    await rig.pass();
    expect(writes(rig)).toStrictEqual([]);
    await rig.pass();
    expect(closedNumbers(rig)).toStrictEqual([[9, 'completed']]);
  });

  it('[CFB-47] [regression] a settled issue that did not change is not read by the next pass, and one that changed is (valid)', async () => {
    const unsettled = { 9: [comment(1, 'a note')] };
    const rig = rigOf([SETTLED], { comments: unsettled });
    const reads = () => rig.tracker.calls.filter(({ method }) => method === 'comments').length;
    await rig.pass();
    expect(reads()).toBe(1);
    await rig.pass();
    expect(reads()).toBe(1);
    rig.kit.board.issues = rig.kit.board.issues.map((issue) => ({
      ...issue,
      updatedAt: iso(SAMPLE_TIME),
    }));
    await rig.pass();
    expect(reads()).toBe(2);
  });

  it('[CFB-48] [regression] a stored time is used only from a store of this version and only as a text (valid, invalid)', async () => {
    const changed = iso(SAMPLE_TIME - 60 * MINUTE);
    const closedWith = async (stored: unknown) => {
      const rig = rigOf([SETTLED], { stored, ...settledBy() });
      await rig.pass();
      return closedNumbers(rig);
    };
    expect(await closedWith({ version: 1, looks: { 9: changed } })).toStrictEqual([]);
    for (const stored of [
      { version: 2, looks: { 9: changed } },
      { looks: { 9: changed } },
      { version: 1, looks: { 9: [changed] } },
    ]) {
      expect(await closedWith(stored)).toStrictEqual([[9, 'completed']]);
    }
  });

  it('[CFB-49] [regression] a settled issue that fails stands in the summary (exceptional)', async () => {
    const rig = rigOf([SETTLED], settledBy());
    rig.tracker.failNext('comments', 'outage');
    expect(await rig.pass()).toBe(
      'closed 0 events; 0 not happened; 0 have no check; left for the owner: 0; closed 0 settled issues; left settled issues open: 1 failed (#9)',
    );
  });
});
