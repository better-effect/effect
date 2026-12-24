import { availableParallelism } from 'node:os';
import { ok } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import type { OtelReportError } from './errors.ts';
import type { ScanFile, ScanHarnesses, ScanJob } from './lean-model.ts';
import { startScanWorker } from './airlocks/scan-worker-door.ts';
import type { Worker } from 'node:worker_threads';
import { answerOfMessage, jobMessage, workerDataOf } from './lean-wire.ts';
import { scanFile } from './airlocks/scan-file.ts';

export type ScanAnswer = SyncResult<ScanFile, OtelReportError>;

export interface ScanRun {
  readonly answers: readonly ScanAnswer[];
  readonly threads: number;
}

function inThisThread(harnesses: ScanHarnesses, job: ScanJob): ScanAnswer {
  const again = scanFile(harnesses.entries, job);
  return again.kind === 'ok' ? ok(again.value) : again;
}

export async function scanInThreads(
  harnesses: ScanHarnesses,
  jobs: readonly ScanJob[],
): Promise<ScanRun> {
  return await new Promise((resolve) => {
    const answers: (ScanAnswer | undefined)[] = jobs.map(() => undefined);
    let next = 0;
    let live = 0;
    let threads = 0;

    const finish = (): void => {
      if (live > 0) return;
      resolve({
        answers: jobs.map((job, index) => answers[index] ?? inThisThread(harnesses, job)),
        threads,
      });
    };

    const dispatch = (worker: Worker): void => {
      const job = jobs[next];
      if (job === undefined) {
        worker.postMessage(undefined);
        return;
      }
      worker.postMessage(jobMessage(next, job));
      next += 1;
    };

    const start = (): void => {
      const created = startScanWorker(harnesses.worker, workerDataOf(harnesses.entries));
      if (created.kind !== 'ok') return;
      const worker = created.value;
      threads += 1;
      live += 1;
      worker.on('message', (message: unknown) => {
        const answer = answerOfMessage(message);
        if (answer !== undefined && answers[answer.index] === undefined) {
          answers[answer.index] = answer.value;
        }
        dispatch(worker);
      });
      worker.on('error', () => undefined);
      worker.on('exit', () => {
        live -= 1;
        finish();
      });
      dispatch(worker);
    };

    for (let count = 0; count < Math.min(jobs.length, availableParallelism()); count += 1) start();
    finish();
  });
}
