import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { OTEL_ENTRIES as ENTRIES } from '../../../ze-factory/apps/registry/src/index.ts';
import { op, run as runOp } from '@better-effect/kernel';
import type { SessionTelemetry } from '../../../ze-factory/adapters/telemetry/src/index.ts';
import { PickError } from '../../../ze-factory/support/pick/src/index.ts';
import type { GhFailure } from '../../../ze-factory/support/pick/src/index.ts';
import {
  claims,
  pullsByIssue,
} from '../../../ze-factory/apps/worker-report/src/airlocks/tracker.ts';
import type { GhRead } from '../../../ze-factory/apps/worker-report/src/airlocks/tracker.ts';
import {
  readTracker,
  workerReport,
} from '../../../ze-factory/apps/worker-report/src/worker-report.ts';
import { messageOf, valueOf } from '@better-effect/tools-test-support/api-map-results';
import {
  claimOf,
  detailOfRow,
  diagnose,
  directoryIn,
  EXIT_FAILURE,
  EXIT_USAGE,
  faultText,
  isAlive,
  leftoverWorktrees,
  newestClaimOf,
  issueOfWorktree,
  nameOfWorktree,
  parseOptions,
  parseProcessList,
  parseWorktreeList,
  run,
  runVerdicts,
  selfText,
  slotRunsOf,
  slotRunsOfRows,
  tableOfRows,
  textOfRows,
  USAGE,
  DEFAULT_DIAGNOSIS_LIMITS,
} from '../../../ze-factory/apps/worker-report/src/index.ts';
import type {
  Claim,
  Environment,
  Facts,
  Worktree,
} from '../../../ze-factory/apps/worker-report/src/index.ts';

const NOW = Date.parse('2026-12-14T10:00:00Z');
const MINUTE = 60_000;
const HOME = '/Users/owner';
const SESSION_FOLDER = `${HOME}/.t3/worktrees/effect/t3-1`;
const ITEM_WORKTREE = `${HOME}/work/effect/.worktrees/green-3165`;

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
      modelCalls: 1,
      toolCalls: 1,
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
    path: ITEM_WORKTREE,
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

function facts(more: Partial<Facts> = {}): Facts {
  return {
    now: NOW,
    entries: ENTRIES,
    sessions: [session()],
    directories: new Map([['session-1', SESSION_FOLDER]]),
    processes: [{ pid: 1, harness: 'claude', directory: SESSION_FOLDER }],
    worktrees: [worktree()],
    claims: [claim()],
    pulls: new Map([[3165, 3213]]),
    remoteBranches: new Set(['issue-3165', 'issue-700']),
    runs: [],
    runsSource: 'file',
    ...more,
  };
}

function kinds(given: Facts): readonly string[] {
  return diagnose(given).flatMap((row) => row.verdicts.map((verdict) => verdict.kind));
}

const REPOSITORY = 'org/repo';
const REFS_PATH = `repos/${REPOSITORY}/git/matching-refs/heads/claim`;
const PULLS_PATH = `repos/${REPOSITORY}/pulls?state=open&per_page=100`;
const commentsPath = (issue: number): string =>
  `repos/${REPOSITORY}/issues/${String(issue)}/comments?per_page=100`;
const LEASE = 'lease-until=2026-12-14T10:10:00Z';

function claimBody(stage: string, worker: string): string {
  return JSON.stringify(`CLAIM stage=${stage} worker=${worker} model=m ${LEASE}`);
}

function unreadable(): ReturnType<GhRead> {
  return op<{ errors: GhFailure }>('read')(async (ctx) =>
    Promise.resolve(ctx.fail(new PickError({ message: 'gh failed' }))),
  );
}

function answering(answers: Readonly<Record<string, string | undefined>>): {
  readonly read: GhRead;
  readonly paths: string[];
} {
  const paths: string[] = [];
  const read: GhRead = (args) => {
    const requested = args[2] ?? '';
    paths.push(requested);
    const answer = answers[requested];
    return answer === undefined ? unreadable() : op('read')(async () => Promise.resolve(answer));
  };
  return { read, paths };
}

