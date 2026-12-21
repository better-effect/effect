import { OTEL_ENTRIES } from '@better-effect/zf-registry';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pid } from 'node:process';
import { afterEach, describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import type { SessionTelemetry } from '@better-effect/tools-otel-report';
import {
  diagnose,
  noSourceRead,
  directorFactsOf,
  recordedIssues,
  recordedRunOf,
  run as report,
  textOfRows,
  unattendedRuns,
  parseOptions,
} from '../src/index.ts';
import type { DirectorFiles, Facts } from '../src/index.ts';

const NOW = Date.parse('2026-12-18T10:30:00Z');
const MINUTE = 60_000;
const AGENT = 'octo/mbp/mbp-worker-1';
const OTHER = 'octo/mbp/mbp-worker-2';
const RUN_ID = `${AGENT}@20261218T100000Z`;
const WORKTREE = '.worktrees/red-12';
const folders: string[] = [];

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function slotOf(agentID: string, current: unknown, patch: Record<string, unknown> = {}): unknown {
  return {
    agentId: agentID,
    phase: current === null ? 'free' : 'running',
    terminal: { name: 's', address: 't1' },
    session: { state: 'used' },
    run: current,
    ...patch,
  };
}

function recordedRun(patch: Record<string, unknown> = {}): unknown {
  return {
    issue: 12,
    state: 'red',
    pull: 40,
    runId: RUN_ID,
    worktree: { path: WORKTREE, branch: 'issue-12', detached: false },
    ...patch,
  };
}

function stateText(slots: readonly unknown[], version = 2): string {
  return JSON.stringify({ version, slots });
}

const TWO_SLOTS = stateText([slotOf(AGENT, recordedRun()), slotOf(OTHER, null)]);

function files(state: string | undefined, alive = true): DirectorFiles {
  return { state, lockPid: alive ? pid : undefined, lockAlive: alive };
}

function session(slot: string): SessionTelemetry {
  return {
    key: { harness: 'claude', sessionID: 'session-1' },
    slot,
    brief: `you are worker ${slot}`,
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
  };
}

function facts(director: Facts['director'], more: Partial<Facts> = {}): Facts {
  return {
    now: NOW,
    entries: OTEL_ENTRIES,
    sessions: [],
    directories: new Map(),
    processes: [],
    worktrees: undefined,
    claims: undefined,
    pulls: new Map(),
    remoteBranches: undefined,
    runs: undefined,
    runsSource: 'no-data',
    director,
    ...more,
  };
}

function folderOf(): string {
  const folder = mkdtempSync(path.join(tmpdir(), 'worker-report-rows-'));
  folders.push(folder);
  return folder;
}

async function outcomeOf(
  args: readonly string[],
  home: string,
  cwd: string,
): Promise<{ code: number; text: string } | undefined> {
  const result = await run(
    report(args, {
      env: {
        AGENT_DIRECTOR_HOME: home,
        T3_STATE_FILE: path.join(cwd, 'none.sqlite'),
        BE_OTEL_HOME: path.join(cwd, 'none'),
      },
      cwd,
      now: NOW,
    }),
  );
  return result.kind === 'ok' ? result.value : undefined;
}

describe('director-rows: unit tests generated from this BDD description: Given the record of the agent-director with slots and one run, When the report joins it to the rows, Then each recorded run has its worker, issue, PR, branch, worktree and run id, a record of another version or no JSON is no-data, and a run whose agent-director is gone is CLAIM-WITHOUT-WORKER', () => {
  it('[WRD-01] two slots, one run: one row for the agent id with the issue, the PR, the branch, the worktree and the run id of the record', () => {
    const director = directorFactsOf(files(TWO_SLOTS));
    expect(director?.slots).toBe(2);
    const rows = diagnose(facts(director));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      worker: AGENT,
      issue: 12,
      pullRequest: 40,
      branch: 'issue-12',
      worktree: WORKTREE,
      runId: RUN_ID,
    });
    expect(recordedRunOf(director, AGENT)?.issue).toBe(12);
    expect(recordedRunOf(director, OTHER)).toBeUndefined();
    expect(recordedIssues(director)).toStrictEqual([12]);
  });

  it('[WRD-02] the report for one slot with no T3, no telemetry and no tracker exits 0 and names the worktree and the run id', async () => {
    const home = folderOf();
    writeFileSync(path.join(home, 'state.json'), TWO_SLOTS);
    writeFileSync(path.join(home, 'director.lock'), String(pid));
    const outcome = await outcomeOf(['--slot', AGENT, '--no-tracker'], home, folderOf());
    expect(outcome?.code).toBe(0);
    expect(outcome?.text).toContain(`worktree: ${WORKTREE}`);
    expect(outcome?.text).toContain(`run: ${RUN_ID}`);
  });

  it('[WRD-03] a telemetry session with the slot of the record gives one row, with its session and the issue of the record', () => {
    const director = directorFactsOf(files(TWO_SLOTS));
    const rows = diagnose(facts(director, { sessions: [session(AGENT)] }));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.session?.key.sessionID).toBe('session-1');
    expect(rows[0]).toMatchObject({ issue: 12, pullRequest: 40, runId: RUN_ID });
    expect(unattendedRuns(director, new Set([AGENT]))).toStrictEqual([]);
  });

  it('[WRD-04] the sources line of the table ends with the state of the director source', () => {
    const options = parseOptions(['--no-tracker']);
    expect(options).toBeDefined();
    if (options === undefined) return;
    const given = facts(directorFactsOf(files(TWO_SLOTS)));
    expect(textOfRows(diagnose(given), given, options).endsWith(', director ok')).toBe(true);
    const none = facts(undefined);
    expect(textOfRows(diagnose(none), none, options).endsWith(', director no-data')).toBe(true);
  });

  it('[WRD-05] a code review run that is detached has no branch and no issue branch name', () => {
    const detached = stateText([
      slotOf(
        AGENT,
        recordedRun({
          state: 'code-review',
          worktree: { path: '.worktrees/code-review-12', branch: null, detached: true },
        }),
      ),
    ]);
    const rows = diagnose(facts(directorFactsOf(files(detached))));
    expect(rows[0]?.branch).toBeUndefined();
    expect(rows[0]?.issue).toBe(12);
  });

  it('[WRD-06] a record of version 1, written by an older runner, is no-data', () => {
    expect(directorFactsOf(files(stateText([], 1)))).toBeUndefined();
    expect(directorFactsOf(files(undefined))).toBeUndefined();
  });

  it('[WRD-07] a slot whose run has a text in the place of the issue number is skipped and the other slot stays', () => {
    const state = stateText([
      slotOf(AGENT, recordedRun({ issue: '12' })),
      slotOf(OTHER, recordedRun({ issue: 7, runId: `${OTHER}@20261218T100000Z` })),
    ]);
    const director = directorFactsOf(files(state));
    expect(director?.runs.map((recorded) => recorded.agentId)).toStrictEqual([OTHER]);
  });

  it('[WRD-08] a state.json that is not JSON is no-data, and the report exits 0 when another source reads', async () => {
    const home = folderOf();
    writeFileSync(path.join(home, 'state.json'), '{');
    const cwd = folderOf();
    mkdirSync(path.join(cwd, 'none'));
    expect(directorFactsOf(files('{'))).toBeUndefined();
    const outcome = await outcomeOf(['--no-tracker'], home, cwd);
    expect(outcome?.code).toBe(0);
    expect(outcome?.text).toContain('director no-data');
  });

  it('[WRD-09] a record whose lock is of a process that ended is CLAIM-WITHOUT-WORKER with its next step', () => {
    const director = directorFactsOf(files(TWO_SLOTS, false));
    const rows = diagnose(facts(director));
    expect(rows[0]?.verdicts).toStrictEqual([{ kind: 'claim-without-worker' }]);
    expect(rows[0]?.next).toBe('the lease ran out; a worker takes the claim over');
  });

  it('[WRD-10] a report that reads only the director source is not an unread report', () => {
    const only = facts(directorFactsOf(files(TWO_SLOTS)), {
      sessions: undefined,
      processes: undefined,
    });
    expect(noSourceRead(only)).toBe(false);
    expect(noSourceRead({ ...only, director: undefined })).toBe(true);
  });

  it('[WRD-11] a recorded run is live with a terminal of herdr-core, a used session and a live lock, and not live with no terminal or a dead lock', () => {
    const recorded = recordedRun();
    const live = directorFactsOf(files(stateText([slotOf(AGENT, recorded)])))?.runs[0];
    expect(live?.live).toBe(true);
    const bare = directorFactsOf(files(stateText([slotOf(AGENT, recorded, { terminal: null })])))
      ?.runs[0];
    expect(bare?.live).toBe(false);
    const dead = directorFactsOf(files(stateText([slotOf(AGENT, recorded)]), false))?.runs[0];
    expect(dead?.live).toBe(false);
  });

  it('[WRD-12] a record of version 2 or 3 is read, and a record of version 1 or 4 is no-data (valid, invalid)', () => {
    const slots = [slotOf(AGENT, recordedRun())];
    expect(directorFactsOf(files(stateText(slots, 2)))?.runs).toHaveLength(1);
    expect(directorFactsOf(files(stateText(slots, 3)))?.runs).toHaveLength(1);
    expect(directorFactsOf(files(stateText(slots, 1)))).toBeUndefined();
    expect(directorFactsOf(files(stateText(slots, 4)))).toBeUndefined();
    expect(directorFactsOf(files(stateText(slots, 0)))).toBeUndefined();
  });
});
