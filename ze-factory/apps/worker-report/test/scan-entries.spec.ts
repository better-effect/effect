import path from 'node:path';
import { MessageChannel } from 'node:worker_threads';
import { describe, expect, it } from '@rstest/core';
import {
  entriesOfWorkerData,
  scanFile,
  scanInThreads,
  serveScan,
  workerDataOf,
} from '@better-effect/tools-otel-report';
import { OTEL_ENTRIES } from '@better-effect/zf-registry';
import { scanWorker } from '../src/scan-worker-path.ts';

const FIXTURES = path.resolve(import.meta.dirname, 'fixtures/cost');
const LOGS = { kind: 'logs', file: path.join(FIXTURES, 'logs.jsonl'), since: 0 } as const;
const TRACES = { kind: 'traces', file: path.join(FIXTURES, 'traces.jsonl'), since: 0 } as const;
const JOBS = [LOGS, TRACES, LOGS] as const;
const GONE = path.join(FIXTURES, 'no-such-worker.ts');

describe('scan entries: unit tests generated from this BDD description: Given the usage entries that the caller passes to the scan pool and the scan worker that serves the registry, When the caller passes a subset of the entries and the files are scanned on worker threads or, when no thread starts, in the calling thread, Then the worker serves only the entries that the caller names, so the answers of both paths are the same and differ from the answers of all entries (SCE-01), a worker that cannot start gives the same answers in the calling thread (SCE-02), the worker data names the harness ids and an entry list is rebuilt from it in registry order, and data that is not a list of ids rebuilds none (SCE-03), and a worker that gets no entries closes its port and answers no job (SCE-04)', () => {
  it('[SCE-01] a worker given a subset answers like the calling thread with that subset, and not like the registry (valid)', async () => {
    const subset = OTEL_ENTRIES.filter((entry) => entry.harness === 'claude');
    const full = JOBS.map((job) => scanFile(OTEL_ENTRIES, job));
    const expected = JOBS.map((job) => scanFile(subset, job));
    const threads = await scanInThreads({ entries: subset, worker: scanWorker() }, JOBS);
    expect(threads.threads).toBeGreaterThan(0);
    expect(threads.answers).toStrictEqual(expected);
    expect(expected).not.toStrictEqual(full);
    const logs = threads.answers[0];
    expect(
      logs?.kind === 'ok' ? [...new Set(logs.value.usage.map((row) => row.harness))] : [],
    ).toStrictEqual(['claude']);
  });

  it('[SCE-02] a worker that cannot start gives the same answers as the worker, for a subset and for all entries (invalid, exceptional)', async () => {
    const subset = OTEL_ENTRIES.filter((entry) => entry.harness === 'codex');
    const viaThreads = await scanInThreads({ entries: subset, worker: scanWorker() }, JOBS);
    const fallback = await scanInThreads({ entries: subset, worker: GONE }, JOBS);
    expect(fallback.answers).toStrictEqual(viaThreads.answers);
    expect(fallback.answers).toHaveLength(JOBS.length);
    const all = await scanInThreads({ entries: OTEL_ENTRIES, worker: GONE }, JOBS);
    expect(all.answers).toStrictEqual(JOBS.map((job) => scanFile(OTEL_ENTRIES, job)));
    const none = await scanInThreads({ entries: [], worker: scanWorker() }, JOBS);
    expect(none.answers).toStrictEqual(JOBS.map((job) => scanFile([], job)));
  }, 60_000);

  it('[SCE-03] the worker data names the harness ids, the entries are rebuilt from it in registry order, and data that is not a list of ids rebuilds none (valid, invalid, exceptional)', () => {
    const ids = OTEL_ENTRIES.map((entry) => entry.harness);
    expect(workerDataOf(OTEL_ENTRIES)).toStrictEqual({ harnesses: ids });
    expect(entriesOfWorkerData(OTEL_ENTRIES, { harnesses: ids.toReversed() })).toStrictEqual(
      OTEL_ENTRIES,
    );
    expect(
      entriesOfWorkerData(OTEL_ENTRIES, { harnesses: ['codex', 'ghost'] })?.map((e) => e.harness),
    ).toStrictEqual(['codex']);
    expect(entriesOfWorkerData(OTEL_ENTRIES, { harnesses: [] })).toStrictEqual([]);
    for (const data of [undefined, null, 'x', 7, {}, { harnesses: 'x' }, { harnesses: [1] }]) {
      expect(entriesOfWorkerData(OTEL_ENTRIES, data)).toBeUndefined();
    }
  });

  it('[SCE-04] a scan server with no entries closes its port and answers no job, and one with entries answers a job (invalid, valid)', async () => {
    const closed = new MessageChannel();
    const { promise: shut, resolve: resolveClose } = Promise.withResolvers<string>();
    closed.port2.on('close', () => {
      resolveClose('closed');
    });
    expect(serveScan(undefined, closed.port1).kind).toBe('ok');
    expect(await shut).toBe('closed');
    const served = new MessageChannel();
    expect(serveScan(OTEL_ENTRIES, served.port1).kind).toBe('ok');
    const { promise: answer, resolve: resolveAnswer } = Promise.withResolvers<unknown>();
    served.port2.once('message', (message: unknown) => {
      resolveAnswer(message);
      served.port2.close();
    });
    served.port2.postMessage({ index: 0, ...LOGS });
    expect(await answer).toMatchObject({ index: 0 });
  });
});