const TRACKER_ANSWERS: Readonly<Record<string, string>> = {
  [REFS_PATH]: 'refs/heads/claim/green-12\nrefs/heads/claim/red-7\nrefs/heads/other/branch',
  [commentsPath(12)]: claimBody('green', 'worker-13'),
  [commentsPath(7)]: claimBody('red', 'worker-5'),
  [PULLS_PATH]: '30 issue-12\n31 feature-x\n32 issue-7',
};

describe('worker-report', () => {
  const folders: string[] = [];

  afterEach(() => {
    for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
  });

  it('[WR-01] joins a session to its worker, issue, branch, PR and worktree through the claim', () => {
    const [row] = diagnose(facts());
    expect(row).toMatchObject({
      worker: 'worker-13',
      issue: 3165,
      branch: 'issue-3165',
      pullRequest: 3213,
      worktree: ITEM_WORKTREE,
      verdicts: [{ kind: 'ok' }],
      next: '',
    });
  });

  it('[WR-02] a live worker with changed files and local commits is OK', () => {
    const given = facts({ worktrees: [worktree({ changed: ['a.ts'], unpushed: 2 })] });
    expect(kinds(given)).toEqual(['ok']);
  });

  it('[WR-03] a session with no process, in the middle of a tool call, died; its worktree faults are named', () => {
    const given = facts({
      sessions: [
        session({ state: { kind: 'tool', name: 'Bash', since: NOW - 5 * MINUTE, detail: '' } }),
      ],
      processes: [],
      worktrees: [worktree({ changed: ['a.ts', 'b.ts'], unpushed: 1 })],
    });
    const [row] = diagnose(given);
    expect(row?.verdicts).toEqual([
      { kind: 'died' },
      { kind: 'unpushed', commits: 1 },
      { kind: 'uncommitted', files: 2 },
    ]);
    expect(row?.next).toBe('restart the slot; the next run takes the claim over');
  });

  it('[WR-04] an idle session with no process and a live lease died; with a past lease it is OK', () => {
    expect(kinds(facts({ processes: [] }))).toEqual(['died']);
    expect(kinds(facts({ processes: [], claims: [claim({ leaseUntil: NOW - MINUTE })] }))).toEqual([
      'ok',
    ]);
  });

  it('[WR-05] a hung session keeps its telemetry verdict and gets the worktree faults', () => {
    const given = facts({
      sessions: [session({ verdict: { kind: 'hung-tool', tool: 'Bash', age: 25 * MINUTE } })],
      worktrees: [worktree({ unpushed: 3 })],
    });
    expect(kinds(given)).toEqual(['hung-tool', 'unpushed']);
  });

  it('[WR-06] a session that is silent past the limit gets the worktree faults', () => {
    const given = facts({
      sessions: [session({ lastEventAt: NOW - 20 * MINUTE })],
      worktrees: [worktree({ changed: ['a.ts'] })],
    });
    expect(kinds(given)).toEqual(['uncommitted']);
  });

  it('[WR-07] a broken worktree is named also for a live worker', () => {
    const given = facts({ worktrees: [worktree({ broken: 'a lock file is left' })] });
    expect(diagnose(given)[0]?.verdicts).toEqual([
      { kind: 'git-broken', reason: 'a lock file is left' },
    ]);
  });

  it('[WR-08] a claim with a past lease of a slot of this machine, with no session on its issue, gets a row', () => {
    const local = { slot: 'worker-13', runs: [] };
    const past = claim({ leaseUntil: NOW - MINUTE });
    const rows = diagnose(
      facts({
        sessions: [],
        worktrees: [worktree({ unpushed: 1 })],
        claims: [past, claim({ issue: 2281, worker: 'vl-luna-6', leaseUntil: NOW - MINUTE })],
        runs: [local],
      }),
    );
    expect(
      rows.map((row) => [row.worker, row.issue, row.verdicts.map((verdict) => verdict.kind)]),
    ).toEqual([['worker-13', 3165, ['claim-without-worker', 'unpushed']]]);
    expect(diagnose(facts({ sessions: [], claims: [past], runs: undefined }))).toEqual([]);
    expect(diagnose(facts({ sessions: [], runs: [local] }))).toEqual([]);
  });

  it('[WR-17] a session takes the claim of its worker with the newest lease; an older claim with a past lease gets its own row', () => {
    const older = claim({ issue: 1851, stage: 'merge', leaseUntil: NOW - 200 * MINUTE });
    const rows = diagnose(
      facts({ claims: [older, claim()], runs: [{ slot: 'worker-13', runs: [] }] }),
    );
    expect(
      rows.map((row) => [row.issue, row.session === undefined, row.verdicts[0]?.kind]),
    ).toEqual([
      [3165, false, 'ok'],
      [1851, true, 'claim-without-worker'],
    ]);
    expect(newestClaimOf('worker-13', [older, claim()])?.issue).toBe(3165);
    expect(newestClaimOf(undefined, [claim()])).toBeUndefined();
  });

  it('[WR-16] a changed worktree with no claim gets a row when its branch or PR is open; else it is a leftover', () => {
    const open = worktree({
      path: `${HOME}/work/effect/.worktrees/red-700`,
      branch: 'issue-700',
      changed: ['x.ts'],
    });
    const closed = worktree({
      path: `${HOME}/work/effect/.worktrees/green-12`,
      branch: 'issue-12',
      unpushed: 54,
    });
    const given = facts({ sessions: [], claims: [], worktrees: [open, closed] });
    expect(
      diagnose(given).map((row) => [row.issue, row.verdicts.map((verdict) => verdict.kind)]),
    ).toEqual([[700, ['uncommitted']]]);
    const options = parseOptions([]);
    expect(options === undefined ? '' : textOfRows(diagnose(given), given, options)).toContain(
      '1 changed worktrees of work with no open branch or PR are not listed',
    );
    expect(leftoverWorktrees(given).map((leftover) => leftover.path)).toEqual([closed.path]);
    expect(
      leftoverWorktrees(facts({ ...given, remoteBranches: undefined, pulls: new Map() })),
    ).toHaveLength(2);
  });

  it('[WR-09] only the newest session of a slot gets a row; a session with no slot gets one when it is not OK', () => {
    const rows = diagnose(
      facts({
        sessions: [
          session(),
          session({ key: { harness: 'claude', sessionID: 'older' } }),
          session({ key: { harness: 'claude', sessionID: 'probe' }, slot: undefined }),
          session({
            key: { harness: 'claude', sessionID: 'lost' },
            slot: undefined,
            verdict: { kind: 'hung-model', age: 11 * MINUTE },
          }),
        ],
      }),
    );
    expect(rows.map((row) => row.session?.key.sessionID)).toEqual(['session-1', 'lost']);
  });

  it('[WR-10] names a run queued behind a failed run, and a run that failed at its start', () => {
    const queued = {
      slot: 'worker-13',
      runs: [
        { status: 'queued', requestedAt: NOW, completedAt: 0 },
        { status: 'failed', requestedAt: NOW - 9 * MINUTE, completedAt: NOW - 8 * MINUTE },
      ],
    };
    expect(runVerdicts(queued, DEFAULT_DIAGNOSIS_LIMITS)).toEqual([
      { kind: 'queued-behind-failed-run' },
    ]);
    const failed = {
      slot: 'sweep',
      runs: [{ status: 'failed', requestedAt: NOW - MINUTE, completedAt: NOW - MINUTE + 5000 }],
    };
    expect(runVerdicts(failed, DEFAULT_DIAGNOSIS_LIMITS)).toEqual([{ kind: 'failed-at-start' }]);
    expect(
      runVerdicts(
        { slot: 'sweep', runs: [{ status: 'running', requestedAt: NOW, completedAt: 0 }] },
        DEFAULT_DIAGNOSIS_LIMITS,
      ),
    ).toEqual([]);
    expect(kinds(facts({ runs: [queued, failed] }))).toEqual([
      'queued-behind-failed-run',
      'failed-at-start',
    ]);
  });

  it('[WR-11] a session is alive when a process of its harness runs in its folder; Codex shares one process', () => {
    const own = [{ pid: 1, harness: 'claude', directory: SESSION_FOLDER }];
    expect(isAlive(ENTRIES, session(), SESSION_FOLDER, own)).toBe(true);
    expect(isAlive(ENTRIES, session(), '/elsewhere', own)).toBe(false);
    expect(isAlive(ENTRIES, session(), undefined, own)).toBeUndefined();
    expect(isAlive(ENTRIES, session(), SESSION_FOLDER, undefined)).toBeUndefined();
    const codex = session({ key: { harness: 'codex', sessionID: 'c1' } });
    expect(isAlive(ENTRIES, codex, undefined, [{ pid: 2, harness: 'codex', directory: '/' }])).toBe(
      true,
    );
    expect(isAlive(ENTRIES, codex, undefined, own)).toBe(false);
  });

  it('[WR-12] reads the stage and the issue from a worktree name, and the issue from its branch', () => {
    expect(nameOfWorktree('/x/.worktrees/red-review-685')).toEqual({
      stage: 'red-review',
      issue: 685,
    });
    expect(nameOfWorktree('/x/.worktrees/green-3165-2')).toEqual({ stage: 'green', issue: 3165 });
    expect(nameOfWorktree('/x/.worktrees/plan-685-scratch')).toBeUndefined();
    expect(nameOfWorktree('/x/t3-6c74081c-5115d780f6b490fc')).toBeUndefined();
    expect(issueOfWorktree(worktree({ path: '/x/odd', branch: 'issue-12' }))).toBe(12);
    expect(issueOfWorktree(worktree({ path: '/x/odd', branch: undefined }))).toBeUndefined();
  });

  it('[WR-13] parses the worktree list, the process list, a claim marker, a session folder and a run list', () => {
    const listed = parseWorktreeList(
      'worktree /a\nHEAD 1\nbranch refs/heads/issue-1\n\nworktree /b\nHEAD 2\ndetached\n\nworktree /c\nHEAD 3\ndetached\nprunable gone\n',
    );
    expect(listed).toEqual([
      { path: '/a', branch: 'issue-1' },
      { path: '/b', branch: undefined },
    ]);
    expect(
      parseProcessList(
        '  10 /Users/x/.local/bin/claude --model=m\n  11 /bin/sh -c x\n  12 codex app-server\n',
        ENTRIES,
      ),
    ).toEqual([
      { pid: 10, harness: 'claude' },
      { pid: 12, harness: 'codex' },
    ]);
    const marker =
      'CLAIM stage=green worker=worker-13 model=m lease-until=2026-12-14T10:10:00Z step=x head=none';
    expect(
      claimOf(3165, 'green', [
        'CLAIM stage=plan worker=w1 model=m lease-until=2026-12-14T09:00:00Z',
        marker,
      ]),
    ).toEqual(claim());
    expect(claimOf(3165, 'red', [marker])).toBeUndefined();
    expect(directoryIn('{"sessionId":"s","cwd":"/Users/x/work","gitBranch":"HEAD"}')).toBe(
      '/Users/x/work',
    );
    expect(directoryIn('{}')).toBeUndefined();
    expect(
      slotRunsOfRows([
        { prompt: 'Run a sweep.', status: 'queued', requested_at: '2026-12-14T10:00:00Z' },
        { prompt: 'Run a sweep.', status: 'failed', requested_at: NOW, completed_at: NOW },
        { prompt: 'no brief', status: 'failed' },
      ]),
    ).toEqual([
      {
        slot: 'sweep',
        runs: [
          { status: 'queued', requestedAt: NOW, completedAt: 0 },
          { status: 'failed', requestedAt: NOW, completedAt: NOW },
        ],
      },
    ]);
    expect(
      slotRunsOf([
        {
          slot: 'sweep',
          runs: [{ status: 'failed', requested_at: '2026-12-14T10:00:00Z', completedAt: NOW }],
        },
        'x',
      ]),
    ).toEqual([
      { slot: 'sweep', runs: [{ status: 'failed', requestedAt: NOW, completedAt: NOW }] },
    ]);
  });

  it('[WR-14] prints the table of the faults, the detail of one row, the JSON, and the self check', () => {
    const given = facts({
      sessions: [session({ verdict: { kind: 'hung-tool', tool: 'Bash', age: 25 * MINUTE } })],
      worktrees: [worktree({ changed: ['a.ts'], unpushed: 2 })],
    });
    const rows = diagnose(given);
    const options = parseOptions([]);
    expect(options).toBeDefined();
    if (options === undefined) return;
    const table = textOfRows(rows, given, options);
    expect(table).toContain(
      'worker-13  #3165  #3213  claude session-  1m    idle 1m  HUNG-TOOL Bash 25m, UNPUSHED 2 commits, UNCOMMITTED 1 files',
    );
    expect(table).toContain('1 rows with a fault, 1 rows in all (--all)');
    expect(table).toContain(
      'sources: telemetry ok, processes ok, worktrees ok, claims ok, runs file',
    );
    expect(tableOfRows(diagnose(facts()), NOW).split('\n')).toHaveLength(2);
    expect(textOfRows(diagnose(facts()), facts(), options).split('\n')[1]).toContain(
      '0 rows with a fault',
    );
    const [first] = rows;
    expect(first).toBeDefined();
    if (first === undefined) return;
    const detail = detailOfRow(first, given.worktrees?.[0], NOW);
    expect(detail).toContain(`worktree: ${ITEM_WORKTREE}`);
    expect(detail).toContain('    a.ts');
    expect(detail).toContain('next: restart the slot');
    const json: unknown = JSON.parse(textOfRows(rows, given, { ...options, json: true }));
    expect(json).toMatchObject({ rows: [{ worker: 'worker-13', issue: 3165 }] });
    expect(textOfRows(rows, given, { ...options, issue: 1 })).toBe('');
    expect(faultText({ kind: 'died' })).toBe('DIED');
    expect(selfText(worktree())).toBe(`worker-report: clean (${ITEM_WORKTREE})`);
    expect(
      selfText(worktree({ changed: ['a.ts'], unpushed: 1, broken: 'a merge is in progress' })),
    ).toContain('commits not pushed: 1');
  });

  it('[WR-15] parses the options and refuses a bad flag', async () => {
    expect(parseOptions(['--self'])).toMatchObject({ self: true, tracker: true });
    expect(
      parseOptions(['--window', '30', '--issue', '12', '--no-tracker', '--runs', 'r.json']),
    ).toMatchObject({
      window: 30 * MINUTE,
      issue: 12,
      tracker: false,
      runs: 'r.json',
    });
    expect(parseOptions(['--window', '0'])).toBeUndefined();
    expect(parseOptions(['--issue', 'x'])).toBeUndefined();
    expect(
      valueOf(
        await runOp(
          run(['--nope'], {
            env: { AGENT_DIRECTOR_HOME: '/nonexistent/agent-director' },
            cwd: '/',
            now: NOW,
          }),
        ),
      ).code,
    ).toBe(EXIT_USAGE);
  });

  it('[WR-18] reads the claims of a repository through one read, the refs first and then the comments of each claim ref in order', async () => {
    const both = answering(TRACKER_ANSWERS);
    const found = valueOf(await runOp(claims(REPOSITORY, both.read)));
    expect(found).toStrictEqual([
      claim({ issue: 12, stage: 'green', worker: 'worker-13' }),
      claim({ issue: 7, stage: 'red', worker: 'worker-5' }),
    ]);
    expect(both.paths).toStrictEqual([REFS_PATH, commentsPath(12), commentsPath(7)]);

    const skipped = answering({ ...TRACKER_ANSWERS, [commentsPath(7)]: undefined });
    expect(valueOf(await runOp(claims(REPOSITORY, skipped.read)))).toStrictEqual([
      claim({ issue: 12, stage: 'green', worker: 'worker-13' }),
    ]);

    const noRefs = answering({ ...TRACKER_ANSWERS, [REFS_PATH]: undefined });
    expect(messageOf(await runOp(claims(REPOSITORY, noRefs.read)))).toBe(
      'the claim refs cannot be read',
    );
    expect(noRefs.paths).toStrictEqual([REFS_PATH]);
  });

  it('[WR-19] maps the issue of each branch named issue-<n> to its open pull, skips any other branch, and gives an empty map when the read fails', async () => {
    const listed = answering(TRACKER_ANSWERS);
    expect(valueOf(await runOp(pullsByIssue(REPOSITORY, listed.read)))).toStrictEqual(
      new Map([
        [12, 30],
        [7, 32],
      ]),
    );
    expect(listed.paths).toStrictEqual([PULLS_PATH]);
    const failed = answering({ ...TRACKER_ANSWERS, [PULLS_PATH]: undefined });
    expect(valueOf(await runOp(pullsByIssue(REPOSITORY, failed.read)))).toStrictEqual(new Map());
  });

  it('[WR-20] reads nothing from GitHub for --no-tracker, for a usage error and for --self', async () => {
    let calls = 0;
    const counting: GhRead = () => {
      calls += 1;
      return unreadable();
    };
    const options = parseOptions(['--no-tracker', '--repo', REPOSITORY]);
    expect(options).toBeDefined();
    if (options === undefined) return;
    expect(valueOf(await runOp(readTracker(options, counting)))).toStrictEqual({
      claims: undefined,
      pulls: new Map(),
    });
    const environment: Environment = {
      env: { AGENT_DIRECTOR_HOME: '/nonexistent/agent-director' },
      cwd: '/',
      now: NOW,
      read: counting,
    };
    expect(valueOf(await runOp(workerReport(['--nope'], environment)))).toStrictEqual({
      code: EXIT_USAGE,
      text: USAGE,
    });
    const folder = mkdtempSync(path.join(tmpdir(), 'worker-report-'));
    folders.push(folder);
    expect(
      valueOf(await runOp(workerReport(['--self'], { ...environment, cwd: folder }))),
    ).toStrictEqual({ code: EXIT_FAILURE, text: 'worker-report: not in a git worktree' });
    expect(calls).toBe(0);
  });

  it('[WR-21] reads the refs, then the comments, then the pulls, and still gives the pulls when the refs cannot be read', async () => {
    const options = parseOptions(['--repo', REPOSITORY]);
    expect(options).toBeDefined();
    if (options === undefined) return;
    const both = answering(TRACKER_ANSWERS);
    expect(valueOf(await runOp(readTracker(options, both.read)))).toStrictEqual({
      claims: [
        claim({ issue: 12, stage: 'green', worker: 'worker-13' }),
        claim({ issue: 7, stage: 'red', worker: 'worker-5' }),
      ],
      pulls: new Map([
        [12, 30],
        [7, 32],
      ]),
    });
    expect(both.paths).toStrictEqual([REFS_PATH, commentsPath(12), commentsPath(7), PULLS_PATH]);

    const noRefs = answering({ ...TRACKER_ANSWERS, [REFS_PATH]: undefined });
    expect(valueOf(await runOp(readTracker(options, noRefs.read)))).toStrictEqual({
      claims: undefined,
      pulls: new Map([
        [12, 30],
        [7, 32],
      ]),
    });
    expect(noRefs.paths).toStrictEqual([REFS_PATH, PULLS_PATH]);
  });
});
