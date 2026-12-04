import process from 'node:process';

export interface RulesPageMessage {
  readonly what: string;
  readonly fix: string;
}

export interface RulesPageRow {
  readonly id: string;
  readonly kind: string;
  readonly severity: string;
  readonly fix: string;
  readonly presets: readonly string[];
  readonly status: string;
  readonly messages: Readonly<Record<string, RulesPageMessage>>;
}

export type RulesPage =
  | { readonly kind: 'page'; readonly text: string }
  | { readonly kind: 'incomplete'; readonly ids: readonly string[] };

export const renderRulesPage: (rows: readonly RulesPageRow[]) => RulesPage = () => {
  throw new Error('not implemented');
};

export const runRulesPage: (args: readonly string[], source?: string) => Promise<number> = () => {
  throw new Error('not implemented');
};

if (process.argv[1] === import.meta.filename) {
  process.exitCode = await runRulesPage(process.argv.slice(2));
}
