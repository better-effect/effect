import { describe, expect, it } from '@rstest/core';
import { BOARD_CONFIG } from '../src/config.ts';
import { findingsOf, ruleTodo } from '../src/index.ts';
import type {
  Finding,
  FindingRule,
  JobRow,
  PullRow,
  RunRow,
  RunTrace,
  RunnerCard,
  SlotRow,
} from '../src/index.ts';
import type { FindingInput } from '../src/model/findings.ts';

const NOW = Date.parse('2026-12-22T08:00:00Z');
const SECOND_MS = 1000;
const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const GITHUB = 'https://github.com/better-effect/effect';
const SWEEP_URL = `${GITHUB}/issues/3050`;
const MARKER = `${GITHUB}/issues/662#issuecomment-1`;
const WORKER = 'valorkin/mac/hd-worker-1';
const { limits } = BOARD_CONFIG;
const HEAD: FindingInput['head'] = {
  runnersLive: 0,
  slotsWork: 0,
  slotsIdle: 0,
  slotsExpired: 0,
  openPulls: 0,
  questionsWaiting: 0,
  skipped: 0,
  firstSkippedURL: undefined,
};
const ALL_RULES: readonly FindingRule[] = [
  'D-01',
  'D-02',
  'D-03',
  'D-04',
  'D-05',
  'D-06',
  'D-07',
  'D-08',
  'D-09',
  'D-10',
  'D-11',
  'D-12',
  'D-13',
  'D-14',
  'D-15',
  'D-16',
  'D-17',
];

function iso(ago: number): string {
  return new Date(NOW - ago).toISOString();
}

function input(fields: Partial<FindingInput> = {}): FindingInput {
  return { head: HEAD, runners: [], jobs: [], pulls: [], runs: [], now: NOW, ...fields };
}

function slot(fields: Partial<SlotRow> = {}): SlotRow {
  return {
    slot: 'hd-worker-1',
    agentID: WORKER,
    harness: 'codex',
    model: 'gpt-6-luna',
    status: 'EXPIRED',
    issue: 662,
    stage: 'red',
    step: 'in-red',
    leaseUntil: iso(8 * MINUTE_MS),
    runStartedAt: NOW - (2 * HOUR_MS + 9 * MINUTE_MS),
    markerURL: MARKER,
    ...fields,
  };
}

function card(fields: Partial<RunnerCard> = {}, rows: readonly SlotRow[] = []): RunnerCard {
  return { login: 'valorkin', machine: 'mac', status: 'RUNS', rows, ...fields };
}

function pull(fields: Partial<PullRow> = {}): PullRow {
  return {
    number: 3610,
    title: 'chore(sync): the sync pack',
    url: `${GITHUB}/pull/3610`,
    author: 'valorkin',
    draft: false,
    issue: 3024,
    stage: 'green',
    extra: [],
    prLabel: 'ok',
    checks: '12/12 ok',
    verdict: 'none',
    updatedAt: iso(HOUR_MS),
    ...fields,
  };
}

function traceOf(fields: Partial<RunTrace> = {}): RunTrace {
  return {
    at: NOW - 3 * HOUR_MS,
    url: `${GITHUB}/issues/2170#issuecomment-10`,
    outcome: 'failed',
    offPath: 0,
    tokens: 100,
    cost: 1,
    ...fields,
  };
}

function run(fields: Partial<RunRow> = {}, trace: Partial<RunTrace> = {}): RunRow {
  const own = traceOf(trace);
  return {
    key: 'r1',
    login: 'valorkin',
    machine: 'mac',
    worker: WORKER,
    issue: 2170,
    startedAt: NOW - 4 * HOUR_MS,
    endedAt: NOW - 3 * HOUR_MS,
    model: 'gpt-6-luna',
    result: 'failed',
    trace: own,
    traces: [own],
    markers: [],
    ...fields,
  };
}

type Writable<T> = { -readonly [K in keyof T]: T[K] };

function noLease(): SlotRow {
  const row: Writable<SlotRow> = slot();
  delete row.leaseUntil;
  return row;
}

function noStart(fields: Partial<SlotRow> = {}): SlotRow {
  const row: Writable<SlotRow> = slot(fields);
  delete row.runStartedAt;
  return row;
}

function noStep(fields: Partial<SlotRow> = {}): SlotRow {
  const row: Writable<SlotRow> = slot(fields);
  delete row.step;
  return row;
}

function noIssue(fields: Partial<PullRow> = {}): PullRow {
  const row: Writable<PullRow> = pull(fields);
  delete row.issue;
  return row;
}

