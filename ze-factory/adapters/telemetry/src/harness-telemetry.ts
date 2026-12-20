import type { Harness, SessionEvent, UsageEvent } from './model.ts';
import type { LogRecord } from './otlp.ts';
import type { OtelTarget } from './otel-target.ts';
import type { Env } from './setup-context.ts';
import type { UsageSource } from './usage-source.ts';

export const HOME_VARIABLE = 'HOME';

export interface LogReader {
  readonly ownsService: (service: string) => boolean;
  readonly sessionKey: string;
  readonly marks: readonly string[];
  readonly event: (record: LogRecord, sessionID: string) => SessionEvent;
  readonly usage: (record: LogRecord) => UsageEvent | undefined;
}

export interface TraceReader {
  readonly marks: readonly string[];
  readonly usage: (line: unknown) => readonly UsageEvent[];
}

export interface HarnessTelemetry {
  readonly harness: Harness;
  readonly target: OtelTarget;
  readonly logs: LogReader | undefined;
  readonly traces: TraceReader | undefined;
  readonly sources: (env: Env) => readonly UsageSource[];
}
