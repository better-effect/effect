import { describe, expect, it } from '@rstest/core';
import { err, fakeClock, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { StateError } from '@better-effect/zf-model';
import type { IssueSnapshot } from '@better-effect/zf-model';
import { TEST_REQUEST, jobSessionEnv, jobUnset, sessionEnv } from '@better-effect/zf-sessions';
import {
  EVENTS_TAIL,
  eventsTail,
  jobLine,
  jobOrderText,
  logLines,
  parseJobResult,
  runReport,
  writeJobOrder,
} from '../src/job-order.ts';
import type { JobConfig, JobOrderInput, JobOrderPorts, TeamState } from '../src/job-order.ts';
import { stateCell } from '@better-effect/zf-state';
import {
  fakeFiles,
  fakeExec,
  fakeLog,
  fakeTracker,
  sampleIssue,
  SAMPLE_ISO,
  SAMPLE_REPOSITORY,
  SAMPLE_SWEEP_LOG,
  SAMPLE_TIME,
  sampleState,
} from '@better-effect/zf-testkit';
import { fakeHarness, fakeHarnesses } from '@better-effect/zf-harness-contract/testkit';
import type { ExecRule } from '@better-effect/zf-testkit';
import { SAMPLE_JOBS, boardIssue, boardKit, kitPorts } from '../src/testkit/index.ts';
import type { IntakePorts } from '../src/job-intake.ts';

const RUN = 'octo/mbp/mbp-sweep@20261218T100000Z';
const RUN_DIR = '/work/effect/.git/scratch/octo/mbp/mbp-sweep@20261218T100000Z';
const HOME = '/home/octo/.better-effect/agent-director';

const CONFIG: JobConfig = {
  mainClone: '/work/effect',
  home: HOME,
  jobTasks: {
    sweep: 'process/tasks/sweep.md',
    watch: 'process/tasks/watch.md',
    polish: 'process/tasks/polish.md',
    heal: 'process/tasks/heal.md',
    triage: 'process/tasks/triage.md',
  },
  workerReport: ['node', 'worker.ts'],
  otelReport: ['node', 'otel.ts'],
  hostRules: ['Do not touch a terminal of the session host that you did not open.'],
};

const INPUT: JobOrderInput = {
  job: 'sweep',
  agentId: 'octo/mbp/mbp-sweep',
  model: 'claude-sonnet-5-5',
  runId: RUN,
  runDir: RUN_DIR,
  mainClone: '/work/effect',
  taskFile: 'process/tasks/sweep.md',
  passEndsAt: '2026-12-18T10:30:00Z',
};

function result(patch: Record<string, unknown> = {}): string {
  return JSON.stringify({
    version: 1,
    runId: RUN,
    outcome: 'completed',
    summary: 'The sweep is done.',
    note: 'https://github.com/better-effect/effect/issues/900#issuecomment-1',
    ...patch,
  });
}

async function value<A, E>(source: Op<A, E>): Promise<A> {
  const done = await source({});
  if (done.kind !== 'ok') return panic(new Error(`the op did not return: ${done.kind}`));
  return done.value;
}

function lease(minutesAgo: number): string {
  return `JOB LEASE job=sweep holder=octo/mbp/mbp-sweep model=m vendor=claude lease-until=${SAMPLE_ISO} run=none#${String(minutesAgo)}`;
}

function comment(id: number, ageMs: number, body: string) {
  const at = new Date(SAMPLE_TIME - ageMs).toISOString();
  return {
    id,
    url: `https://github.com/${SAMPLE_REPOSITORY}/issues/${String(SAMPLE_SWEEP_LOG)}#issuecomment-${String(id)}`,
    author: 'octo',
    createdAt: at,
    updatedAt: at,
    body,
    trusted: true,
  };
}

interface World {
  readonly ports: JobOrderPorts;
  readonly files: ReturnType<typeof fakeFiles>;
  readonly log: ReturnType<typeof fakeLog>;
  readonly tracker: ReturnType<typeof fakeTracker>;
}

function world(
  over: {
    rules?: readonly ExecRule[];
    comments?: ReturnType<typeof comment>[];
    events?: string;
    intake?: IntakePorts;
    config?: JobConfig;
    issues?: readonly IssueSnapshot[];
  } = {},
): World {
  const clock = fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' });
  const state = sampleState();
  const files = fakeFiles({
    state,
    texts: over.events === undefined ? {} : { [`${HOME}/events.jsonl`]: over.events },
  });
  const tracker = fakeTracker(
    {
      repository: SAMPLE_REPOSITORY,
      login: 'octo',
      sweepLog: SAMPLE_SWEEP_LOG,
      comments: { [SAMPLE_SWEEP_LOG]: over.comments ?? [] },
      ...(over.issues === undefined ? {} : { issues: over.issues }),
    },
    clock,
  );
  const log = fakeLog();
  const exec = fakeExec(
    over.rules ?? [
      { match: ['node', 'worker.ts'], output: { stdout: '{"workers":1}' } },
      { match: ['node', 'otel.ts'], output: { stdout: '{"otel":true}' } },
    ],
  );
  const ports: JobOrderPorts = {
    exec,
    files,
    tracker,
    state: stateCell(files.state, state),
    config: over.config ?? CONFIG,
    clock,
    log,
    ...(over.intake === undefined ? {} : { intake: over.intake }),
  };
  return { ports, files, log, tracker };
}

function teamOf(w: World): TeamState {
  const text = w.files.runFiles()[`${RUN_DIR}/inputs/team-state.json`] ?? '';
  const parsed = parseJson(text);
  if (parsed.kind !== 'ok' || !isTeamState(parsed.value)) {
    return panic(new Error('team-state.json is missing'));
  }
  return parsed.value;
}

function isTeamState(candidate: unknown): candidate is TeamState {
  return isRecord(candidate) && candidate['version'] === 1 && isRecord(candidate['reports']);
}

describe('job-order: unit tests generated from this BDD description: Feature: a job session gets its environment, its inputs, its order and one line, and answers with a small result file. Given a job, an agent id, a run folder and the reports of the team, When the order is made, Then the session reads the same parts word for word, each job line holds the phrase that the telemetry report knows, a result file is checked key by key, every failed read leaves a partial input and no failure, the end of the order names the five keys of the result exactly, with the runner take on the runner moves the prioritized candidates to plan before the model starts and the order reports an idle pass when no model work is left', () => {
  it('[JOR-01] jobOrderText holds the six parts, the task file of the job and the paths of the run folder (valid)', () => {
    const text = jobOrderText(INPUT, CONFIG.hostRules);
    for (const part of [
      '# Job order ',
      '## Who you are',
      '## What you do',
      '## Your inputs',
      '## Rules',
      '## How you end',
    ]) {
      expect(text).toContain(part);
    }
    expect(text).toContain('Read /work/effect/process/tasks/sweep.md and do its steps in order.');
    expect(text).toContain(`${RUN_DIR}/inputs/team-state.json`);
    expect(text).toContain(`${RUN_DIR}/result.json.tmp`);
    expect(text).toContain(`"runId": "${RUN}"`);
    expect(text).toContain('You are sweep octo/mbp/mbp-sweep, model claude-sonnet-5-5.');
  });

  it('[JOR-15] the rules of the session host stand as rule 10 and each further host rule gets the next number (valid)', () => {
    const text = jobOrderText(INPUT, CONFIG.hostRules);
    expect(text).toContain(
      '10. Do not touch a terminal of the session host that you did not open.',
    );
    const two = jobOrderText(INPUT, ['first host rule', 'second host rule']);
    expect(two).toContain('10. first host rule\n11. second host rule\n');
    const none = jobOrderText(INPUT, []);
    expect(none).not.toContain('10. ');
    expect(none).toContain('9. Each tracker write of your task');
  });

  it('[JOR-30] rule 8 names the end of the pass as an ISO time and says that the runner cuts the pass then (valid)', () => {
    const text = jobOrderText(INPUT, []);
    expect(text).toContain('8. Your pass ends at 2026-12-18T10:30:00Z. The runner cuts it then.\n');
  });

  it('[JOR-31] rule 9 tells the job to make each tracker write safe to repeat (valid)', () => {
    const text = jobOrderText(INPUT, []);
    expect(text).toContain(
      '9. Each tracker write of your task must be safe to repeat: read first, and skip a write that stands. A pass can be cut at its end. The next pass of the job repeats the steps, and so it finishes a cut write.\n',
    );
  });

  it('[JOR-40] the job order of the triage names the triage task file, the job triage and the rules that keep a job to the tracker actions of its task, and the phrase of the triage is its own (valid, invalid)', () => {
    const input = {
      ...INPUT,
      job: 'triage' as const,
      agentId: 'octo/mbp/mbp-triage',
      taskFile: CONFIG.jobTasks['triage'] ?? '',
    };
    const text = jobOrderText(input, CONFIG.hostRules);
    expect(text).toContain('You are triage octo/mbp/mbp-triage, model claude-sonnet-5-5.');
    expect(text).toContain('You run the job triage of the team.');
    expect(text).toContain('Read /work/effect/process/tasks/triage.md and do its steps in order.');
    expect(text).toContain('3. You may use the tracker actions that your task names.');
    expect(text).toContain('5. Do not claim, beat or release an item.');
    expect(text).not.toContain('sweep.md');
  });

  it('[JOR-41] the order of the triage names the intake input in one line and the sweep order names none, and a missing input says to take nothing (valid, invalid)', () => {
    const triage = { ...INPUT, job: 'triage' as const };
    const named = jobOrderText(triage, [], 'file');
    expect(named).toContain(`- ${RUN_DIR}/inputs/intake.json: the intake input of this pass.`);
    expect(named.split('\n').filter((line) => line.includes('intake.json'))).toHaveLength(1);
    const missing = jobOrderText(triage, [], 'missing');
    expect(missing).toContain('- The intake input is missing in this pass');
    expect(missing).toContain('Take no issue into plan in this pass.');
    expect(missing).not.toContain('intake.json');
    for (const text of [jobOrderText(INPUT, []), jobOrderText(INPUT, [], 'none')]) {
      expect(text).not.toContain('intake');
    }
  });

  it('[JOR-42] a triage order writes inputs/intake.json beside the team state and names it, a sweep order writes none and reads no board (valid, invalid)', async () => {
    const kit = boardKit([
      boardIssue(1, ['stage:plan']),
      boardIssue(2, ['priority:P1']),
      boardIssue(3, []),
    ]);
    const w = world({ intake: kitPorts(kit) });
    const triage = { ...INPUT, job: 'triage' as const, logIssue: SAMPLE_SWEEP_LOG };
    await value(writeJobOrder(w.ports, triage));
    const written = w.files.runFiles();
    const parsed = parseJson(written[`${RUN_DIR}/inputs/intake.json`] ?? '');
    expect(parsed.kind).toBe('ok');
    expect(parsed.kind === 'ok' ? parsed.value : undefined).toMatchObject({
      version: 2,
      stage: 'plan',
      pickableInPlan: 1,
      room: 5,
      candidates: [{ number: 2 }, { number: 3 }],
      unprioritized: [1, 3],
    });
    expect(written[`${RUN_DIR}/inputs/team-state.json`]).toBeDefined();
    expect(written[`${RUN_DIR}/job-order.md`]).toContain('inputs/intake.json');
    expect(kit.reads).toBe(1);
    const sweep = world({ intake: kitPorts(boardKit()) });
    await value(writeJobOrder(sweep.ports, { ...INPUT, logIssue: SAMPLE_SWEEP_LOG }));
    expect(sweep.files.runFiles()[`${RUN_DIR}/inputs/intake.json`]).toBeUndefined();
    expect(sweep.files.runFiles()[`${RUN_DIR}/job-order.md`]).not.toContain('intake');
  });

  it('[JOR-43] a failed board read writes no intake file, puts the missing line in the order, logs one event with the first line of the error and does not fail the pass (invalid, exceptional)', async () => {
    const kit = boardKit();
    kit.failure = 'gh: HTTP 502\nGateway\nmore';
    const w = world({ intake: kitPorts(kit) });
    const done = await value(
      writeJobOrder(w.ports, { ...INPUT, job: 'triage', logIssue: SAMPLE_SWEEP_LOG }),
    );
    expect(done.orderFile).toBe(`${RUN_DIR}/job-order.md`);
    const files = w.files.runFiles();
    expect(files[`${RUN_DIR}/inputs/intake.json`]).toBeUndefined();
    expect(files[`${RUN_DIR}/inputs/team-state.json`]).toBeDefined();
    expect(files[`${RUN_DIR}/job-order.md`]).toContain('The intake input is missing in this pass');
    const events = w.log.events.filter((event) => event.event === 'intake-input-missing');
    expect(events).toHaveLength(1);
    expect(events[0]?.detail).toStrictEqual({ why: 'gh: HTTP 502' });
  });

  it('[JOR-44] a triage order with no board source or with an intake line that is not valid says the input is missing and logs why (invalid, exceptional)', async () => {
    const none = world();
    await value(writeJobOrder(none.ports, { ...INPUT, job: 'triage', logIssue: SAMPLE_SWEEP_LOG }));
    expect(
      none.log.events.find((event) => event.event === 'intake-input-missing')?.detail,
    ).toStrictEqual({
      why: 'no board source',
    });
    expect(none.files.runFiles()[`${RUN_DIR}/job-order.md`]).toContain('intake input is missing');
    const bad = world({ intake: { ...kitPorts(boardKit()), limits: undefined } });
    await value(writeJobOrder(bad.ports, { ...INPUT, job: 'triage', logIssue: SAMPLE_SWEEP_LOG }));
    expect(
      bad.log.events.find((event) => event.event === 'intake-input-missing')?.detail,
    ).toStrictEqual({
      why: 'the intake line of the limits file is not valid',
    });
  });

  it('[JOR-45] the end of the order says exactly five keys, no code fence, counts and not lists, a note that is never empty and never null, and rule 6 gives none as the default note (valid)', () => {
    const text = jobOrderText(INPUT, []);
    expect(text).toContain('It has exactly these five keys and no other key:');
    expect(text).toContain('no code fence');
    expect(text).toContain('Give counts, not lists of issues');
    expect(text).toContain('Never empty, never null.');
    expect(text).toContain(`- runId: exactly ${RUN}.`);
    expect(text).toContain(
      '6. Write a note only when your task says so. When it does not, your note is none.',
    );
    expect(text).toContain(
      `Write ${RUN_DIR}/result.json.tmp, then rename it to ${RUN_DIR}/result.json.`,
    );
    expect(text.split('\n').filter((line) => /^\d+\. /u.test(line))).toHaveLength(9);
  });

  it('[JOR-46] with the runner take on, a triage order moves the prioritized candidates to plan, lowers the room, empties the candidate list and writes the taken list (valid)', async () => {
    const issues = [
      sampleIssue({ number: 2, labels: ['priority:P1'] }),
      sampleIssue({ number: 3, labels: ['priority:P2'] }),
    ];
    const kit = boardKit([boardIssue(2, ['priority:P1']), boardIssue(3, ['priority:P2'])]);
    const w = world({
      intake: kitPorts(kit),
      issues,
      config: { ...CONFIG, intake: { runnerTakes: true, skipIdlePass: false } },
    });
    const done = await value(
      writeJobOrder(w.ports, { ...INPUT, job: 'triage', logIssue: SAMPLE_SWEEP_LOG }),
    );
    const parsed = parseJson(w.files.runFiles()[`${RUN_DIR}/inputs/intake.json`] ?? '');
    expect(parsed.kind === 'ok' ? parsed.value : undefined).toMatchObject({
      version: 2,
      room: 3,
      pickableInPlan: 2,
      candidates: [],
      taken: [{ number: 2 }, { number: 3 }],
      deferred: [],
      skipped: [],
    });
    expect(w.tracker.labelsOf(2)).toContain('stage:plan');
    expect(w.tracker.labelsOf(3)).toContain('stage:plan');
    expect(done.takenCount).toBe(2);
    expect(done.idle).toBe(false);
  });

  it('[JOR-47] with the take off or no intake config, no label is written, the lists are empty and the candidates stay as they were (invalid)', async () => {
    const issues = [sampleIssue({ number: 2, labels: ['priority:P1'] })];
    for (const config of [
      CONFIG,
      { ...CONFIG, intake: { runnerTakes: false, skipIdlePass: true } },
    ]) {
      const kit = boardKit([boardIssue(2, ['priority:P1'])]);
      const w = world({ intake: kitPorts(kit), issues, config });
      const done = await value(
        writeJobOrder(w.ports, { ...INPUT, job: 'triage', logIssue: SAMPLE_SWEEP_LOG }),
      );
      const parsed = parseJson(w.files.runFiles()[`${RUN_DIR}/inputs/intake.json`] ?? '');
      expect(parsed.kind === 'ok' ? parsed.value : undefined).toMatchObject({
        room: 5,
        candidates: [{ number: 2 }],
        taken: [],
        deferred: [],
      });
      expect(w.tracker.calls.filter((call) => call.method === 'addLabel')).toHaveLength(0);
      expect(done.idle).toBe(false);
    }
  });

  it('[JOR-48] the pass is idle when the take is on, the skip is on and nothing is deferred or unprioritized, and not idle with one deferred issue, with a missing input or for a sweep (valid, invalid, exceptional)', async () => {
    const config = { ...CONFIG, intake: { runnerTakes: true, skipIdlePass: true } };
    const triage = { ...INPUT, job: 'triage' as const, logIssue: SAMPLE_SWEEP_LOG };
    const idle = world({
      intake: kitPorts(boardKit([boardIssue(2, ['priority:P1'])])),
      issues: [sampleIssue({ number: 2, labels: ['priority:P1'] })],
      config,
    });
    expect((await value(writeJobOrder(idle.ports, triage))).idle).toBe(true);
    const busy = world({
      intake: kitPorts(boardKit([boardIssue(2, [])])),
      issues: [sampleIssue({ number: 2, labels: [] })],
      config,
    });
    expect((await value(writeJobOrder(busy.ports, triage))).idle).toBe(false);
    const missing = world({ config });
    expect((await value(writeJobOrder(missing.ports, triage))).idle).toBe(false);
    const sweep = world({ intake: kitPorts(boardKit()), config });
    expect(
      (await value(writeJobOrder(sweep.ports, { ...INPUT, logIssue: SAMPLE_SWEEP_LOG }))).idle,
    ).toBe(false);
    const named = jobOrderText(triage, [], 'file');
    expect(named).toContain('the lists taken (already in plan: do not touch them), deferred');
  });

  it('[JOR-02] jobLine for each job holds the phrase, the request and the proof (valid)', () => {
    const phrases = [
      'run a sweep',
      'watch the team',
      'polish the process',
      'heal the process',
      'triage the backlog',
    ];
    for (const [at, plugin] of SAMPLE_JOBS.entries()) {
      const job = plugin.name;
      const phrase = plugin.model?.phrase ?? '';
      const line = jobLine({ ...INPUT, job, phrase, orderFile: `${RUN_DIR}/job-order.md` });
      if ('unsafe' in line) return panic(new Error('the line is unsafe'));
      expect(line.line).toContain(`You are ${job} octo/mbp/mbp-sweep`);
      expect(line.line).toContain(phrases[at] ?? 'missing');
      expect(line.line).toContain(`, ${phrase}: read the file`);
      expect(line.line.endsWith(TEST_REQUEST)).toBe(true);
      expect(line.proof).toBe(`Job order ${RUN}`);
    }
    return undefined;
  });

  it('[JOR-03] team-state.json holds the state, 50 events, both reports and the log lines of 24 hours (valid)', async () => {
    const events = Array.from({ length: 60 }, (_x, at) =>
      JSON.stringify({ event: `e${String(at)}` }),
    ).join('\n');
    const w = world({
      events,
      comments: [
        comment(1, 3_600_000, 'CONTRIBUTE START octo/mbp'),
        comment(2, 1_800_000, 'CONTRIBUTE END octo/mbp reason=drain'),
        comment(3, 600_000, lease(1)),
      ],
    });
    const written = await value(writeJobOrder(w.ports, { ...INPUT, logIssue: SAMPLE_SWEEP_LOG }));
    const team = teamOf(w);
    expect(written.orderFile).toBe(`${RUN_DIR}/job-order.md`);
    expect(written.resultFile).toBe(`${RUN_DIR}/result.json`);
    expect(w.files.runFiles()[written.orderFile]).toContain('# Job order');
    expect(team.state.slots).toHaveLength(1);
    expect(team.events).toHaveLength(EVENTS_TAIL);
    expect(team.reports.workers).toStrictEqual({
      kind: 'read',
      text: '{"workers":1}',
      json: { workers: 1 },
    });
    expect(team.reports.otel).toMatchObject({ kind: 'read' });
    expect(team.sweepLog.lines).toHaveLength(3);
    expect(team.sweepLog.leases).toHaveLength(1);
  });

  it('[JOR-04] parseJobResult reads a completed result with a note and a failed one with none (valid)', () => {
    const done = parseJobResult(result(), RUN);
    expect(done.kind).toBe('ok');
    const failed = parseJobResult(result({ outcome: 'failed', note: 'none' }), RUN);
    expect(failed.kind === 'ok' ? failed.value.outcome : 'bad').toBe('failed');
  });

  it('[JOR-05] a job pane keeps gh and git push and a worker pane does not (valid)', () => {
    const harness = fakeHarness('claude');
    const job = jobSessionEnv({
      nxCache: '/work/effect/.nx/cache',
      slot: 'mbp-sweep',
      job: 'sweep',
      model: 'm',
      harness,
    });
    expect(Object.keys(job)).toStrictEqual([
      'NX_CACHE_DIRECTORY',
      'NX_DAEMON',
      'NX_NO_CLOUD',
      'AGENT_DIRECTOR_SLOT',
      'AGENT_DIRECTOR_JOB',
    ]);
    for (const name of ['GH_CONFIG_DIR', 'GH_TOKEN', 'GITHUB_TOKEN', 'GH_PROMPT_DISABLED']) {
      expect(name in job).toBe(false);
    }
    expect(Object.keys(job).some((name) => name.startsWith('GIT_CONFIG'))).toBe(false);
    const unset = jobUnset(fakeHarnesses({}));
    expect(unset).toContain('ANTHROPIC_API_KEY');
    expect(unset).not.toContain('GH_TOKEN');
    expect(unset).not.toContain('GITHUB_TOKEN');
    expect([...unset]).toStrictEqual([...unset].toSorted());
    expect(new Set(unset).size).toBe(unset.length);
    const worker = sessionEnv({ home: HOME, nxCache: '/n', slot: 's', model: 'm', harness });
    expect('GH_CONFIG_DIR' in worker).toBe(true);
    expect(worker['GIT_CONFIG_KEY_0']).toBe('remote.origin.pushurl');
  });

  it('[JOR-06] parseJobResult refuses another run id, a bad outcome, a missing summary, a long summary and an extra key (invalid)', () => {
    const fieldOf = (text: string): string => {
      const parsed = parseJobResult(text, RUN);
      return parsed.kind === 'failure' ? parsed.error.message : 'accepted';
    };
    expect(fieldOf(result({ runId: 'other' }))).toContain('runId');
    expect(fieldOf(result({ outcome: 'paused' }))).toContain('outcome');
    expect(fieldOf(result({ summary: undefined }))).toContain('summary');
    expect(fieldOf(result({ summary: 'x'.repeat(501) }))).toContain('summary');
    expect(fieldOf(result({ extra: 1 }))).toContain('extra');
    expect(fieldOf(result({ note: 'see the tracker' }))).toContain('note');
    expect(fieldOf('not json')).toContain('result');
  });

  it('[JOR-07] eventsTail skips a broken line and keeps the 50 newest (invalid)', () => {
    const lines = Array.from({ length: 70 }, (_x, at) => JSON.stringify({ at })).join('\n');
    const tail = eventsTail(`${lines}\n{broken\n`, 50);
    expect(tail).toHaveLength(50);
    expect(tail.at(-1)).toStrictEqual({ at: 69 });
    expect(eventsTail('{broken', 50)).toStrictEqual([]);
  });

  it('[JOR-08] an old lease line and a comment that is no start, end or lease line are left out (invalid)', () => {
    const lines = logLines(
      [
        comment(1, 25 * 3_600_000, lease(1)),
        comment(2, 1000, 'a person writes here'),
        comment(3, 1000, 'CONTRIBUTE START octo/mbp'),
      ],
      SAMPLE_TIME,
    );
    expect(lines.map((line) => line.line)).toStrictEqual(['CONTRIBUTE START octo/mbp']);
  });

  it('[JOR-09] a line with a quote in a path gives unsafe and no line (invalid)', () => {
    const line = jobLine({
      ...INPUT,
      phrase: 'run a sweep',
      orderFile: `${RUN_DIR}/it's/job-order.md`,
    });
    expect('unsafe' in line).toBe(true);
  });

  it('[JOR-10] worker-report exits 1 and otel-report times out: both are not ok and the order is written (exceptional)', async () => {
    const w = world({
      rules: [
        { match: ['node', 'worker.ts'], output: { code: 1, stderr: 'boom\nmore' } },
        { match: ['node', 'otel.ts'], error: 'timeout' },
      ],
    });
    await value(writeJobOrder(w.ports, { ...INPUT, logIssue: SAMPLE_SWEEP_LOG }));
    const team = teamOf(w);
    expect(team.reports.workers).toStrictEqual({ kind: 'unread', error: 'exit 1: boom' });
    expect(team.reports.otel).toStrictEqual({ kind: 'unread', error: 'timeout' });
    expect(w.files.runFiles()[`${RUN_DIR}/job-order.md`]).toContain('# Job order');
  });

  it('[JOR-11] otel-report prints no JSON: json is null and the text is kept (exceptional)', async () => {
    const w = world({ rules: [{ match: ['node', 'otel.ts'], output: { stdout: 'plain text' } }] });
    const out = await value(runReport(w.ports.exec, ['node', 'otel.ts'], '/work/effect'));
    expect(out).toStrictEqual({ kind: 'read', text: 'plain text', json: null });
    const none = await value(runReport(w.ports.exec, [], '/work/effect'));
    expect(none).toStrictEqual({ kind: 'unread', error: 'no command' });
  });

  it('[JOR-12] no events.jsonl: events is empty (exceptional)', async () => {
    const w = world();
    await value(writeJobOrder(w.ports, { ...INPUT, logIssue: SAMPLE_SWEEP_LOG }));
    expect(teamOf(w).events).toStrictEqual([]);
  });

  it('[JOR-13] the sweep log read fails: lines and leases are empty and team-state-partial is logged (exceptional)', async () => {
    const w = world({ comments: [comment(1, 1000, 'CONTRIBUTE START x')] });
    w.tracker.failNext('comments', 'outage');
    await value(writeJobOrder(w.ports, { ...INPUT, logIssue: SAMPLE_SWEEP_LOG }));
    const team = teamOf(w);
    expect(team.sweepLog.lines).toStrictEqual([]);
    expect(team.sweepLog.leases).toStrictEqual([]);
    expect(w.log.events.map((event) => event.event)).toContain('team-state-partial');
  });

  it('[JOR-14] the run folder write fails: StateError (exceptional)', async () => {
    const w = world();
    const broken: JobOrderPorts = {
      ...w.ports,
      files: {
        ...w.files,
        runs: {
          ...w.files.runs,
          write: () => async () =>
            Promise.resolve(
              err(new StateError({ message: 'disk full', file: 'x', problems: ['full'] })),
            ),
        },
      },
    };
    const done = await writeJobOrder(broken, { ...INPUT, logIssue: SAMPLE_SWEEP_LOG })({});
    expect(done.kind).toBe('failure');
  });

  it('[JOR-49] eventsTail gives the same 50 newest values as a full parse, with broken, blank and CRLF lines between them (valid, invalid, exceptional)', () => {
    const rowOf = (at: number): string => {
      if (at % 7 === 0) return '{broken';
      return at % 11 === 0 ? '  ' : JSON.stringify({ at });
    };
    const rows = Array.from({ length: 400 }, (_x, at) => rowOf(at));
    const all = rows.flatMap((row, at) => (row.startsWith('{"at"') ? [{ at }] : []));
    const text = `${rows.join('\r\n')}\n\n`;
    expect(eventsTail(text, 50)).toStrictEqual(all.slice(-50));
    expect(eventsTail(text, 5000)).toStrictEqual(all);
  });

  it('[JOR-50] eventsTail of no text, a count of 0, a negative count or only blank lines gives nothing, and a text with no newline gives its one line (exceptional)', () => {
    expect(eventsTail(undefined, 50)).toStrictEqual([]);
    expect(eventsTail('{"at":1}\n{"at":2}\n', 0)).toStrictEqual([]);
    expect(eventsTail('{"at":1}\n', -3)).toStrictEqual([]);
    expect(eventsTail('\n\n \n', 50)).toStrictEqual([]);
    expect(eventsTail('{"at":1}', 50)).toStrictEqual([{ at: 1 }]);
    expect(eventsTail('{"at":1}\n{"at":2}', 1)).toStrictEqual([{ at: 2 }]);
  });
});