function noTrace(fields: Partial<RunRow> = {}): RunRow {
  const row: Writable<RunRow> = run(fields);
  delete row.trace;
  return { ...row, traces: [] };
}

function of(rule: FindingRule, state: FindingInput): readonly Finding[] {
  return findingsOf(state).filter((finding) => finding.rule === rule);
}

function waiting(stage: string, ago: number, fields: Partial<PullRow> = {}): FindingInput {
  return input({ pulls: [pull({ number: 1175, stage, updatedAt: iso(ago), ...fields })] });
}

describe('factory board findings: unit tests generated from this BDD description: Given the state of the board (the head, the runner cards, the jobs, the pull rows and the runs) and an input clock, When the findings are computed, Then each rule D-01 to D-17 gives one finding with its level, its sentence, its evidence link, its time and its login for a state that meets the rule, and none for a state at the limit or with a missing field (FND-01 to FND-34); the findings are sorted by level, then rule, then oldest first (FND-35); each rule has a fixed sentence that says what to do (FND-36); a hostile text from GitHub stays raw in the model and does not throw (FND-37); a slot left at the stop gives D-02 and no D-01 (FND-38); D-04, D-14 and D-15 count TRACE markers and not runs (FND-39, FND-41); D-04 belongs to the author of the open PR of its issue (FND-40); D-08 counts the wait from the newer of the PR update and the newest marker on the issue (FND-42); the sentences use the singular for one (FND-43)', () => {
  it('[FND-01] D-01: an EXPIRED slot whose lease ended 8 minutes ago after a run of 2 h 9 min gives one HIGH finding with the slot, the issue, the age, the run time, the marker link and the login (valid)', () => {
    expect(findingsOf(input({ runners: [card({}, [slot()])] }))).toStrictEqual([
      {
        rule: 'D-01',
        level: 'HIGH',
        text: 'valorkin/mac/hd-worker-1 holds #662 with a lease that ended 8 min ago · run 2 h 9 min',
        url: MARKER,
        at: NOW - 8 * MINUTE_MS,
        login: 'valorkin',
      },
    ]);
  });

  it('[FND-02] D-01: a lease that ended exactly 5 minutes ago or 4 minutes ago gives none, 5 minutes and a second gives one, a slot with no lease end gives none and a slot with no run start says run unknown (invalid and exceptional)', () => {
    const lease = (ago: number, fields: Partial<SlotRow> = {}): FindingInput =>
      input({ runners: [card({}, [slot({ leaseUntil: iso(ago), ...fields })])] });
    expect(limits.expiredMs).toBe(5 * MINUTE_MS);
    expect(of('D-01', lease(5 * MINUTE_MS))).toStrictEqual([]);
    expect(of('D-01', lease(4 * MINUTE_MS))).toStrictEqual([]);
    expect(of('D-01', lease(5 * MINUTE_MS + SECOND_MS)).map((item) => item.text)).toStrictEqual([
      'valorkin/mac/hd-worker-1 holds #662 with a lease that ended 5 min ago · run 2 h 9 min',
    ]);
    const bare = input({ runners: [card({}, [noLease()])] });
    expect(of('D-01', bare)).toStrictEqual([]);
    const unstarted = noStart();
    const unknown = of('D-01', input({ runners: [card({}, [unstarted])] }));
    expect(unknown.map((item) => item.text)).toStrictEqual([
      'valorkin/mac/hd-worker-1 holds #662 with a lease that ended 8 min ago · run unknown',
    ]);
    expect(of('D-01', input({ runners: [card({}, [slot({ status: 'WORKS' })])] }))).toStrictEqual(
      [],
    );
  });

  it('[FND-03] D-02: an EXPIRED slot with the note claim left at stop on a card that stopped at 06:22 gives one HIGH finding with the stop time (valid)', () => {
    const left = slot({
      issue: 384,
      note: 'claim left at stop',
      leaseUntil: new Date(NOW + 10 * MINUTE_MS).toISOString(),
    });
    const stop = { reason: 'cap', at: '2026-12-22T06:22:00Z', runs: 3, outcomes: 'none' };
    const found = of('D-02', input({ runners: [card({ status: 'STOPPED', stop }, [left])] }));
    expect(found).toStrictEqual([
      {
        rule: 'D-02',
        level: 'HIGH',
        text: 'valorkin/mac/hd-worker-1 holds #384 and its runner stopped at 06:22',
        url: MARKER,
        at: Date.parse('2026-12-22T06:22:00Z'),
        login: 'valorkin',
      },
    ]);
  });

  it('[FND-04] D-02: an EXPIRED slot with no note and a STOPPED slot give no finding (invalid)', () => {
    const stop = { reason: 'cap', at: '2026-12-22T06:22:00Z', runs: 3, outcomes: 'none' };
    const plain = card({ status: 'STOPPED', stop }, [slot({ issue: 384 })]);
    expect(of('D-02', input({ runners: [plain] }))).toStrictEqual([]);
    const stopped = card({ status: 'STOPPED', stop }, [slot({ status: 'STOPPED' })]);
    expect(of('D-02', input({ runners: [stopped] }))).toStrictEqual([]);
  });

  it('[FND-05] D-03: a runner with the status NO STOP LINE gives one HIGH finding with its last sign and the link of the sweep log (valid)', () => {
    const lost = card({ status: 'NO STOP LINE', lastSign: '2026-12-22T06:10:00Z' });
    expect(of('D-03', input({ runners: [lost] }))).toStrictEqual([
      {
        rule: 'D-03',
        level: 'HIGH',
        text: 'valorkin/mac gave no sign since 06:10 and has no stop line',
        url: SWEEP_URL,
        at: Date.parse('2026-12-22T06:10:00Z'),
        login: 'valorkin',
      },
    ]);
  });

  it('[FND-06] D-03: a runner that runs, a runner that stopped and a runner with no start line give no finding (invalid)', () => {
    const cards = [
      card({ status: 'RUNS' }),
      card({ status: 'STOPPED' }),
      card({ status: 'NO START LINE', machine: undefined }),
    ];
    expect(of('D-03', input({ runners: cards }))).toStrictEqual([]);
  });

  it('[FND-07] D-04: two failed TRACE markers on one issue in 24 hours give one HIGH finding that says failed 2 times, with the time of the older, the link and the login of the newer (valid)', () => {
    const older = run(
      { key: 'r1', login: 'alice' },
      { at: NOW - 3 * HOUR_MS, url: `${GITHUB}/issues/2170#issuecomment-10` },
    );
    const newer = run(
      { key: 'r2' },
      { at: NOW - HOUR_MS, url: `${GITHUB}/issues/2170#issuecomment-11` },
    );
    expect(of('D-04', input({ runs: [older, newer] }))).toStrictEqual([
      {
        rule: 'D-04',
        level: 'HIGH',
        text: '#2170 failed 2 times in 24 hours',
        url: `${GITHUB}/issues/2170#issuecomment-11`,
        at: NOW - 3 * HOUR_MS,
        login: 'valorkin',
      },
    ]);
  });

  it('[FND-08] D-04: one failed run, two failed runs with one older than 24 hours, two failed runs on two issues and a run with no trace give none (invalid and exceptional)', () => {
    expect(limits.failures).toBe(2);
    expect(of('D-04', input({ runs: [run()] }))).toStrictEqual([]);
    const stale = run({ key: 'r2' }, { at: NOW - 24 * HOUR_MS - SECOND_MS });
    expect(of('D-04', input({ runs: [run(), stale] }))).toStrictEqual([]);
    const other = run({ key: 'r3', issue: 2171 });
    expect(of('D-04', input({ runs: [run(), other] }))).toStrictEqual([]);
    const bare = noTrace({ key: 'r4' });
    expect(of('D-04', input({ runs: [run(), bare] }))).toStrictEqual([]);
  });

  it('[FND-09] D-05: a slot that works for 2 h 1 min gives one MEDIUM finding with the step (valid)', () => {
    const works = slot({
      status: 'WORKS',
      issue: 384,
      runStartedAt: NOW - (2 * HOUR_MS + MINUTE_MS),
      leaseUntil: new Date(NOW + 10 * MINUTE_MS).toISOString(),
    });
    expect(of('D-05', input({ runners: [card({}, [works])] }))).toStrictEqual([
      {
        rule: 'D-05',
        level: 'MEDIUM',
        text: 'valorkin/mac/hd-worker-1 works on #384 for 2 h 1 min · step in-red',
        url: MARKER,
        at: NOW - (2 * HOUR_MS + MINUTE_MS),
        login: 'valorkin',
      },
    ]);
  });

  it('[FND-10] D-05: a run of exactly 2 hours gives none, a WORKS slot with no run start gives none and a slot with no step says step - (invalid and exceptional)', () => {
    const works = (row: SlotRow): FindingInput => input({ runners: [card({}, [row])] });
    const running = { status: 'WORKS', runStartedAt: NOW - 3 * HOUR_MS } as const;
    expect(limits.longRunMs).toBe(2 * HOUR_MS);
    expect(of('D-05', works(slot({ ...running, runStartedAt: NOW - 2 * HOUR_MS })))).toStrictEqual(
      [],
    );
    expect(of('D-05', works(noStart(running)))).toStrictEqual([]);
    const bare = of('D-05', works(noStep(running)));
    expect(bare.map((item) => item.text)).toStrictEqual([
      'valorkin/mac/hd-worker-1 works on #662 for 3 h · step -',
    ]);
  });

  it('[FND-11] D-06: a job questions with no holder and one slot that works give one MEDIUM finding with no login (valid)', () => {
    const jobs: readonly JobRow[] = [{ job: 'questions' }, { job: 'sweep' }];
    const head = { ...HEAD, slotsWork: 1 };
    expect(of('D-06', input({ jobs, head }))).toStrictEqual([
      {
        rule: 'D-06',
        level: 'MEDIUM',
        text: 'nobody holds the job questions and 1 slot works',
        url: SWEEP_URL,
        at: NOW,
      },
    ]);
  });

  it('[FND-12] D-06: no slot that works, a report job with a holder give none, and a board with no questions row and one slot that works gives one (invalid and exceptional)', () => {
    const idle: readonly JobRow[] = [{ job: 'questions' }];
    expect(of('D-06', input({ jobs: idle }))).toStrictEqual([]);
    const held: readonly JobRow[] = [{ job: 'questions', holder: 'valorkin/mac/hd-questions' }];
    expect(of('D-06', input({ jobs: held, head: { ...HEAD, slotsWork: 2 } }))).toStrictEqual([]);
    expect(of('D-06', input({ jobs: [], head: { ...HEAD, slotsWork: 1 } }))).toHaveLength(1);
  });

  it('[FND-13] D-07: an APPROVED PR with 2 failed checks gives one MEDIUM finding with the link and the author of the PR (valid)', () => {
    const state = input({ pulls: [pull({ verdict: 'APPROVED round 1', failedChecks: 2 })] });
    expect(of('D-07', state)).toStrictEqual([
      {
        rule: 'D-07',
        level: 'MEDIUM',
        text: '#3610 is approved and 2 checks failed',
        url: `${GITHUB}/pull/3610`,
        at: NOW - HOUR_MS,
        login: 'valorkin',
      },
    ]);
  });

  it('[FND-14] D-07: an APPROVED PR with no failed check and a PR with another verdict and one failed check give none (invalid)', () => {
    expect(of('D-07', input({ pulls: [pull({ verdict: 'APPROVED round 1' })] }))).toStrictEqual([]);
    const changes = pull({ verdict: 'CHANGES round 1', failedChecks: 1 });
    expect(of('D-07', input({ pulls: [changes] }))).toStrictEqual([]);
  });

  it('[FND-15] D-08: a PR in code-review with no holder and an update 9 hours ago gives one MEDIUM finding, and the stages merge, red-review and plan-review give one each (valid)', () => {
    expect(of('D-08', waiting('code-review', 9 * HOUR_MS))).toStrictEqual([
      {
        rule: 'D-08',
        level: 'MEDIUM',
        text: '#1175 waits in code-review for 9 h and nobody holds it',
        url: `${GITHUB}/pull/3610`,
        at: NOW - 9 * HOUR_MS,
        login: 'valorkin',
      },
    ]);
    for (const stage of ['merge', 'red-review', 'plan-review']) {
      expect(of('D-08', waiting(stage, 9 * HOUR_MS))).toHaveLength(1);
    }
  });

  it('[FND-16] D-08: a PR that waits exactly 8 hours, a PR with a holder and a PR in the stage green give none (invalid)', () => {
    expect(limits.waitMs).toBe(8 * HOUR_MS);
    expect(of('D-08', waiting('code-review', 8 * HOUR_MS))).toStrictEqual([]);
    expect(of('D-08', waiting('code-review', 9 * HOUR_MS, { heldBy: WORKER }))).toStrictEqual([]);
    expect(of('D-08', waiting('green', 9 * HOUR_MS))).toStrictEqual([]);
    expect(of('D-08', waiting('no stage', 9 * HOUR_MS))).toStrictEqual([]);
  });

  it('[FND-17] D-09: a PR whose issue has the label wait:owner gives one MEDIUM finding with the issue (valid)', () => {
    const state = input({ pulls: [pull({ extra: ['wait:owner'] })] });
    expect(of('D-09', state).map((item) => [item.level, item.text, item.login])).toStrictEqual([
      ['MEDIUM', '#3610 waits for the owner (#3024)', 'valorkin'],
    ]);
  });

  it('[FND-18] D-09: a PR whose issue has only the label blocked gives no D-09 (invalid)', () => {
    expect(of('D-09', input({ pulls: [pull({ extra: ['blocked'] })] }))).toStrictEqual([]);
    expect(of('D-09', input({ pulls: [pull()] }))).toStrictEqual([]);
  });

  it('[FND-19] D-10: a PR with no issue gives one MEDIUM finding (valid)', () => {
    const bare = noIssue({ stage: 'no stage' });
    expect(
      of('D-10', input({ pulls: [bare] })).map((item) => [item.level, item.text]),
    ).toStrictEqual([['MEDIUM', '#3610 closes no issue']]);
  });

  it('[FND-20] D-10: a PR with an issue gives none (invalid)', () => {
    expect(of('D-10', input({ pulls: [pull()] }))).toStrictEqual([]);
  });

  it('[FND-21] D-11: a PR whose issue has no stage gives one LOW finding (valid)', () => {
    const state = input({ pulls: [pull({ stage: 'no stage' })] });
    expect(of('D-11', state).map((item) => [item.level, item.text, item.login])).toStrictEqual([
      ['LOW', '#3024 of #3610 has no stage', 'valorkin'],
    ]);
  });

  it('[FND-22] D-11: a PR with no issue and a PR whose issue has the stage green give none (invalid)', () => {
    const bare = noIssue({ stage: 'no stage' });
    expect(of('D-11', input({ pulls: [bare] }))).toStrictEqual([]);
    expect(of('D-11', input({ pulls: [pull()] }))).toStrictEqual([]);
  });

  it('[FND-23] D-12: a PR with the label red whose issue has green gives one LOW finding (valid)', () => {
    const state = input({ pulls: [pull({ prLabel: 'differs', prStage: 'red' })] });
    expect(of('D-12', state).map((item) => [item.level, item.text])).toStrictEqual([
      ['LOW', '#3610 has the label red and its issue has green'],
    ]);
  });

  it('[FND-24] D-12: a PR with no label, a PR that differs from an issue with no stage and a PR that differs with no PR stage give none (invalid and exceptional)', () => {
    expect(of('D-12', input({ pulls: [pull({ prLabel: 'missing' })] }))).toStrictEqual([]);
    const noStage = pull({ prLabel: 'differs', prStage: 'red', stage: 'no stage' });
    expect(of('D-12', input({ pulls: [noStage] }))).toStrictEqual([]);
    expect(of('D-12', input({ pulls: [pull({ prLabel: 'differs' })] }))).toStrictEqual([]);
    expect(of('D-12', input({ pulls: [pull({ prLabel: 'ok', prStage: 'green' })] }))).toStrictEqual(
      [],
    );
  });

  it('[FND-25] D-13: a PR whose issue has the label blocked gives one LOW finding (valid)', () => {
    const state = input({ pulls: [pull({ extra: ['blocked'] })] });
    expect(of('D-13', state).map((item) => [item.level, item.text])).toStrictEqual([
      ['LOW', '#3610 is blocked (#3024)'],
    ]);
  });

  it('[FND-26] D-13: a PR with no extra label and a PR with only wait:owner give none (invalid)', () => {
    expect(of('D-13', input({ pulls: [pull()] }))).toStrictEqual([]);
    expect(of('D-13', input({ pulls: [pull({ extra: ['wait:owner'] })] }))).toStrictEqual([]);
  });

  it('[FND-27] D-14: a TRACE with off-path 3 gives one LOW finding with the worker, the issue, the link and the login (valid)', () => {
    const state = input({ runs: [run({ issue: 384, result: 'handed-off' }, { offPath: 3 })] });
    expect(of('D-14', state)).toStrictEqual([
      {
        rule: 'D-14',
        level: 'LOW',
        text: 'the run of valorkin/mac/hd-worker-1 on #384 left the path 3 times',
        url: `${GITHUB}/issues/2170#issuecomment-10`,
        at: NOW - 3 * HOUR_MS,
        login: 'valorkin',
      },
    ]);
  });

  it('[FND-28] D-14: off-path 2 and off-path 3 on a TRACE older than 24 hours give none (invalid and exceptional)', () => {
    expect(limits.offPath).toBe(3);
    expect(of('D-14', input({ runs: [run({}, { offPath: 2 })] }))).toStrictEqual([]);
    const stale = run({}, { offPath: 3, at: NOW - 24 * HOUR_MS - SECOND_MS });
    expect(of('D-14', input({ runs: [stale] }))).toStrictEqual([]);
    expect(of('D-14', input({ runs: [noTrace()] }))).toStrictEqual([]);
  });

  it('[FND-29] D-15: a runner with traces that have unknown tokens, tokens above 0 with cost 0, and normal values gives one LOW finding that counts 2 of 3, and a second runner gives a second finding (valid)', () => {
    const unknown = run(
      { key: 'a' },
      { tokens: 'unknown', cost: 'unknown', at: NOW - 5 * HOUR_MS },
    );
    const free = run({ key: 'b' }, { tokens: 100, cost: 0, at: NOW - 4 * HOUR_MS });
    const normal = run({ key: 'c' }, { tokens: 100, cost: 2, at: NOW - 3 * HOUR_MS });
    const other = run({ key: 'd', login: 'alice', machine: 'linux' }, { cost: 'unknown' });
    const found = of('D-15', input({ runs: [normal, free, unknown, other] }));
    expect(found.map((item) => [item.level, item.text, item.login])).toStrictEqual([
      ['LOW', '2 of 3 traces of valorkin/mac have no tokens or no price', 'valorkin'],
      ['LOW', '1 of 1 traces of alice/linux have no tokens or no price', 'alice'],
    ]);
    expect(found.at(0)?.at).toBe(NOW - 5 * HOUR_MS);
  });

  it('[FND-30] D-15: traces that are all known with a cost above 0, tokens 0 with cost 0, and a cost that is unknown alone behave at the limit (invalid and exceptional)', () => {
    const known = run({ key: 'a' }, { tokens: 100, cost: 1 });
    expect(of('D-15', input({ runs: [known] }))).toStrictEqual([]);
    const zero = run({ key: 'b' }, { tokens: 0, cost: 0 });
    expect(of('D-15', input({ runs: [known, zero] }))).toStrictEqual([]);
    const price = run({ key: 'c' }, { tokens: 5, cost: 'unknown' });
    expect(of('D-15', input({ runs: [price] }))).toHaveLength(1);
    const stale = run({ key: 'd' }, { tokens: 'unknown', at: NOW - 24 * HOUR_MS - SECOND_MS });
    expect(of('D-15', input({ runs: [stale] }))).toStrictEqual([]);
  });

  it('[FND-31] D-16: a card with the status NO START LINE and 4 slots gives one LOW finding with the author and the link of the first slot (valid)', () => {
    const rows = Array.from({ length: 4 }, (_, index) =>
      slot({
        slot: `vl-luna-${String(index)}`,
        status: 'IDLE',
        markerURL: `${GITHUB}/issues/${String(index)}#issuecomment-9`,
      }),
    );
    const old = card(
      { login: 'viktoriialurie', machine: undefined, status: 'NO START LINE' },
      rows,
    );
    expect(of('D-16', input({ runners: [old] }))).toStrictEqual([
      {
        rule: 'D-16',
        level: 'LOW',
        text: 'viktoriialurie runs 4 slots with the old worker id',
        url: `${GITHUB}/issues/0#issuecomment-9`,
        at: NOW,
        login: 'viktoriialurie',
      },
    ]);
  });

  it('[FND-32] D-16: a card with a start line gives none (invalid)', () => {
    expect(of('D-16', input({ runners: [card({}, [slot()])] }))).toStrictEqual([]);
  });

  it('[FND-33] D-17: 3 comments that are not read give one LOW finding with the link of the first and no login (valid)', () => {
    const head = { ...HEAD, skipped: 3, firstSkippedURL: `${GITHUB}/issues/384#issuecomment-7` };
    expect(of('D-17', input({ head }))).toStrictEqual([
      {
        rule: 'D-17',
        level: 'LOW',
        text: '3 comments are not read',
        url: `${GITHUB}/issues/384#issuecomment-7`,
        at: NOW,
      },
    ]);
  });

  it('[FND-34] D-17: none skipped gives none, and one skipped with no link uses the link of the sweep log and the singular (invalid and exceptional)', () => {
    expect(of('D-17', input())).toStrictEqual([]);
    const one = of('D-17', input({ head: { ...HEAD, skipped: 1 } }));
    expect(one.map((item) => [item.text, item.url])).toStrictEqual([
      ['1 comment is not read', SWEEP_URL],
    ]);
  });

  it('[FND-35] the findings are sorted by level, then by rule, then oldest first (valid)', () => {
    const lost = card({ status: 'NO STOP LINE', lastSign: iso(HOUR_MS) });
    const old = card({ login: 'zed', machine: undefined, status: 'NO START LINE' }, [slot()]);
    const state = input({
      runners: [old, lost, card({}, [slot()])],
      pulls: [
        pull({ number: 1, stage: 'merge', updatedAt: iso(10 * HOUR_MS) }),
        pull({ number: 2, stage: 'merge', updatedAt: iso(12 * HOUR_MS) }),
        pull({ number: 3, stage: 'no stage' }),
      ],
      head: { ...HEAD, skipped: 2 },
    });
    expect(findingsOf(state).map((item) => item.rule)).toStrictEqual([
      'D-01',
      'D-01',
      'D-03',
      'D-08',
      'D-08',
      'D-11',
      'D-16',
      'D-17',
    ]);
    const waits = findingsOf(state).filter((item) => item.rule === 'D-08');
    expect(waits.map((item) => item.text)).toStrictEqual([
      '#2 waits in merge for 12 h and nobody holds it',
      '#1 waits in merge for 10 h and nobody holds it',
    ]);
    expect(findingsOf(input())).toStrictEqual([]);
  });

  it('[FND-36] each of the 17 rules has one fixed sentence that says what to do, and D-01 has the sentence of the issue (valid)', () => {
    const todo: Readonly<Record<FindingRule, string>> = {
      'D-01': 'Look at the machine of the runner. The next worker takes the item over.',
      'D-02': 'Start the runner again, or release the claim by hand.',
      'D-03': 'Look at the machine of the runner. Stop it with a stop line, or start it again.',
      'D-04': 'Read the TRACE markers of the issue and fix the cause before the next run.',
      'D-05': 'Read the newest markers of the run. Stop the run when it makes no progress.',
      'D-06': 'Start a runner with the job questions: it writes the morning report.',
      'D-07': 'Fix the failed checks. The verdict stands for the reviewed head only.',
      'D-08': 'Start a runner for this stage, or take the item by hand.',
      'D-09': 'Answer the question of the issue.',
      'D-10': 'Add a Closes line with the issue to the body of the PR.',
      'D-11': 'Add the stage label to the issue.',
      'D-12': 'Set the stage label of the PR to the stage of its issue.',
      'D-13': 'Remove the cause of the block, then remove the label blocked.',
      'D-14': 'Read the TRACE of the run and fix the step that left the path.',
      'D-15': 'Update the runner so that its TRACE reports the tokens and the price.',
      'D-16': 'Update the runner and start it with a start line.',
      'D-17': 'Open the first comment that is not read and fix its marker.',
    };
    for (const rule of ALL_RULES) {
      expect(ruleTodo(rule)).toBe(todo[rule]);
    }
  });

  it('[FND-37] a hostile stage label and a hostile worker stay raw in the text of the model and do not throw (exceptional)', () => {
    const poison = '<img src=x onerror=alert(1)>';
    const hostile = slot({ agentID: poison });
    const state = input({
      runners: [card({}, [hostile])],
      pulls: [pull({ prLabel: 'differs', prStage: poison })],
    });
    const texts = findingsOf(state).map((item) => item.text);
    expect(texts.some((text) => text.includes(poison))).toBe(true);
    expect(texts).toHaveLength(2);
  });
  it('[FND-38] D-02 alone: a slot that was left at the stop with a lease that ended 8 minutes ago gives the finding D-02 and no D-01, and an EXPIRED slot with no note still gives D-01 (valid)', () => {
    const left = slot({ issue: 384, note: 'claim left at stop' });
    const stop = { reason: 'cap', at: '2026-12-22T06:22:00Z', runs: 3, outcomes: 'none' };
    const stopped = card({ status: 'STOPPED', stop }, [left]);
    expect(findingsOf(input({ runners: [stopped] })).map((item) => item.rule)).toStrictEqual([
      'D-02',
    ]);
    const plain = card({ status: 'RUNS' }, [slot()]);
    expect(findingsOf(input({ runners: [plain] })).map((item) => item.rule)).toStrictEqual([
      'D-01',
    ]);
  });

  it('[FND-39] D-04 counts TRACE markers: two failed TRACE markers of one run on one issue give one finding that says failed 2 times, and a failed and a handed-off TRACE of one run give none (valid and invalid)', () => {
    const first = traceOf({ at: NOW - 3 * HOUR_MS });
    const second = traceOf({ at: NOW - HOUR_MS, url: `${GITHUB}/issues/2170#issuecomment-11` });
    const twice = run({ traces: [first, second], trace: second });
    expect(
      of('D-04', input({ runs: [twice] })).map((item) => [item.text, item.url, item.at]),
    ).toStrictEqual([['#2170 failed 2 times in 24 hours', second.url, NOW - 3 * HOUR_MS]]);
    const mixed = run({ traces: [first, traceOf({ outcome: 'handed-off' })] });
    expect(of('D-04', input({ runs: [mixed] }))).toStrictEqual([]);
  });

  it('[FND-40] D-04 belongs to the author of the open PR of the issue when one exists, else to the login of the newest failing worker (valid)', () => {
    const older = run({ key: 'r1', login: 'alice' }, { at: NOW - 3 * HOUR_MS });
    const newer = run({ key: 'r2', login: 'bob' }, { at: NOW - HOUR_MS });
    const bare = of('D-04', input({ runs: [older, newer] }));
    expect(bare.map((item) => item.login)).toStrictEqual(['bob']);
    const pulls = [pull({ issue: 9, author: 'zed' }), pull({ issue: 2170, author: 'carol' })];
    const owned = of('D-04', input({ runs: [older, newer], pulls }));
    expect(owned.map((item) => item.login)).toStrictEqual(['carol']);
  });

  it('[FND-41] D-15 and D-14 count TRACE markers: a run with two TRACE markers, one with no price, gives 1 of 2 traces, and two TRACE markers with off-path 3 give two D-14 findings (valid)', () => {
    const priced = traceOf({ tokens: 10, cost: 1, at: NOW - 2 * HOUR_MS });
    const free = traceOf({ tokens: 10, cost: 0, at: NOW - HOUR_MS, offPath: 3 });
    const both = run({ traces: [priced, free], trace: free });
    expect(of('D-15', input({ runs: [both] })).map((item) => item.text)).toStrictEqual([
      '1 of 2 traces of valorkin/mac have no tokens or no price',
    ]);
    const off = run({ traces: [{ ...priced, offPath: 3 }, free], trace: free });
    expect(of('D-14', input({ runs: [off] }))).toHaveLength(2);
  });

  it('[FND-42] D-08 counts the wait from the newer of the PR update and the newest marker on its issue: a marker 1 hour ago gives none, a marker 9 hours ago gives one that waits 9 h, and a marker older than the update changes nothing (valid, invalid and exceptional)', () => {
    const recent = waiting('code-review', 10 * HOUR_MS, { markerAt: iso(HOUR_MS) });
    expect(of('D-08', recent)).toStrictEqual([]);
    const old = of('D-08', waiting('code-review', 10 * HOUR_MS, { markerAt: iso(9 * HOUR_MS) }));
    expect(old.map((item) => [item.text, item.at])).toStrictEqual([
      ['#1175 waits in code-review for 9 h and nobody holds it', NOW - 9 * HOUR_MS],
    ]);
    const stale = of('D-08', waiting('code-review', 9 * HOUR_MS, { markerAt: iso(20 * HOUR_MS) }));
    expect(stale.map((item) => item.at)).toStrictEqual([NOW - 9 * HOUR_MS]);
    const edge = waiting('code-review', 10 * HOUR_MS, { markerAt: iso(8 * HOUR_MS) });
    expect(of('D-08', edge)).toStrictEqual([]);
    const junk = waiting('code-review', 9 * HOUR_MS, { markerAt: 'not a time' });
    expect(of('D-08', junk)).toHaveLength(1);
  });

  it('[FND-43] the sentences use the singular for one: 1 check failed, runs 1 slot with the old worker id, and 1 slot works (valid)', () => {
    const one = pull({ verdict: 'APPROVED round 1', failedChecks: 1 });
    expect(of('D-07', input({ pulls: [one] })).map((item) => item.text)).toStrictEqual([
      '#3610 is approved and 1 check failed',
    ]);
    const old = card({ login: 'zed', machine: undefined, status: 'NO START LINE' }, [slot()]);
    expect(of('D-16', input({ runners: [old] })).map((item) => item.text)).toStrictEqual([
      'zed runs 1 slot with the old worker id',
    ]);
    const jobs: readonly JobRow[] = [{ job: 'questions' }];
    expect(
      of('D-06', input({ jobs, head: { ...HEAD, slotsWork: 2 } })).map((item) => item.text),
    ).toStrictEqual(['nobody holds the job questions and 2 slots work']);
  });
});
