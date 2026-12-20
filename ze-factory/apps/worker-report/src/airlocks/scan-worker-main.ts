import { parentPort, workerData } from 'node:worker_threads';
import { entriesOfWorkerData } from '@better-effect/tools-otel-report/internal/lean-wire.ts';
import { serveScan } from '@better-effect/tools-otel-report/internal/airlocks/scan-worker.ts';
import { OTEL_ENTRIES } from '@better-effect/zf-registry/internal/otel-entries.ts';

serveScan(entriesOfWorkerData(OTEL_ENTRIES, workerData), parentPort);
