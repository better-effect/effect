import { all } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { SessionTelemetry } from '@better-effect/tools-otel-report';
import type {
  DirectorFacts,
  HarnessProcess,
  RepositoryFacts,
  RunSource,
  TrackerFacts,
} from './model.ts';

export interface Sources {
  readonly tracker: Op<TrackerFacts>;
  readonly repository: Op<RepositoryFacts>;
  readonly processes: Op<readonly HarnessProcess[] | undefined>;
  readonly runs: Op<RunSource>;
  readonly sessions: Op<readonly SessionTelemetry[] | undefined>;
  readonly director: Op<DirectorFacts | undefined>;
}

export interface SourceFacts {
  readonly tracker: TrackerFacts;
  readonly repository: RepositoryFacts;
  readonly processes: readonly HarnessProcess[] | undefined;
  readonly runs: RunSource;
  readonly sessions: readonly SessionTelemetry[] | undefined;
  readonly director: DirectorFacts | undefined;
}

export function readSources(sources: Sources): Op<SourceFacts> {
  return op('read-sources')(async (ctx) =>
    ctx.use(
      all({
        tracker: sources.tracker,
        repository: sources.repository,
        processes: sources.processes,
        runs: sources.runs,
        sessions: sources.sessions,
        director: sources.director,
      }),
    ),
  );
}
