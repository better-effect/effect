import type { Harness } from './model.ts';
import type { SessionTelemetry } from './model.ts';
import type { UsageEvent } from './usage.ts';

export type ScanKind = 'logs' | 'traces';

export interface ScanJob {
  readonly kind: ScanKind;
  readonly file: string;
  readonly since: number;
}

export interface PromptLine {
  readonly harness: Harness;
  readonly sessionID: string;
  readonly time: number;
  readonly text: string;
}

export interface ScanFile {
  readonly prompts: readonly PromptLine[];
  readonly usage: readonly UsageEvent[];
}

export interface LeanScan {
  readonly sessions: readonly SessionTelemetry[];
  readonly usage: readonly UsageEvent[];
}
