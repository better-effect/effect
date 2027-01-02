import { describe, expect, it } from '@rstest/core';
import { fakeClock, op, run } from '@better-effect/kernel';
import { cancellation } from '@better-effect/kernel/internal';
import { claimRef } from '@better-effect/tools-pick';
import { isoOf } from '@better-effect/zf-model';
import type { Board, IssueSnapshot, TrackerComment, TrackerError } from '@better-effect/zf-model';
import type { HeldItem } from '@better-effect/zf-ports';
import {
  SAMPLE_REPOSITORY,
  SAMPLE_TIME,
  fakeLog,
  fakeTracker,
  sampleIssue,
} from '@better-effect/zf-testkit';
import { setKinds } from '../src/intake-kinds.ts';
import type { KindInput, KindPorts } from '../src/intake-kinds.ts';
import { boardIssue, boardPull, inMinutes, value } from '@better-effect/zf-jobs/testkit';

const CHECK = '## Check command\n\n```sh\ngh pr view 5006\n```';
const SENTENCE = 'A person builds this issue.';
const IN_PLAN: readonly string[] = ['priority:P2', 'stage:plan', 'wait:owner'];

function eventOf(number: number, labels: readonly string[], body = ''): IssueSnapshot {
  return sampleIssue({ number, labels, body, title: `event: change ${String(number)}` });
}

function personOf(number: number, labels: readonly string[] = ['priority:P2']): IssueSnapshot {
  return sampleIssue({ number, labels, body: SENTENCE, title: `Issue ${String(number)}` });
}

function commentOf(body: string, minutesAgo = 1): TrackerComment {
  const at = isoOf(SAMPLE_TIME - minutesAgo * 60_000);
  return {
    id: 500 - minutesAgo,
    url: 'https://github.com/octo/repo/issues/1#issuecomment-1',
    author: 'octo',
    createdAt: at,
    updatedAt: at,
    body,
    trusted: true,
  };
}

function claimLine(leaseUntil: string): string {
  return `CLAIM stage=plan worker=octo/mbp/w1 model=claude-opus-5-6 lease-until=${leaseUntil} step=plan head=none run=r1`;
}

function rig(
  snapshots: readonly IssueSnapshot[],
  comments: Readonly<Record<number, readonly TrackerComment[]>> = {},
) {
  const clock = fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' });
  const tracker = fakeTracker(
    { repository: SAMPLE_REPOSITORY, login: 'octo', issues: snapshots, comments },
    clock,
  );
  const log = fakeLog();
  const boardNow = (over: Partial<Board> = {}): Board => ({
    issues: snapshots.map((snapshot) =>
      boardIssue(snapshot.number, tracker.labelsOf(snapshot.number), {
        title: snapshot.title,
        body: snapshot.body,
      }),
    ),
    pulls: [],
    claimRefs: new Set<string>(),
    now: SAMPLE_TIME,
    ...over,
  });
  const input = (over: Partial<KindInput> = {}): KindInput => ({
    board: boardNow(),
    now: SAMPLE_TIME,
    clears: true,
    batch: 0,
    mayGoOn: () => true,
    ...over,
  });
  return { tracker, log, ports: { tracker, log }, boardNow, input };
}

type Rig = ReturnType<typeof rig>;

function writesOf(tracker: Rig['tracker']) {
  return tracker.calls
    .filter((call) => call.method === 'addLabel' || call.method === 'removeLabel')
    .map((call) => [call.method, ...call.args]);
}

function numbersAdded(tracker: Rig['tracker']): readonly number[] {
  return tracker.calls
    .filter((call) => call.method === 'addLabel')
    .map((call) => Number(call.args[0]));
}

function eventsOf(log: Rig['log'], name: string) {
  return log.events.filter((event) => event.event === name).map((event) => event.detail);
}

function signedOf(signed: ReadonlySet<number>): readonly number[] {
  return [...signed].toSorted((left, right) => left - right);
}

function range(count: number): readonly number[] {
  return Array.from({ length: count }, (_, index) => index + 1);
}

async function apply(found: Rig, over: Partial<KindInput> = {}) {
  return value(setKinds(found.ports, found.input(over)));
}

