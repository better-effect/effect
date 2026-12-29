import { notImplemented } from '@better-effect/kernel';

export interface RulesPageMessage {
  readonly what: string;
  readonly fix: string;
}
export interface RulesPageInternal {
  readonly gate: string;
  readonly level: string;
  readonly files?: readonly string[];
  readonly reason?: string;
}
export interface RulesPageRow {
  readonly id: string;
  readonly kind: string;
  readonly severity: string;
  readonly fix: string;
  readonly presets: readonly string[];
  readonly status: string;
  readonly messages: Readonly<Record<string, RulesPageMessage>>;
  readonly internal?: readonly RulesPageInternal[];
}
export type RepositoryRow = Pick<RulesPageRow, 'id' | 'internal'>;
export type RulesPage =
  | { readonly kind: 'page'; readonly text: string }
  | { readonly kind: 'incomplete'; readonly ids: readonly string[] };
export const renderRulesPage: (
  rows: readonly RulesPageRow[],
  repositoryRows?: readonly RepositoryRow[],
) => RulesPage = notImplemented;
export const runRulesPage: (args: readonly string[]) => Promise<number> = notImplemented;
