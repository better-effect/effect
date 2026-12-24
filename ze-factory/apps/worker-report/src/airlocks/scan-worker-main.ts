import { parentPort, workerData } from 'node:worker_threads';
import { entriesOfWorkerData, serveScan } from '@better-effect/tools-otel-report';
import { OTEL_ENTRIES } from '@better-effect/zf-registry';

serveScan(entriesOfWorkerData(OTEL_ENTRIES, workerData), parentPort);
