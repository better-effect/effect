import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { airlockSync } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { OtelReportError } from '../errors.ts';
import type { ScanFile, ScanJob } from '../lean-model.ts';
import { answerOfMessage, jobMessage } from '../lean-wire.ts';
import { scanFile } from './scan-file.ts';

export function scanWorkerFile(): string {
  return join(import.meta.dirname, 'scan-worker.ts');
}

export type ScanAnswer = SyncResult<ScanFile, OtelReportError>;

export interface ScanRun {
  readonly answers: readonly ScanAnswer[];
  readonly threads: number;
}

function failureOf(thrown: unknown): OtelReportError {
  return new OtelReportError({ message: errorMessage(thrown), cause: thrown });
}

export async function scanInThreads(jobs: readonly ScanJob[]): Promise<ScanRun> {
  return await new Promise((resolve) => {
    const answers: (ScanAnswer | undefined)[] = jobs.map(() => undefined);
    let next = 0;
    let live = 0;
    let threads = 0;

    const finish = (): void => {
      if (live > 0) return;
      resolve({
        answers: jobs.map((job, index) => answers[index] ?? scanFile(job)),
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
      const created = airlockSync(() => new Worker(scanWorkerFile()), failureOf);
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
