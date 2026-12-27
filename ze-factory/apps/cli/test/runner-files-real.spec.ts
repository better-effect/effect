import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { run as runOp } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import { storedOrderOf } from '@better-effect/zf-director';
import { readLedger } from '@better-effect/zf-effects';
import { directorFiles } from '@better-effect/zf-host-node';
import { RUN_FILES } from '@better-effect/zf-model';
import { runFilesOf } from '@better-effect/zf-state';
import { sampleOrder } from '@better-effect/zf-testkit';
import { listedScratches } from '@better-effect/zf-work-order';

const RUN_ID = 'octo/mbp/mbp-worker-1@20261218T100000Z';
const LEDGER_NAME = 'effects.jsonl';
const LEDGER_LINE = {
  index: 0,
  phase: 'done',
  kind: 'add-label',
  at: '2026-12-18T10:00:00Z',
  receipt: {},
};
const SCRATCH_LINE = { path: '/work/scratch', base: 'main', conflicts: [], prepared: true };

function valueOf<A, E>(result: Result<A, E>): A {
  return result.kind === 'ok' ? result.value : unreachable(`expected ok, got ${result.kind}`);
}

function failureOf<A, E>(result: Result<A, E>): E {
  return result.kind === 'failure'
    ? result.error
    : unreachable(`expected a failure, got ${result.kind}`);
}

describe('runner files on the real host adapter: unit tests generated from this BDD description: Given a real run folder in a temp folder, When the effect ledger, the work order and the scratch list are read through the real readSafe, Then a regular file is read, and a FIFO in the place of each file is refused at once without blocking: the ledger read fails with a message that names the refusal, the order reads as absent and the scratch list reads as empty', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'ad-runner-files-'));
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const runs = () =>
    directorFiles({
      home: path.join(folder, 'home'),
      commonDir: path.join(folder, 'common'),
      scratchFolder: 'scratch',
      pid: 4242,
      isAlive: () => true,
    }).runs;

  async function runDirOf(): Promise<string> {
    return valueOf(await runOp(runs().make(RUN_ID)));
  }

  it('[RFR-01] the ledger of a run folder is read from a regular file (valid)', async () => {
    const dir = await runDirOf();
    writeFileSync(path.join(dir, LEDGER_NAME), `${JSON.stringify(LEDGER_LINE)}\n`);
    const ledger = valueOf(await runOp(readLedger(runs(), dir)));
    expect(ledger).toStrictEqual([LEDGER_LINE]);
  });

  it('[RFR-02] a ledger that is a FIFO is refused with a StateError and no block (invalid)', async () => {
    const dir = await runDirOf();
    execFileSync('mkfifo', [path.join(dir, LEDGER_NAME)]);
    const error = failureOf(await runOp(readLedger(runs(), dir)));
    expect(error.problems.join(' ')).toContain(LEDGER_NAME);
  });

  it('[RFR-03] the work order of a run folder is read from a regular file (valid)', async () => {
    const dir = await runDirOf();
    const order = sampleOrder();
    writeFileSync(path.join(dir, RUN_FILES.order), JSON.stringify(order));
    expect(valueOf(await runOp(storedOrderOf({ files: runs() }, dir)))).toStrictEqual(order);
  });

  it('[RFR-04] a work order that is a FIFO reads as absent and does not block (invalid)', async () => {
    const dir = await runDirOf();
    execFileSync('mkfifo', [path.join(dir, RUN_FILES.order)]);
    expect(valueOf(await runOp(storedOrderOf({ files: runs() }, dir)))).toBeUndefined();
  });

  it('[RFR-05] the scratch list is read from a regular file and a missing list is empty (valid, exceptional)', async () => {
    const dir = await runDirOf();
    const files = runFilesOf(runs());
    expect(valueOf(await runOp(listedScratches(files, dir)))).toStrictEqual([]);
    writeFileSync(path.join(dir, RUN_FILES.scratchList), `${JSON.stringify(SCRATCH_LINE)}\n`);
    expect(valueOf(await runOp(listedScratches(files, dir)))).toStrictEqual([SCRATCH_LINE]);
  });

  it('[RFR-06] a scratch list that is a FIFO reads as empty and does not block (invalid)', async () => {
    const dir = await runDirOf();
    mkdirSync(dir, { recursive: true });
    execFileSync('mkfifo', [path.join(dir, RUN_FILES.scratchList)]);
    expect(valueOf(await runOp(listedScratches(runFilesOf(runs()), dir)))).toStrictEqual([]);
  });
});
