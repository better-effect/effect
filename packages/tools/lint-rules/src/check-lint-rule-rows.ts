import { realpathSync } from 'node:fs';
import process, { argv } from 'node:process';
import { parseArgs } from 'node:util';
import { err, ok, settleSync } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { errorMessage } from '@better-effect/kernel/guards';
import {
  catalogueRowIds,
  eslintConfigs,
  oxlintPrintedConfig,
  oxlintRuleList,
} from './airlocks/lint-rule-rows-io.ts';
import { runEntry } from './entry.ts';
import { LintRuleRowsError } from './lint-rule-rows-error.ts';
import {
  checkedRules,
  enabledFromEslint,
  enabledFromOxlint,
  formatMissing,
  missingRows,
} from './lint-rule-rows.ts';
import type { LintTool, RowFiles } from './lint-rule-rows.ts';

export const EXIT_FINDINGS = 1;
export const EXIT_ERROR = 2;

export interface ConfigSources {
  readonly eslint: (
    cwd: string,
    patterns: readonly string[],
  ) => Promise<Result<readonly unknown[], LintRuleRowsError>>;
  readonly oxlintConfig: (cwd: string) => Promise<Result<string, LintRuleRowsError>>;
  readonly oxlintRules: (cwd: string) => Promise<Result<string, LintRuleRowsError>>;
  readonly rowIDs: (
    cwd: string,
    files: RowFiles,
  ) => Promise<Result<readonly string[], LintRuleRowsError>>;
}

export const REPOSITORY_SOURCES: ConfigSources = Object.freeze({
  eslint: eslintConfigs,
  oxlintConfig: oxlintPrintedConfig,
  oxlintRules: oxlintRuleList,
  rowIDs: catalogueRowIds,
});

const EXIT_CLEAN = 0;
const USAGE =
  'usage: check-lint-rule-rows.ts --files <pattern> ... --catalogue <file> --rows <file> --config <file>';

type Read = Result<readonly string[], LintRuleRowsError>;

interface Settings {
  readonly patterns: readonly string[];
  readonly rowFiles: RowFiles;
}

function settingsOf(args: readonly string[]): Settings | undefined {
  const parsed = settleSync(() =>
    parseArgs({
      args: [...args],
      options: {
        files: { type: 'string', multiple: true },
        catalogue: { type: 'string' },
        rows: { type: 'string' },
        config: { type: 'string' },
      },
    }),
  );
  if (parsed.kind !== 'ok') return undefined;
  const { files: patterns = [], catalogue = '', rows = '', config = '' } = parsed.value.values;
  if (patterns.length === 0 || [...patterns, catalogue, rows, config].includes('')) {
    return undefined;
  }
  return { patterns, rowFiles: { catalogue, rows, config } };
}

async function enabledEslint(
  sources: ConfigSources,
  cwd: string,
  patterns: readonly string[],
): Promise<Read> {
  const configs = await sources.eslint(cwd, patterns);
  return configs.kind === 'ok' ? ok(enabledFromEslint(configs.value)) : configs;
}

async function enabledOxlint(sources: ConfigSources, cwd: string): Promise<Read> {
  const config = await sources.oxlintConfig(cwd);
  if (config.kind !== 'ok') return config;
  const rules = await sources.oxlintRules(cwd);
  if (rules.kind !== 'ok') return rules;
  const enabled = settleSync(() => enabledFromOxlint(config.value, rules.value));
  if (enabled.kind === 'ok') return ok(enabled.value);
  return err(new LintRuleRowsError({ message: `oxlint: ${errorMessage(enabled.defect)}` }));
}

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
  rowIDs: readonly string[],
  rowsFile: string,
): number {
  const missing = missingRows(enabled, rowIDs);
  if (missing.length > 0) {
    console.error(missing.map((row) => formatMissing(row, rowsFile)).join('\n'));
    return EXIT_FINDINGS;
  }
  const count = String(checkedRules(enabled).length);
  console.log(`lint-rule-rows: rules checked: ${count}, every enabled rule has a catalogue row`);
  return EXIT_CLEAN;
}

async function judge(sources: ConfigSources, cwd: string, settings: Settings): Promise<number> {
  const eslint = valueOf('eslint', await enabledEslint(sources, cwd, settings.patterns));
  if (typeof eslint === 'string') return stop(eslint);
  const oxlint = valueOf('oxlint', await enabledOxlint(sources, cwd));
  if (typeof oxlint === 'string') return stop(oxlint);
  const rows = valueOf('rows', await sources.rowIDs(cwd, settings.rowFiles));
  if (typeof rows === 'string') return stop(rows);
  return report({ eslint, oxlint }, rows, settings.rowFiles.rows);
}

export async function main(
  args: readonly string[],
  cwd: string,
  sources: ConfigSources = REPOSITORY_SOURCES,
): Promise<number> {
  const settings = settingsOf(args);
  if (settings === undefined) {
    console.error(USAGE);
    return EXIT_ERROR;
  }
  return judge(sources, cwd, settings);
}

if (argv[1] !== undefined && realpathSync(argv[1]) === import.meta.filename) {
  runEntry(async () => main(argv.slice(2), process.cwd()));
}
