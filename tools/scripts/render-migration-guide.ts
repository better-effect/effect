/** One mapping entry as the guide needs it (structurally satisfied by the lint plugin's `MappingEntry`). */
export interface GuideMappingEntry {
  readonly key: string;
  readonly module: string;
  readonly member: string;
  readonly target: string;
  readonly outcome: string;
  readonly confidence: string;
  readonly group: string;
  readonly anchor: string;
  readonly deviations: readonly string[];
}

/** One catalogue row as the guide needs it (structurally satisfied by the lint plugin's `CatalogueRow`). */
export interface GuideCatalogueRow {
  readonly id: string;
  readonly kind: string;
  readonly severity: 'error' | 'warn';
  readonly presets: readonly string[];
  readonly status: 'built' | 'backlog';
  readonly messages: Readonly<Record<string, { readonly what: string; readonly fix: string }>>;
}

/** One deviation row (DV id and the three texts the guide prints). */
export interface GuideDeviation {
  readonly id: string;
  readonly effectDefault: string;
  readonly ourDefault: string;
  readonly migration: string;
}

/** Everything the renderer reads. */
export interface GuideInput {
  readonly mapping: readonly GuideMappingEntry[];
  readonly catalogue: readonly GuideCatalogueRow[];
  readonly deviations: readonly GuideDeviation[];
}

/** Rendered output: one markdown body per generated block, plus the `llms.txt` migration section. */
export interface GuideOutput {
  readonly markdownBlocks: Record<string, string>;
  readonly llms: string;
}

/** The files `checkDrift` compares against a fresh render. */
export interface GuideFiles {
  readonly markdown: string;
  readonly llms: string;
  readonly input: GuideInput;
}

/** One difference between a file and the fresh render. */
export interface DriftFinding {
  readonly file: 'markdown' | 'llms';
  readonly block: string;
  readonly kind: 'drift' | 'missing-anchor';
  readonly message: string;
}

/** Names of the generated blocks, in document order; markers are `<!-- generated:<name> -->` ... `<!-- /generated:<name> -->`. */
export const GENERATED_BLOCKS: readonly string[] = ['naming', 'rules', 'deviations', 'retired'];

/** Names that no longer exist; they may appear only in the `retired` block. */
export const RETIRED_NAMES: readonly string[] = ['runOrThrow', 'fromPromise'];

/** Renders every generated block and the `llms.txt` migration section from the data. */
export function renderGuide(input: GuideInput): GuideOutput {
  throw new Error(`not implemented (${String(input.mapping.length)} entries)`);
}

/** Compares the guide and the llms section with a fresh render and checks that every referenced anchor is a heading. */
export function checkDrift(files: GuideFiles): readonly DriftFinding[] {
  throw new Error(`not implemented (${String(files.markdown.length)} chars)`);
}

/** CLI entry: `render-migration-guide.ts [--check]`; returns the exit code. */
export function runCli(args: readonly string[]): Promise<number> {
  return Promise.reject(new Error(`not implemented (${args.join(' ')})`));
}
