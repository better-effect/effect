import type { Op } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import type { HarnessID } from '@better-effect/zf-model/internal/model.ts';
import type { OtelReportError } from './errors.ts';
import type { SessionEvent, UsageEvent } from './events.ts';
import type { LogRecord } from './otlp.ts';
import type { Env } from './target.ts';

export const HOME_VARIABLE = 'HOME';

export type UsageSource = (since: number) => Op<readonly SessionEvent[]>;

export interface NestedFile {
  readonly session: string;
  readonly file: string;
}

export interface UsageFiles {
  readonly queryRows: (file: string, sql: string) => SyncResult<unknown, OtelReportError>;
  readonly nestedFiles: (
    root: string,
    name: string,
    since: number,
  ) => SyncResult<readonly NestedFile[], OtelReportError>;
  readonly readLines: (
    file: string,
    onLine: (line: string) => void,
  ) => SyncResult<undefined, OtelReportError>;
}

export interface LogReader {
  readonly ownsService: (service: string) => boolean;
  readonly sessionKey: string;
  readonly marks: readonly string[];
  readonly event: (record: LogRecord, sessionID: string) => SessionEvent;
  readonly usage: (record: LogRecord) => UsageEvent | undefined;
}

export interface TraceReader {
  readonly service: string;
  readonly marks: readonly string[];
  readonly usage: (line: unknown) => readonly UsageEvent[];
}

export interface HarnessQuirks {
  readonly slotPromptResetsReads: boolean;
  readonly oneShotIsIdle: boolean;
}

export const NO_QUIRKS: HarnessQuirks = Object.freeze({
  slotPromptResetsReads: false,
  oneShotIsIdle: false,
});

export interface HarnessTelemetry {
  readonly harness: HarnessID;
  readonly vendor: string;
  readonly services: readonly string[];
  readonly quirks: HarnessQuirks;
  readonly logs: LogReader | undefined;
  readonly traces: TraceReader | undefined;
  readonly sources: (env: Env, files: UsageFiles) => readonly UsageSource[];
}
