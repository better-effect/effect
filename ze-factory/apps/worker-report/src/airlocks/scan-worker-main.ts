import { parentPort } from 'node:worker_threads';
import { serveScan } from '@better-effect/tools-otel-report/internal/airlocks/scan-worker.ts';
import { OTEL_ENTRIES } from '@better-effect/zf-registry';

serveScan(OTEL_ENTRIES, parentPort);
