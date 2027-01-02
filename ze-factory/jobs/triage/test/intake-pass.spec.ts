import { describe, expect, it } from '@rstest/core';
import { op } from '@better-effect/kernel';
import type { HeldItem } from '@better-effect/zf-ports';
import { isNumber, isRecord, isString } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { sampleIssue } from '@better-effect/zf-testkit';
import type {
  BoardIssue,
  DirectorConfig,
  IssueSnapshot,
  TrackerError,
} from '@better-effect/zf-model';
import { tickJobs } from '@better-effect/zf-jobs';
import {
  JOB_CONFIG,
  boardIssue,
  jobNode,
  jobSlot,
  jobWorld,
  value,
} from '@better-effect/zf-jobs/testkit';
import { INTAKE_LIMITS_TEXT } from './support/triage-kit.ts';
import type { JobNode, SimRig } from '@better-effect/zf-jobs/testkit';
import { triageRig } from './support/triage-kit.ts';

const MINUTE = 60_000;
const TICK = 15_000;
const TICKS_OF_A_PASS = 40;
const SENTENCE = 'A person builds this issue.';
const READS = {
  intake: { runnerTakes: true, skipIdlePass: true, setsKinds: true, readsOnce: true },
};
const OFF = { intake: { runnerTakes: true, skipIdlePass: true } };

function deferred(over: Partial<BoardIssue> = {}): BoardIssue {
  return boardIssue(5, ['priority:P2'], { body: 'This epic tracks it.', ...over });
}

function rigOf(issues: readonly IssueSnapshot[] = [], director: Partial<DirectorConfig> = READS) {
  const world = jobWorld({ issues });
  const node = jobNode(world, jobSlot('triage'));
  return { world, node, rig: triageRig(node, { director, passMs: MINUTE }) };
}

async function pass(node: JobNode, rig: SimRig, issues: readonly BoardIssue[]): Promise<number> {
  rig.sim.board.issues = issues;
  const before = rig.sim.sends.length;
  for (let tick = 0; tick < TICKS_OF_A_PASS; tick += 1) {
    await value(tickJobs(rig.ports, { memory: rig.memory, retiring: new Set() }));
    await node.world.clock.advance(TICK);
  }
  return rig.sim.sends.length - before;
}

async function sendsOf(
  node: JobNode,
  rig: SimRig,
  boards: readonly (readonly BoardIssue[])[],
): Promise<readonly number[]> {
  const sends: number[] = [];
  for (const issues of boards) sends.push(await pass(node, rig, issues));
  return sends;
}

function filesEndingIn(node: JobNode, ending: string) {
  return Object.entries(node.files.runFiles()).filter(([key]) => key.endsWith(ending));
}

function recordOf(text: string): Readonly<Record<string, unknown>> {
  const parsed = parseJson(text);
  return parsed.kind === 'ok' && isRecord(parsed.value) ? parsed.value : {};
}

function lastDeferred(node: JobNode): readonly number[] {
  const text = filesEndingIn(node, '/inputs/intake.json').at(-1)?.[1] ?? '';
  const { deferred: entries } = recordOf(text);
  return Array.isArray(entries)
    ? entries.flatMap((entry) =>
        isRecord(entry) && isNumber(entry['number']) ? [entry['number']] : [],
      )
    : [];
}

function eventIssue(number: number): IssueSnapshot {
  return sampleIssue({ number, title: 'event: CI completes', body: '', labels: ['priority:P2'] });
}
function onBoard(issue: IssueSnapshot): BoardIssue {
  return boardIssue(issue.number, issue.labels, { title: issue.title, body: issue.body });
}
function batches(rig: SimRig, node: JobNode, omit = false) {
  const asked: (readonly number[])[] = [];
  const heldItems: NonNullable<typeof rig.ports.tracker.heldItems> = (numbers) =>
    op('test-intake-groups')(async () => {
      asked.push(numbers);
      const items = new Map<number, HeldItem>();
      if (!omit)
        for (const n of numbers) {
          const issue = node.world.tracker.issueOf(n);
          if (issue !== undefined) items.set(n, { issue, comments: [], blockers: [] });
        }
      return Promise.resolve(items);
    });
  const tracker = { ...rig.ports.tracker, heldItems };
  return { asked, rig: { ...rig, ports: { ...rig.ports, tracker } } };
}

