import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { messageOf } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import type { Log } from '@better-effect/zf-ports';
import { logTelemetryFiles } from './daily-telemetry.ts';
import { DAY_MS } from './housekeeping.ts';
import type { DailyReport } from './loop-context.ts';

export const PRICE_OLD_DAYS = 90;

export interface DailyPorts {
  readonly log: Log;
  readonly checks: (() => Op<DailyReport>) | undefined;
  readonly login: () => string;
  readonly holdCredentials: (evidence: string) => Op<void, StateError>;
  readonly harnessChanged: (harness: string) => Op<void, StateError>;
}
export interface DailyMemory {
  versions: Readonly<Record<string, string>> | undefined;
}

export function dailyDue(at: number | undefined, now: number): boolean {
  return at === undefined || now - at >= DAY_MS;
}

function changedHarnesses(
  before: Readonly<Record<string, string>>,
  now: Readonly<Record<string, string>>,
): readonly (readonly [string, string, string])[] {
  return Object.entries(now).flatMap(([harness, version]) => {
    const was = before[harness];
    return was === undefined || was === version ? [] : [[harness, was, version] as const];
  });
}

function judged(ports: DailyPorts, memory: DailyMemory, report: DailyReport): Op<void, StateError> {
  return op<{ errors: StateError }>('daily-judge')(async (task) => {
    if (report.priceAgeDays !== undefined && report.priceAgeDays > PRICE_OLD_DAYS) {
      ports.log.event({ event: 'price-old', detail: { ageDays: report.priceAgeDays } });
    }
    if (report.telemetry === 'down') ports.log.event({ event: 'telemetry-down' });
    logTelemetryFiles(ports.log, report.telemetryFiles);
    if (memory.versions !== undefined) {
      for (const [harness, from, to] of changedHarnesses(memory.versions, report.harnessVersions)) {
        ports.log.event({ event: 'harness-changed', detail: { harness, from, to } });
        await task.use(ports.harnessChanged(harness));
      }
    }
    memory.versions = { ...memory.versions, ...report.harnessVersions };
    if (report.login !== undefined && report.login !== ports.login()) {
      ports.log.event({ event: 'login-changed' });
      await task.use(ports.holdCredentials('login changed'));
    }
  });
}

export function dailyChecksStepOf(ports: DailyPorts, memory: DailyMemory): () => Op<void> {
  return () =>
    op('daily-checks')(async (task) => {
      if (ports.checks === undefined) return;
      const read = await task.use(settle(ports.checks()));
      if (read.kind !== 'ok') {
        ports.log.event({ event: 'daily-check-failed', detail: { problem: messageOf(read) } });
        return;
      }
      const done = await task.use(settle(judged(ports, memory, read.value)));
      if (done.kind !== 'ok') {
        ports.log.event({ event: 'daily-check-failed', detail: { problem: messageOf(done) } });
      }
    });
}
