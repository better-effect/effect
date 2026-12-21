import { panic } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { OTEL_ENTRIES as ENTRIES } from '../../../ze-factory/apps/registry/src/index.ts';
import type {
  SessionTelemetry,
  SlowTool,
} from '../../../ze-factory/adapters/telemetry/src/index.ts';
import {
  aliveByLink,
  aliveOf,
  DEFAULT_DIAGNOSIS_LIMITS,
  detailOfRow,
  diagnose,
  faultText,
  isEndedEarly,
  linksOf,
  linksQuery,
  loopOf,
  noData,
  queueWait,
  runFactsOf,
  runText,
  slotByThread,
  slotRunsOfRows,
  slotVerdicts,
  wrongPlace,
} from '../../../ze-factory/apps/worker-report/src/index.ts';
import type {
  Claim,
  Facts,
  SessionLink,
  SlotRun,
  SlotRuns,
  Worktree,
} from '../../../ze-factory/apps/worker-report/src/index.ts';

const NOW = Date.parse('2026-12-14T10:00:00Z');
const MINUTE = 60_000;
const CLONE = '/Users/owner/work/effect';
const THREAD = 'thread-13';
const LIMITS = DEFAULT_DIAGNOSIS_LIMITS;

function session(more: Partial<SessionTelemetry> = {}): SessionTelemetry {
  return {
    key: { harness: 'claude', sessionID: 'session-1' },
    slot: 'worker-13',
    brief: 'you are worker worker-13',
    model: 'm',
    firstEventAt: NOW - 30 * MINUTE,
    lastEventAt: NOW - MINUTE,
    state: { kind: 'idle', since: NOW - MINUTE },
    verdict: { kind: 'ok' },
    counts: {
      modelCalls: 5,
      toolCalls: 20,
      apiErrors: 0,
      tokensIn: 1,
      tokensCached: 0,
      tokensOut: 1,
      cost: 0,
      unpriced: [],
    },
    slow: { model: 0, tools: 0, firstToken: 0, slowestTools: [] },
    reads: [],
    ...more,
  };
}

function worktree(more: Partial<Worktree> = {}): Worktree {
  return {
    path: `${CLONE}/.worktrees/green-3165`,
    branch: 'issue-3165',
    changed: [],
    unpushed: 0,
    broken: undefined,
    ...more,
  };
}

function claim(more: Partial<Claim> = {}): Claim {
  return {
    issue: 3165,
    stage: 'green',
    worker: 'worker-13',
    leaseUntil: NOW + 10 * MINUTE,
    ...more,
  };
}

function slotRun(more: Partial<SlotRun> = {}): SlotRun {
  return {
    status: 'completed',
    requestedAt: NOW - 40 * MINUTE,
    startedAt: NOW - 40 * MINUTE + 2000,
    completedAt: NOW - 5 * MINUTE,
    runID: 'run-3',
    ...more,
  };
}

function slotRuns(more: Partial<SlotRuns> = {}): SlotRuns {
  return { slot: 'worker-13', threadID: THREAD, runs: [slotRun()], ...more };
}

function facts(more: Partial<Facts> = {}): Facts {
  return {
    now: NOW,
    entries: ENTRIES,
    sessions: [session()],
    directories: new Map(),
    processes: [],
    worktrees: [],
    claims: [],
    pulls: new Map(),
    remoteBranches: new Set(),
    runs: [slotRuns()],
    runsSource: 'file',
    ...more,
  };
}

function kinds(given: Facts): readonly string[] {
  return diagnose(given).flatMap((row) => row.verdicts.map((verdict) => verdict.kind));
}

function link(more: Partial<SessionLink> = {}): SessionLink {
  return { session: 'c1', threadID: THREAD, live: false, lastStatus: 'completed', ...more };
}

const codex = session({ key: { harness: 'codex', sessionID: 'c1' }, slot: undefined });

function loopOfFive(call: SlowTool): ReturnType<typeof loopOf> {
  const slow = session().slow;
  return loopOf(
    session({ slow: { ...slow, slowestTools: [call, call, call, call, call] } }),
    LIMITS,
  );
}

const WAITS_ON_PURPOSE: readonly (readonly [string, SlowTool])[] = [
  ['a wait tool', { name: 'wait', duration: 60_000, detail: '{"seconds":60}' }],
  ['a wait command', { name: 'Bash', duration: 60_000, detail: '{"command":"wait 4242"}' }],
  [
    'a sleep command under the key bash_command',
    { name: 'exec', duration: 300_000, detail: '{"bash_command":"sleep 300"}' },
  ],
];

