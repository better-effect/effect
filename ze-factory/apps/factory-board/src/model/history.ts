import type { ParsedMarker } from '@better-effect/zf-process-rules';

export interface Related {
  readonly number: number;
  readonly title: string;
  readonly state: string;
  readonly url: string;
}
export interface Moment {
  readonly at: string;
  readonly actor: string;
  readonly action: string;
  readonly source: number;
  readonly url: string;
  readonly note: string;
  readonly group: 'stage' | 'work' | 'discussion' | 'code';
  readonly marker?: ParsedMarker;
}
export interface RecordItem extends Related {
  readonly kind: 'Issue' | 'PR';
  readonly labels: readonly string[];
  readonly related: readonly Related[];
  readonly blockers: readonly Related[];
  readonly children: readonly Related[];
  readonly parent?: Related;
  readonly total: number;
  readonly completed: number;
  readonly events: readonly Moment[];
  readonly draft: boolean;
  readonly queued: boolean;
  readonly checks: string;
  readonly review: string;
  readonly mergeable: string;
  readonly mergeStatus: string;
  readonly inferred?: number;
  readonly omitted: number;
}
export interface History {
  readonly at: number;
  readonly entry: RecordItem;
  readonly linked?: RecordItem;
  readonly partial: boolean;
}
