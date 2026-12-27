import { mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import { directorFiles } from '../src/director-files.ts';
import { RUNS_PER_TURN } from '../src/airlocks/run-list.ts';
import { failedEnding } from '../src/run-ending.ts';

const DAY_S = 86_400;
const NOW_S = 1_800_000_000;

let base = '';

beforeEach(() => {
  base = mkdtempSync(path.join(tmpdir(), 'zf-run-list-'));
});
afterEach(() => {
  rmSync(base, { recursive: true, force: true });
});

function filesOf(): ReturnType<typeof directorFiles> {
  return directorFiles({
    home: path.join(base, 'home'),
    commonDir: path.join(base, 'common'),
    scratchFolder: 'scratch',
    pid: 1,
    isAlive: () => true,
  });
}

function runFolder(name: string, ageDays: number, ending?: string): string {
  const dir = path.join(base, 'common', 'scratch', 'octo', 'mbp', name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'run-id'), name);
  writeFileSync(path.join(dir, 'result.json'), '{}');
  if (ending !== undefined) writeFileSync(path.join(dir, 'ending.json'), ending);
  const at = NOW_S - ageDays * DAY_S;
  for (const file of ['run-id', 'result.json', ...(ending === undefined ? [] : ['ending.json'])]) {
    utimesSync(path.join(dir, file), at, at);
  }
  utimesSync(dir, at, at);
  return dir;
}

const endingOf = (outcome: string): string =>
  JSON.stringify({ version: 1, runId: 'x', ending: { outcome } });

describe('run folder listing: unit tests generated from this BDD description: Given run folders on a disk with a run-id file, an age and an ending file, When the runner lists the runs under the scratch root, Then each folder with a run-id file is listed once with its newest change time and failed mark (ADRL-01), the failed mark follows the outcome failed or blocked (ADRL-02), a missing root, a garbled ending file and a folder deeper than four levels give no fault and no row (ADRL-03, ADRL-04), a legacy scratch folder does not move the time of the run (ADRL-05), the names of the run folders come alone with no time and no ending (ADRL-06), and a long listing lets other work run in between (ADRL-07)', () => {
  it('[ADRL-01] each run folder is listed once with the newest change time of its files (valid)', async () => {
    const old = runFolder('mbp-worker-1@20261001T000000Z', 40);
    const fresh = runFolder('mbp-worker-2@20261201T000000Z', 1);
    const listed = await run(filesOf().runs.listRuns(path.join(base, 'common', 'scratch')));
    const rows =
      listed.kind === 'ok' ? [...listed.value].toSorted((a, b) => a.dir.localeCompare(b.dir)) : [];
    expect(rows.map((row) => row.dir)).toStrictEqual([old, fresh]);
    expect(rows.map((row) => Math.round(row.changedAt / 1000))).toStrictEqual([
      NOW_S - 40 * DAY_S,
      NOW_S - DAY_S,
    ]);
  });

  it('[ADRL-02] the failed mark follows the outcome of ending.json (valid)', async () => {
    runFolder('mbp-worker-1@20261001T000000Z', 40, endingOf('failed'));
    runFolder('mbp-worker-2@20261001T000001Z', 40, endingOf('blocked'));
    runFolder('mbp-worker-3@20261001T000002Z', 40, endingOf('completed'));
    runFolder('mbp-worker-4@20261001T000003Z', 40);
    const listed = await run(filesOf().runs.listRuns(path.join(base, 'common', 'scratch')));
    const rows =
      listed.kind === 'ok' ? [...listed.value].toSorted((a, b) => a.dir.localeCompare(b.dir)) : [];
    expect(rows.map((row) => row.failed)).toStrictEqual([true, true, false, false]);
  });

  it('[ADRL-03] a missing root and a garbled ending file are no fault, and a garbled file counts as not failed (exceptional)', async () => {
    const missing = await run(filesOf().runs.listRuns(path.join(base, 'nowhere')));
    expect(missing.kind === 'ok' ? missing.value : undefined).toStrictEqual([]);
    runFolder('mbp-worker-1@20261001T000000Z', 40, '{"ending": ');
    const listed = await run(filesOf().runs.listRuns(path.join(base, 'common', 'scratch')));
    expect(listed.kind === 'ok' ? listed.value.map((row) => row.failed) : undefined).toStrictEqual([
      false,
    ]);
    expect(failedEnding(undefined)).toBe(false);
    expect(failedEnding('[]')).toBe(false);
    expect(failedEnding('{"ending":{"outcome":"failed"}}')).toBe(true);
  });

  it('[ADRL-04] a run folder deeper than four levels is not listed and a link is not followed (invalid)', async () => {
    const deep = path.join(base, 'common', 'scratch', 'a', 'b', 'c', 'd', 'run');
    mkdirSync(deep, { recursive: true });
    writeFileSync(path.join(deep, 'run-id'), 'x');
    const outside = path.join(base, 'outside');
    mkdirSync(outside, { recursive: true });
    writeFileSync(path.join(outside, 'run-id'), 'x');
    symlinkSync(outside, path.join(base, 'common', 'scratch', 'link'));
    const listed = await run(filesOf().runs.listRuns(path.join(base, 'common', 'scratch')));
    expect(listed.kind === 'ok' ? listed.value : undefined).toStrictEqual([]);
  });

  it('[ADRL-05] a legacy scratch folder inside a run folder does not move the change time of the run (valid)', async () => {
    const dir = runFolder('mbp-worker-1@20261001T000000Z', 40);
    const inner = path.join(dir, 'scratch-worktrees', 'mbp-scratch-1');
    mkdirSync(inner, { recursive: true });
    writeFileSync(path.join(inner, 'new.txt'), 'x');
    utimesSync(dir, NOW_S - 40 * DAY_S, NOW_S - 40 * DAY_S);
    const listed = await run(filesOf().runs.listRuns(path.join(base, 'common', 'scratch')));
    expect(
      listed.kind === 'ok' ? listed.value.map((row) => Math.round(row.changedAt / 1000)) : [],
    ).toStrictEqual([NOW_S - 40 * DAY_S]);
  });

  it('[ADRL-06] the run folders are named with no read of the files in them, and a missing root gives none (valid, invalid)', async () => {
    const one = runFolder('mbp-worker-1@20261001T000000Z', 40, '{"ending": ');
    const two = runFolder('mbp-worker-2@20261001T000001Z', 1);
    const named = await run(filesOf().runs.runDirs(path.join(base, 'common', 'scratch')));
    expect(named.kind === 'ok' ? [...named.value].toSorted() : undefined).toStrictEqual([one, two]);
    const missing = await run(filesOf().runs.runDirs(path.join(base, 'nowhere')));
    expect(missing.kind === 'ok' ? missing.value : undefined).toStrictEqual([]);
  });

  it('[ADRL-07] a timer fires while the times of many run folders are read (exceptional)', async () => {
    for (let index = 0; index <= RUNS_PER_TURN * 2; index += 1) {
      runFolder(`mbp-worker-${String(index)}@20261001T000000Z`, 40);
    }
    const order: string[] = [];
    const timer = run(
      op('timer')(async (ctx) => {
        await ctx.sleep(0);
        order.push('timer');
      }),
    );
    const listed = await run(filesOf().runs.listRuns(path.join(base, 'common', 'scratch')));
    order.push('listed');
    await timer;
    expect(listed.kind === 'ok' ? listed.value.length : 0).toBe(RUNS_PER_TURN * 2 + 1);
    expect(order).toStrictEqual(['timer', 'listed']);
  });
});
