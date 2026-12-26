import type { EventName, JSONValue } from '@better-effect/zf-model';

export interface LogEvent {
  readonly slot?: string;
  readonly runId?: string;
  readonly issue?: number;
  readonly state?: string;
  readonly event: EventName;
  readonly detail?: Readonly<Record<string, JSONValue>>;
}
export interface Log {
  say: (line: string) => void;
  line: (who: string, text: string) => void;
  warn: (line: string) => void;
  event: (e: LogEvent) => void;
}