describe('intake pass: a model reads an unchanged deferred issue once, and the pass sets the kind labels first', () => {
  it('[KPS-01] two passes over one unchanged deferred issue give one send (valid)', async () => {
    const { node, rig } = rigOf();
    expect(await sendsOf(node, rig, [[deferred()], [deferred()]])).toStrictEqual([1, 0]);
  });

  it('[KPS-02] a new title, a new body and a new label each give one more send (valid)', async () => {
    const { node, rig } = rigOf();
    const title = deferred({ title: 'A new title' });
    const body = { ...title, body: 'This epic tracks all of it.' };
    const labels = { ...body, labels: ['priority:P2', 'scope:tools'] };
    expect(
      await sendsOf(node, rig, [[deferred()], [title], [body], [labels], [labels]]),
    ).toStrictEqual([1, 1, 1, 1, 0]);
  });

  it('[KPS-03] a pass that failed or gave a bad result sends the issue again (exceptional)', async () => {
    for (const result of ['failed', 'bad', 'missing'] as const) {
      const { node, rig } = rigOf();
      rig.sim.result = result;
      const first = await pass(node, rig, [deferred()]);
      rig.sim.result = 'completed';
      const rest = await sendsOf(node, rig, [[deferred()], [deferred()]]);
      expect([first, ...rest]).toStrictEqual([1, 1, 0]);
    }
  });

  it('[KPS-04] a new runner on the same home sends nothing again, and a runner with another home does (exceptional)', async () => {
    const { node, rig } = rigOf();
    const first = await pass(node, rig, [deferred()]);
    const same = await pass(node, triageRig(node, { director: READS, passMs: MINUTE }), [
      deferred(),
    ]);
    const moved = { ...JOB_CONFIG, home: '/home/octo/other-home' };
    const away = triageRig(node, { director: READS, passMs: MINUTE, config: moved });
    const other = await pass(node, away, [deferred()]);
    expect([first, same, other]).toStrictEqual([1, 0, 1]);
  });

  it('[KPS-05] [regression] an issue with no priority is sent also when it was read before (valid)', async () => {
    const { node, rig } = rigOf();
    const bare = boardIssue(9, []);
    expect(await sendsOf(node, rig, [[bare], [bare]])).toStrictEqual([1, 1]);
  });

  it('[KPS-06] an issue of a person and an event issue get their labels, and no session starts (valid)', async () => {
    const person = { number: 6, labels: ['priority:P2'], body: SENTENCE, title: 'Issue 6' };
    const event = { number: 7, labels: ['priority:P2'], body: '', title: 'event: it ends' };
    const { world, node, rig } = rigOf([sampleIssue(person), sampleIssue(event)]);
    const board = [person, event].map((issue) =>
      boardIssue(issue.number, issue.labels, { title: issue.title, body: issue.body }),
    );
    expect(await pass(node, rig, board)).toBe(0);
    expect(world.tracker.labelsOf(6)).toStrictEqual(['priority:P2', 'kind:person-built']);
    expect(world.tracker.labelsOf(7)).toStrictEqual(['priority:P2', 'kind:tracking']);
  });

  it('[KPS-13] [regression] a fresh event title stops a take only with kind labels enabled', async () => {
    const labels = ['priority:P2'];
    const issue = sampleIssue({ number: 6, title: 'event: CI completes', body: '', labels });
    const board = [boardIssue(6, labels, { title: 'Update docs', body: '' })];
    for (const mode of ['single', 'batch', 'miss'] as const) {
      for (const keys of [{}, { setsKinds: false }, { setsKinds: true }]) {
        const batch = mode === 'single' ? 0 : 2;
        const { world, node, rig } = rigOf([issue], { intake: { ...OFF.intake, ...keys, batch } });
        const groups = batches(rig, node, mode === 'miss');
        await pass(node, groups.rig, board);
        expect(groups.asked).toStrictEqual(batch === 0 ? [] : [[6]]);
        const issueReads = world.tracker.calls.filter(
          (call) => call.method === 'issue' && call.args[0] === 6,
        );
        const file = recordOf(filesEndingIn(node, '/inputs/intake.json').at(-1)?.[1] ?? '');
        const skip = keys.setsKinds === true;
        expect(file['skipped']).toStrictEqual(skip ? [{ number: 6, why: 'changed' }] : []);
        expect(file['taken']).toStrictEqual(skip ? [] : [{ number: 6 }]);
        expect(
          world.tracker.calls.filter((call) => call.method === 'addLabel').map((call) => call.args),
        ).toStrictEqual(skip ? [] : [[6, 'stage:plan']]);
        expect(issueReads).toHaveLength(Number(mode !== 'batch') + Number(!skip));
      }
    }
  });

  it('[KPS-14] [regression] a kind pass requests two events and then one', async () => {
    const issues = [6, 7, 8].map(eventIssue);
    const { node, rig, world } = rigOf(issues, { intake: { ...READS.intake, batch: 2 } });
    const groups = batches(rig, node);
    await pass(node, groups.rig, issues.map(onBoard));
    expect(groups.asked).toStrictEqual([[6, 7], [8]]);
    expect(issues.map((issue) => world.tracker.labelsOf(issue.number))).toStrictEqual(
      issues.map(() => ['priority:P2', 'kind:tracking']),
    );
  });

  it('[KPS-15] [regression] a kind write consuming the shared ten minutes stops both walks', async () => {
    const normal = sampleIssue({
      number: 8,
      labels: ['priority:P2'],
      title: 'Update docs',
      body: '',
    });
    const issues = [eventIssue(6), eventIssue(7), normal];
    const { world, rig } = rigOf(issues);
    rig.sim.board.issues = issues.map(onBoard);
    const { tracker } = rig.ports;
    const addLabel: typeof tracker.addLabel = (number, label) =>
      op<{ errors: TrackerError }>('test-slow-kind')(async (ctx) => {
        if (number === 6) await world.clock.advance(10 * MINUTE);
        return ctx.use(tracker.addLabel(number, label));
      });
    const ports = { ...rig.ports, tracker: { ...tracker, addLabel } };
    for (let i = 0; i < TICKS_OF_A_PASS && rig.sim.board.reads === 0; i++) {
      await value(tickJobs(ports, { memory: rig.memory, retiring: new Set() }));
      await world.clock.advance(TICK);
    }
    expect(
      world.tracker.calls.filter((call) => call.method === 'addLabel').map((call) => call.args),
    ).toStrictEqual([[6, 'kind:tracking']]);
    expect(
      world.tracker.calls
        .filter((call) => call.method === 'issue' && [6, 7, 8].includes(Number(call.args[0])))
        .map((call) => call.args[0]),
    ).toStrictEqual([6, 6]);
  });

  it('[KPS-16] [regression] a board failure leaves existing triage memory unread and unwritten', async () => {
    const { node, rig } = rigOf();
    await pass(node, rig, [deferred()]);
    const memory = filesEndingIn(node, '/job-memory/triage.json');
    expect(memory).toHaveLength(1);
    const calls: string[] = [];
    const { runs } = node.files;
    const files = {
      ...node.files,
      runs: {
        ...runs,
        read: (dir: string, name: string) => {
          if (name === 'triage.json') calls.push('read');
          return runs.read(dir, name);
        },
        write: (dir: string, name: string, text: string) => {
          if (name === 'triage.json') calls.push('write');
          return runs.write(dir, name, text);
        },
      },
    };
    rig.sim.board.failure = 'board failed';
    await pass(node, { ...rig, ports: { ...rig.ports, files } }, [deferred()]);
    expect(
      node.log.events
        .filter((entry) => entry.event === 'intake-input-missing')
        .map((entry) => entry.detail),
    ).toStrictEqual([{ why: 'board failed' }]);
    expect(calls).toStrictEqual([]);
    expect(filesEndingIn(node, '/job-memory/triage.json')).toStrictEqual(memory);
  });

  it('[KPS-07] with room for one, a new deferred issue takes the place behind one that was read (valid)', async () => {
    const node = jobNode(jobWorld(), jobSlot('triage'));
    const limitsText = INTAKE_LIMITS_TEXT.replaceAll(/\d+/gu, '1');
    const narrow = triageRig(node, { director: READS, passMs: MINUTE, limitsText });
    const older = deferred();
    const newer = deferred({ number: 6, createdAt: '2026-12-02T00:00:00Z' });
    await pass(node, narrow, [older]);
    expect(lastDeferred(node)).toStrictEqual([5]);
    await pass(node, narrow, [older, newer]);
    expect(lastDeferred(node)).toStrictEqual([6]);
  });

  it('[KPS-08] [regression] with no new key no label is written, no memory file is made and each pass sends (valid)', async () => {
    const event = { number: 7, labels: ['priority:P2'], body: SENTENCE, title: 'event: it ends' };
    const { world, node, rig } = rigOf([sampleIssue(event)], OFF);
    const board = [boardIssue(7, event.labels, { title: event.title, body: event.body })];
    expect(await sendsOf(node, rig, [board, board])).toStrictEqual([1, 1]);
    expect(world.tracker.labelsOf(7)).toStrictEqual(['priority:P2']);
    expect(filesEndingIn(node, '/job-memory/triage.json')).toStrictEqual([]);
  });

  it('[KPS-09] a sent run id with a parent step reads no file and counts as not completed (invalid)', async () => {
    const { node, rig } = rigOf();
    await pass(node, rig, [deferred()]);
    const [path, text] = filesEndingIn(node, '/job-memory/triage.json')[0] ?? ['', ''];
    expect(text).not.toBe('');
    const memory = recordOf(text);
    const sent = isRecord(memory['sent']) ? memory['sent'] : {};
    const runId = `zz/../${isString(sent['runId']) ? sent['runId'] : ''}`;
    await value(
      node.files.runs.write(
        path.slice(0, path.lastIndexOf('/')),
        'triage.json',
        JSON.stringify({ ...memory, sent: { ...sent, runId } }),
      ),
    );
    const reads: string[] = [];
    const { read } = node.files.runs;
    const spied = {
      ...rig.ports,
      files: {
        ...node.files,
        runs: {
          ...node.files.runs,
          read: (dir: string, name: string) => {
            reads.push(dir);
            return read(dir, name);
          },
        },
      },
    };
    expect(await pass(node, { ...rig, ports: spied }, [deferred()])).toBe(1);
    expect(reads.filter((dir) => dir.includes('..'))).toStrictEqual([]);
  });

  it('[KPS-10] an issue that had a stage, waited for the owner or had a blocker is sent once more when it comes back (exceptional)', async () => {
    const away = [
      deferred({ labels: ['priority:P2', 'stage:plan'] }),
      deferred({ labels: ['priority:P2', 'wait:owner'] }),
      deferred({ blockedBy: 1 }),
    ];
    for (const gone of away) {
      const { node, rig } = rigOf();
      expect(
        await sendsOf(node, rig, [[deferred()], [gone], [deferred()], [deferred()]]),
      ).toStrictEqual([1, 0, 1, 0]);
    }
  });

  it('[KPS-11] a wait and a stage of an event in plan go only with both keys on (invalid, valid)', async () => {
    const body = '## Check command\n\n```sh\ngh pr view 5006\n```';
    const labels = ['priority:P2', 'stage:plan', 'wait:owner'];
    const event = { number: 7, labels, body, title: 'event: it ends' };
    const kept = [...labels, 'kind:tracking'];
    const rows = [
      { keys: { setsKinds: true }, after: kept },
      { keys: { setsKinds: true, clearsEvents: false }, after: kept },
      { keys: { setsKinds: true, clearsEvents: true }, after: ['priority:P2', 'kind:tracking'] },
      { keys: { clearsEvents: true }, after: labels },
    ];
    for (const { keys, after } of rows) {
      const config = { ...OFF, intake: { ...OFF.intake, ...keys } };
      const { world, node, rig } = rigOf([sampleIssue(event)], config);
      await pass(node, rig, [boardIssue(7, labels, { title: event.title, body })]);
      expect(world.tracker.labelsOf(7)).toStrictEqual(after);
    }
  });

  it('[KPS-12] an issue that did not fit into the list is not taken as read (valid)', async () => {
    const node = jobNode(jobWorld(), jobSlot('triage'));
    const limitsText = INTAKE_LIMITS_TEXT.replaceAll(/\d+/gu, '1');
    const narrow = triageRig(node, { director: READS, passMs: MINUTE, limitsText });
    const both = [deferred(), deferred({ number: 6, createdAt: '2026-12-02T00:00:00Z' })];
    const seen: (readonly number[])[] = [];
    const sends: number[] = [];
    for (let at = 0; at < 3; at += 1) {
      sends.push(await pass(node, narrow, both));
      seen.push(lastDeferred(node));
    }
    expect(sends).toStrictEqual([1, 1, 0]);
    expect(seen.slice(0, 2)).toStrictEqual([[5], [6]]);
  });
});
