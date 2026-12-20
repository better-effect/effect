import { ok } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Usage } from '../../../agent-director/src/documents.ts';
import type {
  TelemetryScope,
  TelemetryReaderOf,
} from '../../../agent-director/src/loop-context.ts';
import type {
  TelemetryCell,
  TelemetryReader,
  TelemetryRun,
} from '../../../agent-director/src/telemetry-types.ts';

export interface FakeTelemetry {
  readonly of: TelemetryReaderOf;
  readonly scopes: TelemetryScope[];
  readonly reads: (readonly TelemetryRun[])[];
  readonly usages: TelemetryRun[];
}

export interface TelemetrySeed {
  readonly read?: (runs: readonly TelemetryRun[]) => Op<ReadonlyMap<string, TelemetryCell>>;
  readonly usage?: (run: TelemetryRun) => Op<Usage>;
}

const UNKNOWN_USAGE: Usage = Object.freeze({ tokens: 'unknown', cost: 'unknown' });

export function fakeTelemetry(seed: TelemetrySeed = {}): FakeTelemetry {
  const scopes: TelemetryScope[] = [];
  const reads: (readonly TelemetryRun[])[] = [];
  const usages: TelemetryRun[] = [];
  const reader: TelemetryReader = {
    read: (runs) => {
      reads.push(runs);
      return (
        seed.read?.(runs) ??
        (async () => Promise.resolve(ok<ReadonlyMap<string, TelemetryCell>>(new Map())))
      );
    },
    usage: (run) => {
      usages.push(run);
      return seed.usage?.(run) ?? (async () => Promise.resolve(ok(UNKNOWN_USAGE)));
    },
  };
  return {
    of: (scope) => {
      scopes.push(scope);
      return reader;
    },
    scopes,
    reads,
    usages,
  };
}