const LOOKS_LIKE_A_WAIT: readonly (readonly [string, SlowTool])[] = [
  ['a tool named foo_sleep', { name: 'foo_sleep', duration: 9000, detail: '{"seconds":3}' }],
  ['a tool named Sleep', { name: 'Sleep', duration: 9000, detail: '{"seconds":3}' }],
  ['the command SLEEP 3', { name: 'Bash', duration: 9000, detail: '{"command":"SLEEP 3"}' }],
  [
    'a command that names sleep after its first word',
    { name: 'Bash', duration: 9000, detail: '{"command":"echo sleep 3"}' },
  ],
];

describe('worker-report, the T3 data and the remaining verdicts', () => {
  it('[WRT-01] groups the T3 rows by slot, newest run first, with the fields of the thread', () => {
    const row = {
      prompt: 'Then: you are worker worker-13, model m.',
      thread_id: THREAD,
      snoozed_until: null,
      limit_reset_at: '2026-12-14T12:00:00.000Z',
      limit_run_id: 'run-3',
      pending_requests: 1,
    };
    const rows = [
      {
        ...row,
        run_id: 'run-3',
        status: 'queued',
        requested_at: '2026-12-14T09:59:00.000Z',
        completed_at: null,
        started_at: null,
      },
      {
        ...row,
        run_id: 'run-2',
        status: 'failed',
        requested_at: '2026-12-14T09:00:00.000Z',
        completed_at: '2026-12-14T09:00:30.000Z',
        started_at: '2026-12-14T09:00:05.000Z',
      },
      { prompt: 'no brief here', thread_id: 'other', run_id: 'x', status: 'failed' },
      'not a row',
    ];
    expect(slotRunsOfRows(rows)).toEqual([
      {
        slot: 'worker-13',
        threadID: THREAD,
        pendingRequests: 1,
        limitResetAt: NOW + 120 * MINUTE,
        limitRunID: 'run-3',
        runs: [
          { status: 'queued', requestedAt: NOW - MINUTE, completedAt: 0, runID: 'run-3' },
          {
            status: 'failed',
            requestedAt: NOW - 60 * MINUTE,
            completedAt: NOW - 60 * MINUTE + 30_000,
            startedAt: NOW - 60 * MINUTE + 5000,
            runID: 'run-2',
          },
        ],
      },
    ]);
    expect(slotRunsOfRows(undefined)).toEqual([]);
  });

  it('[WRT-02] reads the links of a session to its T3 thread, from rows and from a runs file', () => {
    const rows = [
      { session: 'c1', thread_id: THREAD, live: 1, last_status: 'running' },
      { session: 'c2', threadID: 't2', live: false, lastStatus: 'failed' },
      { session: null, thread_id: 't3', live: 0 },
      'x',
    ];
    expect(linksOf(rows)).toEqual([
      { session: 'c1', threadID: THREAD, live: true, lastStatus: 'running' },
      { session: 'c2', threadID: 't2', live: false, lastStatus: 'failed' },
    ]);
    expect(linksOf(undefined)).toBeUndefined();
    const file = runFactsOf({
      slots: [{ slot: 'sweep', threadID: 't9', pendingRequests: 2, runs: [] }],
      links: rows,
    });
    expect(file.runs).toEqual([{ slot: 'sweep', threadID: 't9', pendingRequests: 2, runs: [] }]);
    expect(file.links).toHaveLength(2);
    expect(runFactsOf([{ slot: 'sweep', runs: [] }])).toEqual({
      runs: [{ slot: 'sweep', runs: [] }],
      links: undefined,
    });
    expect(linksQuery(NOW)).toContain("p.updated_at > '2026-12-12T10:00:00.000Z'");
  });

  it('[WRT-03] a pending request on the thread of a slot gives waiting-for-answer', () => {
    expect(slotVerdicts(slotRuns({ pendingRequests: 1 }), LIMITS, NOW)).toEqual([
      { kind: 'waiting-for-answer' },
    ]);
    expect(slotVerdicts(slotRuns(), LIMITS, NOW)).toEqual([]);
    expect(slotVerdicts(undefined, LIMITS, NOW)).toEqual([]);
    expect(kinds(facts({ runs: [slotRuns({ pendingRequests: 2 })] }))).toEqual([
      'waiting-for-answer',
    ]);
  });

  it('[WRT-04] a snoozed thread, or a limit that holds the newest run, gives usage-limit', () => {
    expect(slotVerdicts(slotRuns({ snoozedUntil: NOW + MINUTE }), LIMITS, NOW)).toEqual([
      { kind: 'usage-limit' },
    ]);
    expect(slotVerdicts(slotRuns({ snoozedUntil: NOW - MINUTE }), LIMITS, NOW)).toEqual([]);
    const limited = slotRuns({ limitResetAt: NOW + MINUTE, limitRunID: 'run-3' });
    expect(slotVerdicts(limited, LIMITS, NOW)).toEqual([{ kind: 'usage-limit' }]);
    expect(slotVerdicts({ ...limited, limitRunID: 'run-1' }, LIMITS, NOW)).toEqual([]);
    expect(slotVerdicts({ ...limited, limitResetAt: NOW - MINUTE }, LIMITS, NOW)).toEqual([]);
  });

  it('[WRT-05] three failed or interrupted runs in a row give restart-loop; two do not', () => {
    const broken = [
      slotRun({ status: 'failed', completedAt: NOW - 10 * MINUTE }),
      slotRun({ status: 'interrupted' }),
      slotRun({ status: 'failed' }),
    ];
    expect(slotVerdicts(slotRuns({ runs: broken }), LIMITS, NOW)).toEqual([
      { kind: 'restart-loop' },
    ]);
    expect(slotVerdicts(slotRuns({ runs: broken.slice(0, 2) }), LIMITS, NOW)).toEqual([]);
    expect(
      slotVerdicts(
        slotRuns({ runs: [broken[0] ?? slotRun(), slotRun(), slotRun({ status: 'failed' })] }),
        LIMITS,
        NOW,
      ),
    ).toEqual([]);
    const row = diagnose(
      facts({ sessions: [], runs: [slotRuns({ slot: 'sweep', runs: broken })] }),
    )[0];
    expect(row?.verdicts).toEqual([{ kind: 'restart-loop' }]);
    expect(row?.next).toBe('do not restart again; name the slot as stuck in the watch note');
  });

  it('[WRT-06] gives the queue wait of a run, and prints it in the detail of a row', () => {
    expect(queueWait(slotRun(), NOW)).toBe(2000);
    expect(
      queueWait(
        slotRun({ status: 'queued', startedAt: undefined, requestedAt: NOW - 3 * MINUTE }),
        NOW,
      ),
    ).toBe(3 * MINUTE);
    expect(queueWait(slotRun({ status: 'failed', startedAt: undefined }), NOW)).toBeUndefined();
    expect(queueWait(undefined, NOW)).toBeUndefined();
    expect(runText(slotRuns(), NOW)).toBe('  run: completed, queue wait 2s');
    expect(runText(slotRuns({ runs: [] }), NOW)).toBeUndefined();
    const [row] = diagnose(facts());
    expect(row).toBeDefined();
    if (row === undefined) return;
    expect(detailOfRow(row, undefined, NOW, slotRuns())).toContain(
      '  run: completed, queue wait 2s',
    );
    expect(detailOfRow(row, undefined, NOW)).not.toContain('  run:');
  });

  it('[WRT-07] a Codex session is alive when its T3 thread has a live run, and dead when its newest run broke', () => {
    expect(aliveByLink(link({ live: true }))).toBe(true);
    expect(aliveByLink(link({ lastStatus: 'failed' }))).toBe(false);
    expect(aliveByLink(link({ lastStatus: 'interrupted' }))).toBe(false);
    expect(aliveByLink(link())).toBeUndefined();
    expect(aliveByLink(undefined)).toBeUndefined();
    const process = [{ pid: 1, harness: 'codex', directory: '/' }];
    expect(aliveOf(codex, facts({ processes: process }))).toBe(true);
    expect(aliveOf(codex, facts({ processes: process, links: [] }))).toBeUndefined();
    expect(
      aliveOf(codex, facts({ processes: process, links: [link({ lastStatus: 'failed' })] })),
    ).toBe(false);
    expect(
      aliveOf(session(), facts({ links: [link({ session: 'session-1', lastStatus: 'failed' })] })),
    ).toBeUndefined();
  });

  it('[WRT-08] a Codex session whose run broke, with a live lease, died', () => {
    const given = facts({
      sessions: [codex],
      links: [link({ lastStatus: 'interrupted' })],
      claims: [claim()],
      runs: [slotRuns({ runs: [slotRun({ status: 'interrupted' })] })],
    });
    const [row] = diagnose(given);
    expect(row?.worker).toBe('worker-13');
    expect(row?.verdicts).toEqual([{ kind: 'died' }]);
    expect(kinds({ ...given, links: [link({ live: true, lastStatus: 'running' })] })).toEqual([
      'ok',
    ]);
  });

  it('[WRT-09] a session with no slot from its brief takes the slot of the scheduled task of its T3 thread', () => {
    expect(slotByThread(link(), [slotRuns()])).toBe('worker-13');
    expect(slotByThread(link({ threadID: 'other' }), [slotRuns()])).toBeUndefined();
    expect(slotByThread(undefined, [slotRuns()])).toBeUndefined();
    const rows = diagnose(facts({ sessions: [codex], links: [link()], claims: [claim()] }));
    expect(rows.map((row) => [row.worker, row.issue])).toEqual([['worker-13', 3165]]);
    expect(diagnose(facts({ sessions: [codex] }))).toEqual([]);
  });

  it('[WRV-01] a short completed run with almost no tool call and no claim ended early', () => {
    const short = slotRuns({
      runs: [
        slotRun({
          requestedAt: NOW - 4 * MINUTE,
          startedAt: NOW - 4 * MINUTE,
          completedAt: NOW - 2 * MINUTE,
        }),
      ],
    });
    const idle = session({
      firstEventAt: NOW - 4 * MINUTE,
      counts: { ...session().counts, toolCalls: 1 },
    });
    expect(isEndedEarly(idle, short, false, LIMITS)).toBe(true);
    expect(isEndedEarly(idle, short, true, LIMITS)).toBe(false);
    expect(isEndedEarly(session({ firstEventAt: NOW - 4 * MINUTE }), short, false, LIMITS)).toBe(
      false,
    );
    expect(isEndedEarly(idle, slotRuns(), false, LIMITS)).toBe(false);
    expect(isEndedEarly(session({ counts: idle.counts }), short, false, LIMITS)).toBe(false);
    expect(
      isEndedEarly(idle, slotRuns({ runs: [slotRun({ status: 'failed' })] }), false, LIMITS),
    ).toBe(false);
    expect(isEndedEarly(idle, undefined, false, LIMITS)).toBe(false);
    const given = facts({ sessions: [idle], runs: [short] });
    expect(kinds(given)).toEqual(['ended-early']);
    expect(diagnose(given)[0]?.next).toBe('start the slot again; its run ended with no work');
  });

  it('[WRV-02] the same slow tool call five times in a session of ten or more calls is a loop', () => {
    const same = { name: 'Bash', duration: 9000, detail: 'pnpm nx test cli' };
    const looping = session({
      slow: { ...session().slow, slowestTools: [same, same, same, same, same] },
    });
    expect(loopOf(looping, LIMITS)).toEqual({ kind: 'looping', tool: 'Bash', repeats: 5 });
    expect(
      loopOf(
        session({ slow: { ...looping.slow, slowestTools: [same, same, same, same] } }),
        LIMITS,
      ),
    ).toBeUndefined();
    expect(
      loopOf(
        session({
          slow: {
            ...looping.slow,
            slowestTools: [same, same, same, same, { ...same, detail: 'other' }],
          },
        }),
        LIMITS,
      ),
    ).toBeUndefined();
    expect(
      loopOf(session({ slow: looping.slow, counts: { ...looping.counts, toolCalls: 9 } }), LIMITS),
    ).toBeUndefined();
    expect(loopOf(session(), LIMITS)).toBeUndefined();
    expect(kinds(facts({ sessions: [looping] }))).toEqual(['looping']);
    expect(faultText({ kind: 'looping', tool: 'Bash', repeats: 5 })).toBe('LOOPING Bash x5');
  });

  it('[WRV-05] five slow calls whose detail was cut, or is empty, are not a loop: the cut text can hide a difference', () => {
    const cut = {
      name: 'Bash',
      duration: 9000,
      detail: 'cd /Users/owner/work/effect/.worktrees/red-2136 && unset FORCE_COLOR &&…',
    };
    const blank = { ...cut, detail: '' };
    const slow = session().slow;
    expect(
      loopOf(session({ slow: { ...slow, slowestTools: [cut, cut, cut, cut, cut] } }), LIMITS),
    ).toBeUndefined();
    expect(
      loopOf(
        session({ slow: { ...slow, slowestTools: [blank, blank, blank, blank, blank] } }),
        LIMITS,
      ),
    ).toBeUndefined();
  });

  it('[WRV-06] five slow calls that wait on purpose are not a loop: a sleep tool, a sleep command, a wait tool', () => {
    const slow = session().slow;
    const five = (call: { name: string; duration: number; detail: string }) =>
      loopOf(session({ slow: { ...slow, slowestTools: [call, call, call, call, call] } }), LIMITS);
    expect(five({ name: 'sleep', duration: 300_000, detail: '{"seconds":300}' })).toBeUndefined();
    expect(
      five({ name: 'Bash', duration: 300_000, detail: '{"command":"sleep 300"}' }),
    ).toBeUndefined();
    expect(
      five({ name: 'exec_command', duration: 300_000, detail: '{"cmd":["sleep","240"]}' }),
    ).toBeUndefined();
    expect(
      five({ name: 't3_thread_wait', duration: 45_000, detail: '{"threadId":"t"}' }),
    ).toBeUndefined();
    expect(
      five({ name: 'Bash', duration: 9000, detail: '{"command":"pnpm nx test cli"}' }),
    ).toEqual({
      kind: 'looping',
      tool: 'Bash',
      repeats: 5,
    });
  });

  it.each(WAITS_ON_PURPOSE)('[WRV-06] five slow calls of %s are not a loop', (_label, call) => {
    expect(loopOfFive(call)).toBeUndefined();
  });

  it.each(LOOKS_LIKE_A_WAIT)(
    '[WRV-06] [regression] five slow calls of %s are a loop: only an exact lower-case wait is skipped',
    (_label, call) => {
      expect(loopOfFive(call)).toEqual({ kind: 'looping', tool: call.name, repeats: 5 });
    },
  );

  it('[WRV-06] [regression] a tool name that cannot be read makes loopOf throw (exceptional)', () => {
    const unreadable: SlowTool = {
      get name(): string {
        return panic(new Error('name cannot be read'));
      },
      duration: 9000,
      detail: '{"command":"sleep 3"}',
    };
    expect(() => loopOfFive(unreadable)).toThrow('name cannot be read');
  });

  it('[WRV-03] tracked changes or local commits in the main clone give wrong-place', () => {
    const clone = worktree({ path: CLONE, branch: undefined });
    expect(wrongPlace(clone)).toBeUndefined();
    expect(wrongPlace(undefined)).toBeUndefined();
    expect(wrongPlace({ ...clone, changed: ['a.ts', 'b.ts'] })).toBe(
      '2 changed files in the main clone',
    );
    expect(wrongPlace({ ...clone, unpushed: 1, changed: ['a.ts'] })).toBe(
      '1 commits in the main clone',
    );
    const rows = diagnose(
      facts({ sessions: [], runs: [], mainClone: { ...clone, changed: ['a.ts'] } }),
    );
    expect(rows.map((row) => [row.worktree, row.verdicts])).toEqual([
      [CLONE, [{ kind: 'wrong-place', reason: '1 changed files in the main clone' }]],
    ]);
    expect(faultText({ kind: 'wrong-place', reason: 'x' })).toBe('WRONG-PLACE x');
    expect(diagnose(facts({ sessions: [], runs: [], mainClone: clone }))).toEqual([]);
  });

  it('[WRV-04] a worktree of a late stage whose branch is on the remote with no open PR gives stalled-pr', () => {
    const given = facts({
      sessions: [],
      runs: [],
      worktrees: [
        worktree(),
        worktree({ path: `${CLONE}/.worktrees/code-review-3165` }),
        worktree({ path: `${CLONE}/.worktrees/plan-12` }),
      ],
      remoteBranches: new Set(['issue-3165', 'issue-12']),
    });
    expect(diagnose(given).map((row) => [row.issue, row.verdicts])).toEqual([
      [3165, [{ kind: 'stalled-pr' }]],
    ]);
    expect(diagnose({ ...given, pulls: new Map([[3165, 3213]]) })).toEqual([]);
    expect(diagnose({ ...given, remoteBranches: new Set() })).toEqual([]);
    expect(diagnose({ ...given, claims: undefined })).toEqual([]);
    expect(diagnose({ ...given, remoteBranches: undefined })).toEqual([]);
  });

  it('[WRT-10] a T3 source that cannot be read names its reason in one line', () => {
    expect(noData('Error: in prepare, no such column: r.requested_at\n  select t.prompt')).toBe(
      'no-data (Error: in prepare, no such column: r.requested_at)',
    );
    expect(noData('')).toBe('no-data');
  });
});
