import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { SessionTelemetry } from '@better-effect/tools-otel-report';
import type { HarnessProcess, RepositoryFacts, RunSource, TrackerFacts } from './model.ts';

export interface Sources {
  readonly tracker: Op<TrackerFacts>;
  readonly repository: Op<RepositoryFacts>;
  readonly processes: Op<readonly HarnessProcess[] | undefined>;
  readonly runs: Op<RunSource>;
  readonly sessions: Op<readonly SessionTelemetry[] | undefined>;
}

export interface SourceFacts {
  readonly tracker: TrackerFacts;
  readonly repository: RepositoryFacts;
  readonly processes: readonly HarnessProcess[] | undefined;
  readonly runs: RunSource;
  readonly sessions: readonly SessionTelemetry[] | undefined;
}

export const readSources: (sources: Sources) => Op<SourceFacts> = notImplemented;
