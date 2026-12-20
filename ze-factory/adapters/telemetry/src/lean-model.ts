import type { HarnessTelemetry } from '@better-effect/zf-harness-contract/otel';
import type { HarnessID } from '@better-effect/zf-model/internal/model.ts';
import type { SessionTelemetry, UsageEvent } from './model.ts';

export interface ScanHarnesses {
  readonly entries: readonly HarnessTelemetry[];
  readonly worker: string;
}

export type ScanKind = 'logs' | 'traces';

export interface ScanJob {
  readonly kind: ScanKind;
  readonly file: string;
  readonly since: number;
}

export interface PromptLine {
  readonly harness: HarnessID;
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