describe('intake kinds: the pass sets the kind label that the text of an issue asks for', () => {
  it('[KLA-01] an event issue with no stage gets the tracking label and keeps its wait for the owner (valid)', async () => {
    const found = rig([eventOf(3, ['priority:P2', 'wait:owner'], CHECK), personOf(4, ['epic'])]);
    const set = await apply(found);
    expect(writesOf(found.tracker)).toStrictEqual([['addLabel', 3, 'kind:tracking']]);
    expect(found.tracker.labelsOf(3)).toStrictEqual(['priority:P2', 'wait:owner', 'kind:tracking']);
    expect(signedOf(set.signed)).toStrictEqual([3]);
    expect(set.labelled).toBe(1);
    expect(eventsOf(found.log, 'kind-set')).toStrictEqual([
      { issue: 3, label: 'kind:tracking', removed: [] },
    ]);
  });

  it('[KLA-02] an issue that a person builds gets its label (valid)', async () => {
    const found = rig([personOf(8)]);
    const set = await apply(found, { clears: false });
    expect(found.tracker.labelsOf(8)).toStrictEqual(['priority:P2', 'kind:person-built']);
    expect(signedOf(set.signed)).toStrictEqual([8]);
    expect(set.labelled).toBe(1);
  });

  it('[KLA-03] an event in plan gets the label, then loses the wait for the owner and then the stage (valid)', async () => {
    const found = rig([eventOf(5, IN_PLAN, CHECK)]);
    await apply(found);
    expect(writesOf(found.tracker)).toStrictEqual([
      ['addLabel', 5, 'kind:tracking'],
      ['removeLabel', 5, 'wait:owner'],
      ['removeLabel', 5, 'stage:plan'],
    ]);
    expect(found.tracker.labelsOf(5)).toStrictEqual(['priority:P2', 'kind:tracking']);
    expect(found.tracker.calls.map((call) => call.method).at(-1)).toBe('issue');
    expect(eventsOf(found.log, 'kind-set')).toStrictEqual([
      { issue: 5, label: 'kind:tracking', removed: ['wait:owner', 'stage:plan'] },
    ]);
  });

  it('[KLA-04] with no check command or with an open question the stage goes and the wait for the owner stays (invalid)', async () => {
    const found = rig([eventOf(5, IN_PLAN, 'No command here.'), eventOf(6, IN_PLAN, CHECK)], {
      6: [commentOf('## Q3: Should this close?')],
    });
    await apply(found);
    const kept = ['priority:P2', 'wait:owner', 'kind:tracking'];
    expect(found.tracker.labelsOf(5)).toStrictEqual(kept);
    expect(found.tracker.labelsOf(6)).toStrictEqual(kept);
  });

  it('[KLA-05] with the removal off an event in plan gets only the label (valid)', async () => {
    const found = rig([eventOf(5, IN_PLAN, CHECK)]);
    await apply(found, { clears: false });
    expect(writesOf(found.tracker)).toStrictEqual([['addLabel', 5, 'kind:tracking']]);
  });

  it('[KLA-06] an open PR, a claim ref and a live claim each stop all writes on an event in plan, and an expired or released claim does not (invalid)', async () => {
    const found = rig(
      range(6).map((number) => eventOf(number, IN_PLAN, CHECK)),
      {
        3: [commentOf(claimLine(inMinutes(10)))],
        4: [commentOf(claimLine(inMinutes(-10)), 40)],
        5: [
          commentOf(claimLine(inMinutes(10)), 2),
          commentOf(
            'RELEASED stage=plan worker=octo/mbp/w1 lease-until=none reason=stopped run=r1',
          ),
        ],
      },
    );
    const set = await apply(found, {
      board: found.boardNow({
        pulls: [boardPull(50, 1)],
        claimRefs: new Set([claimRef('plan', 2), claimRef('red', 6)]),
      }),
    });
    expect(numbersAdded(found.tracker)).toStrictEqual([4, 5]);
    expect([1, 2, 3, 6].map((number) => found.tracker.labelsOf(number))).toStrictEqual([
      IN_PLAN,
      IN_PLAN,
      IN_PLAN,
      IN_PLAN,
    ]);
    expect(signedOf(set.signed)).toStrictEqual(range(6));
    expect(set.labelled).toBe(2);
  });

  it('[KLA-07] a fresh read that is closed or has a new title, a new body or a new stage stops the writes (invalid)', async () => {
    const found = rig([
      eventOf(1, ['priority:P2']),
      eventOf(2, ['priority:P2']),
      personOf(3),
      eventOf(4, ['priority:P2']),
      personOf(5),
      personOf(6),
    ]);
    const stale = found.boardNow();
    await value(found.tracker.closeIssue(1, 'completed'));
    await value(found.tracker.editIssueBody(3, 'A new body.'));
    found.tracker.setLabels(4, ['priority:P2', 'stage:plan']);
    found.tracker.setLabels(5, ['priority:P2', 'stage:red']);
    const fresh = fakeTracker(
      {
        repository: SAMPLE_REPOSITORY,
        login: 'octo',
        issues: [sampleIssue({ number: 2, title: 'Change 2', labels: ['priority:P2'] })],
      },
      fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' }),
    );
    const retitled = await value(
      setKinds(
        { tracker: fresh, log: fakeLog() },
        found.input({
          board: { ...stale, issues: stale.issues.filter((issue) => issue.number === 2) },
        }),
      ),
    );
    const set = await apply(found, {
      board: { ...stale, issues: stale.issues.filter((issue) => issue.number !== 2) },
    });
    expect(writesOf(fresh)).toStrictEqual([]);
    expect(signedOf(retitled.signed)).toStrictEqual([2]);
    expect(numbersAdded(found.tracker)).toStrictEqual([6]);
    expect(signedOf(set.signed)).toStrictEqual([1, 3, 4, 5, 6]);
  });

  it('[KLA-08] a second run over the new state writes nothing (valid)', async () => {
    const found = rig([eventOf(1, ['priority:P2']), personOf(2), eventOf(3, IN_PLAN, CHECK)]);
    await apply(found);
    const first = writesOf(found.tracker).length;
    const again = await apply(found);
    expect(first).toBe(5);
    expect(writesOf(found.tracker)).toHaveLength(first);
    expect(again.labelled).toBe(0);
  });

  it('[KLA-09] after a cut behind the first or the second write the next run finishes and repeats no write (exceptional)', async () => {
    const first = rig([eventOf(5, IN_PLAN, CHECK)]);
    first.tracker.failNext('removeLabel', 'outage');
    await apply(first);
    const cutAfterOne = writesOf(first.tracker).length;
    await apply(first);
    expect(writesOf(first.tracker).slice(cutAfterOne)).toStrictEqual([
      ['removeLabel', 5, 'wait:owner'],
      ['removeLabel', 5, 'stage:plan'],
    ]);
    const second = rig([eventOf(5, IN_PLAN, CHECK)]);
    second.tracker.before('removeLabel', () => {});
    second.tracker.before('removeLabel', () => {
      second.tracker.failNext('removeLabel', 'outage');
    });
    await apply(second);
    const cutAfterTwo = writesOf(second.tracker).length;
    expect(second.tracker.labelsOf(5)).toStrictEqual([
      'priority:P2',
      'stage:plan',
      'kind:tracking',
    ]);
    await apply(second);
    expect(writesOf(second.tracker).slice(cutAfterTwo)).toStrictEqual([
      ['removeLabel', 5, 'stage:plan'],
    ]);
  });

  it('[KLA-10] unreadable comments of an event in plan give no write and one failure (exceptional)', async () => {
    const found = rig([eventOf(5, IN_PLAN, CHECK)]);
    found.tracker.failNext('comments', 'outage');
    const set = await apply(found);
    expect(writesOf(found.tracker)).toStrictEqual([]);
    expect(eventsOf(found.log, 'kind-failed')).toStrictEqual([
      { issue: 5, why: 'fake comments failed: outage' },
    ]);
    expect(signedOf(set.signed)).toStrictEqual([5]);
  });

  it('[KLA-11] one pass labels events in plan first, then other events, then issues of a person, and at most 20 (valid)', async () => {
    const ordered = rig([personOf(1), eventOf(2, ['priority:P2']), eventOf(3, IN_PLAN, CHECK)]);
    await apply(ordered);
    expect(numbersAdded(ordered.tracker)).toStrictEqual([3, 2, 1]);
    const many = rig(range(21).map((number) => personOf(number)));
    const set = await apply(many);
    expect(numbersAdded(many.tracker)).toStrictEqual(range(20));
    expect(signedOf(set.signed)).toStrictEqual(range(21));
    expect(set.labelled).toBe(20);
    const held = rig([...range(21).map((number) => eventOf(number, IN_PLAN, CHECK)), personOf(22)]);
    const pulls = range(21).map((number) => boardPull(50 + number, number));
    await apply(held, { board: held.boardNow({ pulls }) });
    expect(numbersAdded(held.tracker)).toStrictEqual([22]);
  });

  it('[KLA-12] one failed write does not stop the walk, and two in a row end it (exceptional)', async () => {
    const apart = rig(range(4).map((number) => personOf(number)));
    const fail = (): void => {
      apart.tracker.failNext('addLabel', 'outage');
    };
    apart.tracker.before('addLabel', fail);
    apart.tracker.before('addLabel', () => {});
    apart.tracker.before('addLabel', fail);
    const set = await apply(apart);
    expect(numbersAdded(apart.tracker)).toStrictEqual([1, 2, 3, 4]);
    expect(set.labelled).toBe(2);
    const inRow = rig(range(4).map((number) => personOf(number)));
    inRow.tracker.failNext('addLabel', 'outage');
    inRow.tracker.failNext('addLabel', 'outage');
    await apply(inRow);
    expect(numbersAdded(inRow.tracker)).toStrictEqual([1, 2]);
    expect(eventsOf(inRow.log, 'kind-failed')).toStrictEqual([
      { issue: 1, why: 'fake addLabel failed: outage' },
      { issue: 2, why: 'fake addLabel failed: outage' },
    ]);
  });

  it('[KLA-13] the walk ends cleanly when the time is over, and an abort during a read writes nothing more (exceptional)', async () => {
    const timed = rig([personOf(1), personOf(2)]);
    const set = await apply(timed, { mayGoOn: () => numbersAdded(timed.tracker).length === 0 });
    expect(numbersAdded(timed.tracker)).toStrictEqual([1]);
    expect(signedOf(set.signed)).toStrictEqual([1, 2]);
    expect(set.labelled).toBe(1);
    const aborted = rig([personOf(1), personOf(2)]);
    const controller = cancellation();
    aborted.tracker.before('issue', () => {
      controller.abort();
    });
    await run(setKinds(aborted.ports, aborted.input()), {}, { signal: controller.signal });
    expect(writesOf(aborted.tracker)).toStrictEqual([]);
  });

  it('[KLA-14] a read back with the old labels is a failure (exceptional)', async () => {
    const found = rig([personOf(8)]);
    found.tracker.before('issue', () => {});
    found.tracker.before('issue', () => {
      found.tracker.setLabels(8, ['priority:P2']);
    });
    const set = await apply(found);
    expect(eventsOf(found.log, 'kind-failed')).toStrictEqual([{ issue: 8, why: 'read-back' }]);
    expect(eventsOf(found.log, 'kind-set')).toStrictEqual([]);
    expect(set.labelled).toBe(0);
    const back = rig([eventOf(5, IN_PLAN, CHECK)]);
    back.tracker.before('issue', () => {});
    back.tracker.before('issue', () => {
      back.tracker.setLabels(5, ['priority:P2', 'stage:plan', 'kind:tracking']);
    });
    const stayed = await apply(back);
    expect(eventsOf(back.log, 'kind-failed')).toStrictEqual([{ issue: 5, why: 'read-back' }]);
    expect(eventsOf(back.log, 'kind-set')).toStrictEqual([]);
    expect(stayed.labelled).toBe(0);
  });

  it('[KLA-15] a batch item with no comments is read alone, so a live claim or a read that fails stops the writes (exceptional)', async () => {
    for (const fails of [false, true]) {
      const found = rig([eventOf(5, IN_PLAN, CHECK)], {
        5: [commentOf(claimLine(inMinutes(10)))],
      });
      const batches: (readonly number[])[] = [];
      const heldItems: NonNullable<KindPorts['tracker']['heldItems']> = (numbers) =>
        op<{ errors: TrackerError }>('test-held-items')(async () => {
          batches.push(numbers);
          const issue = found.tracker.issueOf(5);
          const items = new Map<number, HeldItem>();
          if (issue !== undefined) items.set(5, { issue, comments: undefined, blockers: [] });
          return Promise.resolve(items);
        });
      if (fails) found.tracker.failNext('comments', 'outage');
      const tracker = { ...found.tracker, heldItems };
      await value(setKinds({ tracker, log: found.log }, found.input({ batch: 10 })));
      expect(batches).toStrictEqual([[5]]);
      expect(writesOf(found.tracker)).toStrictEqual([]);
      expect(eventsOf(found.log, 'kind-failed')).toStrictEqual(
        fails ? [{ issue: 5, why: 'fake comments failed: outage' }] : [],
      );
    }
  });

  it('[KLA-16] with the removal off an open PR, a claim ref and a live claim still stop the label on an event in plan (invalid)', async () => {
    const found = rig(
      [1, 2, 3, 4].map((number) => eventOf(number, IN_PLAN, CHECK)),
      { 3: [commentOf(claimLine(inMinutes(10)))] },
    );
    await apply(found, {
      clears: false,
      board: found.boardNow({
        pulls: [boardPull(50, 1)],
        claimRefs: new Set([claimRef('plan', 2)]),
      }),
    });
    expect(writesOf(found.tracker)).toStrictEqual([['addLabel', 4, 'kind:tracking']]);
  });

  it('[KLA-17] the check command is read from the fresh issue, so a command that left the body keeps the wait for the owner (invalid)', async () => {
    const found = rig([eventOf(5, IN_PLAN, CHECK)]);
    const stale = found.boardNow();
    await value(found.tracker.editIssueBody(5, 'No command here.'));
    await apply(found, { board: stale });
    expect(found.tracker.labelsOf(5)).toStrictEqual(['priority:P2', 'wait:owner', 'kind:tracking']);
  });

  it('[KLA-18] each batch item is judged by its own text and its own comments, and an issue that the batch lacks is read alone (invalid, valid)', async () => {
    const found = rig(
      [
        eventOf(1, IN_PLAN, CHECK),
        eventOf(2, IN_PLAN, CHECK),
        eventOf(3, IN_PLAN, CHECK),
        eventOf(4, IN_PLAN, 'No command here.'),
        eventOf(5, IN_PLAN, CHECK),
        eventOf(6, IN_PLAN, CHECK),
      ],
      {
        2: [commentOf(claimLine(inMinutes(10)))],
        3: [commentOf('## Q3: Should this close?')],
        5: [commentOf(claimLine(inMinutes(10)))],
      },
    );
    const board = found.boardNow();
    const moved = ['priority:P2', 'stage:red'];
    found.tracker.setLabels(6, moved);
    const heldItems: NonNullable<KindPorts['tracker']['heldItems']> = (numbers) =>
      op<{ errors: TrackerError }>('test-held-items')(async (ctx) => {
        const items = new Map<number, HeldItem>();
        for (const number of numbers.filter((each) => each < 5)) {
          const issue = found.tracker.issueOf(number);
          const comments = await ctx.use(found.tracker.comments(number));
          if (issue !== undefined) items.set(number, { issue, comments, blockers: [] });
        }
        return items;
      });
    const tracker = { ...found.tracker, heldItems };
    await value(setKinds({ tracker, log: found.log }, found.input({ board, batch: 10 })));
    const waits = ['priority:P2', 'wait:owner', 'kind:tracking'];
    expect([1, 2, 3, 4, 5, 6].map((number) => found.tracker.labelsOf(number))).toStrictEqual([
      ['priority:P2', 'kind:tracking'],
      IN_PLAN,
      waits,
      waits,
      IN_PLAN,
      moved,
    ]);
  });

  it('[KLA-19] [regression] a missing batch member gets an individual check and the complete event cleanup', async () => {
    const found = rig([eventOf(9, IN_PLAN, CHECK)]);
    const asked: (readonly number[])[] = [];
    const heldItems: NonNullable<KindPorts['tracker']['heldItems']> = (numbers) =>
      op('test-missing-event')(async () => {
        asked.push(numbers);
        return Promise.resolve(new Map<number, HeldItem>());
      });
    const tracker = { ...found.tracker, heldItems };
    await value(setKinds({ tracker, log: found.log }, found.input({ batch: 2 })));
    expect(asked).toStrictEqual([[9]]);
    expect(found.tracker.calls.map((call) => [call.method, ...call.args])).toStrictEqual([
      ['issue', 9],
      ['comments', 9],
      ['addLabel', 9, 'kind:tracking'],
      ['removeLabel', 9, 'wait:owner'],
      ['removeLabel', 9, 'stage:plan'],
      ['issue', 9],
    ]);
    expect(found.tracker.labelsOf(9)).toStrictEqual(['priority:P2', 'kind:tracking']);
  });
});
