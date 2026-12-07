import { realpathSync } from 'node:fs';
import process, { argv } from 'node:process';
import type { Result } from '@better-effect/core';
import {
  catalogueRowIds,
  eslintConfigs,
  oxlintPrintedConfig,
  oxlintRuleList,
  reading,
  rslintEntries,
} from './airlocks/lint-rule-rows-io.ts';
import type { LintRuleRowsError } from './lint-rule-rows-error.ts';
import {
  checkedRules,
  enabledFromEslint,
  enabledFromOxlint,
  enabledFromRslint,
  formatMissing,
  missingRows,
} from './lint-rule-rows.ts';
import type { LintTool } from './lint-rule-rows.ts';

export const EXIT_FINDINGS = 1;
export const EXIT_ERROR = 2;

export interface ConfigSources {
  readonly eslint: (cwd: string) => Promise<readonly unknown[]>;
  readonly rslint: (cwd: string) => Promise<unknown>;
  readonly oxlintConfig: (cwd: string) => Promise<string>;
  readonly oxlintRules: (cwd: string) => Promise<string>;
  readonly rowIds: (cwd: string) => Promise<readonly string[]>;
}

export const REPOSITORY_SOURCES: ConfigSources = Object.freeze({
  eslint: eslintConfigs,
  rslint: rslintEntries,
  oxlintConfig: oxlintPrintedConfig,
  oxlintRules: oxlintRuleList,
  rowIds: catalogueRowIds,
});

const EXIT_CLEAN = 0;
const USAGE = 'usage: check-lint-rule-rows.ts (no arguments)';

type Read = Result<readonly string[], LintRuleRowsError>;

const enabledReaders = (
  sources: ConfigSources,
  cwd: string,
): Readonly<Record<LintTool, () => Promise<readonly string[]>>> => ({
  eslint: async () => enabledFromEslint(await sources.eslint(cwd)),
  rslint: async () => enabledFromRslint(await sources.rslint(cwd)),
  oxlint: async () =>
    enabledFromOxlint(await sources.oxlintConfig(cwd), await sources.oxlintRules(cwd)),
});

function stop(message: string): number {
  console.error(`lint-rule-rows: ${message}`);
  return EXIT_ERROR;
}

function valueOf(label: string, read: Read): readonly string[] | string {
  if (read.kind === 'failure') return read.error.message;
  if (read.kind !== 'ok') return `${label}: the read ended as ${read.kind}`;
  return read.value.length === 0 ? `${label}: no enabled rule was read` : read.value;
}

function report(
  enabled: Readonly<Record<LintTool, readonly string[]>>,
  rowIds: readonly string[],
): number {
  const missing = missingRows(enabled, rowIds);
  if (missing.length > 0) {
    console.error(missing.map(formatMissing).join('\n'));
    return EXIT_FINDINGS;
  }
  const count = String(checkedRules(enabled).length);
  console.log(`lint-rule-rows: rules checked: ${count}, every enabled rule has a catalogue row`);
  return EXIT_CLEAN;
}

async function judge(sources: ConfigSources, cwd: string): Promise<number> {
  const readers = enabledReaders(sources, cwd);
  const eslint = valueOf('eslint', await reading('eslint', readers.eslint));
  if (typeof eslint === 'string') return stop(eslint);
  const rslint = valueOf('rslint', await reading('rslint', readers.rslint));
  if (typeof rslint === 'string') return stop(rslint);
  const oxlint = valueOf('oxlint', await reading('oxlint', readers.oxlint));
  if (typeof oxlint === 'string') return stop(oxlint);
  const rows = valueOf('rows', await reading('rows', async () => sources.rowIds(cwd)));
  if (typeof rows === 'string') return stop(rows);
  return report({ eslint, rslint, oxlint }, rows);
}

export async function main(
  args: readonly string[],
  cwd: string,
  sources: ConfigSources = REPOSITORY_SOURCES,
): Promise<number> {
  if (args.length > 0) {
    console.error(USAGE);
    return EXIT_ERROR;
  }
  return judge(sources, cwd);
}

if (argv[1] !== undefined && realpathSync(argv[1]) === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}
