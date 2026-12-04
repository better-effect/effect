import { relative, resolve, sep } from 'node:path';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import { parser } from 'typescript-eslint';
import { loadDefaultPlugin } from '../codemod.ts';
import type { Ports } from '../ports.ts';
import type { CheckFinding } from '../types.ts';

/** Namespace under which the plugin runs inside the check. */
const NAMESPACE = 'be';

/** Prefix of the rule ids printed in findings. */
export const FINDING_PREFIX = '@better-effect/';

/** Name of the preset that defines what "migrated" means. */
export const MIGRATE_PRESET = 'migrate-from-effect';

/** CK-01 and CK-05 rules, used while the preset of the lint package is empty. */
export const CK_SOURCE_RULES: readonly string[] = [
  'no-effect-import',
  'no-generator-ops',
  'no-pipe-chains',
  'no-effect-data-shape',
  'no-duration-string',
];

/** The `migrate-*` rules are the codemod's fixers; a leftover import is already reported by `no-effect-import`, so the check does not repeat it per call site. */
const CODEMOD_PREFIX = 'migrate-';

/** Source files the check reads. */
const SOURCE_GLOB = '**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}';

/** Output folders, declaration files and CK-06 probes are not source. */
const IGNORED: readonly string[] = [
  '**/dist/**',
  '**/out-tsc/**',
  '**/coverage/**',
  '**/*.d.ts',
  '**/*.be-probe.ts',
];

/** What linting the sources found. */
export interface LintOutcome {
  readonly findings: readonly CheckFinding[];
  readonly warnings: readonly CheckFinding[];
  /** Source files read. */
  readonly files: number;
  /** Source files with at least one finding. */
  readonly filesWithEffect: number;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

/** Rule names (without prefix) that the preset switches on; empty when the preset has no rules yet. */
function presetRuleNames(plugin: Readonly<Record<string, unknown>>): readonly string[] {
  const configs = plugin['configs'];
  const entries = isRecord(configs) ? configs[MIGRATE_PRESET] : undefined;
  if (!Array.isArray(entries)) return [];
  const names: string[] = [];
  for (const entry of entries as readonly unknown[]) {
    const rules = isRecord(entry) ? entry['rules'] : undefined;
    if (!isRecord(rules)) continue;
    for (const [id, level] of Object.entries(rules)) {
      if (level !== 'off') names.push(id.slice(id.lastIndexOf('/') + 1));
    }
  }
  return names;
}

function toRelative(cwd: string, absolute: string): string {
  return relative(cwd, absolute).split(sep).join('/');
}

function sourceRules(plugin: ESLint.Plugin): Linter.RulesRecord {
  const available = Object.keys(plugin.rules ?? {});
  const fromPreset = presetRuleNames({ ...plugin });
  const wanted = (fromPreset.length > 0 ? fromPreset : CK_SOURCE_RULES).filter(
    (name) => !name.startsWith(CODEMOD_PREFIX),
  );
  const rules: Linter.RulesRecord = {};
  for (const name of wanted) {
    if (available.includes(name)) rules[`${NAMESPACE}/${name}`] = 'error';
  }
  return rules;
}

/** A parse or project-service failure: a warning when the file is outside the tsconfig, else a finding. */
function fatalEntry(
  file: string,
  message: Linter.LintMessage,
): { readonly warning: boolean; readonly entry: CheckFinding } {
  const outside = /not found by the project service/i.test(message.message);
  return {
    warning: outside,
    entry: {
      rule: 'CK-01',
      file,
      line: message.line,
      message: outside
        ? 'Not covered by the tsconfig, so it was not analysed; add it to `include` so the check can read it.'
        : `Could not be analysed: ${message.message}`,
    },
  };
}

function ruleFinding(file: string, message: Linter.LintMessage, ruleId: string): CheckFinding {
  const name = ruleId.startsWith(`${NAMESPACE}/`) ? ruleId.slice(NAMESPACE.length + 1) : ruleId;
  return { rule: `${FINDING_PREFIX}${name}`, file, line: message.line, message: message.message };
}

/** One ESLint instance with the rules the check runs; `fix` only computes the fixed text, it never writes. */
async function sourceLinter(cwd: string, fix: boolean): Promise<ESLint> {
  const plugin = await loadDefaultPlugin();
  const rules = sourceRules(plugin);
  return new ESLint({
    cwd,
    overrideConfigFile: true,
    fix,
    overrideConfig: [
      { ignores: [...IGNORED] },
      {
        files: [SOURCE_GLOB],
        plugins: { [NAMESPACE]: plugin },
        rules,
        languageOptions: {
          parser,
          parserOptions: { projectService: true, tsconfigRootDir: cwd },
        },
      },
    ],
  });
}

/** A lint fix and the text it was computed from. */
export interface LintFix {
  readonly base: string;
  readonly text: string;
}

/** The lint fixes of every source file below `cwd`, by relative path; each is computed from one read of the file. */
export async function lintFixes(cwd: string, ports: Ports): Promise<ReadonlyMap<string, LintFix>> {
  const eslint = await sourceLinter(cwd, true);
  const results = await eslint.lintFiles([resolve(cwd)]);
  const candidates = results
    .filter((result) => result.output !== undefined)
    .map((result) => result.filePath)
    .sort();
  const fixes = new Map<string, LintFix>();
  for (const filePath of candidates) {
    if (!(await ports.fs.exists(filePath))) continue;
    const base = await ports.fs.readText(filePath);
    const [result] = await eslint.lintText(base, { filePath });
    const text = result?.output;
    if (text !== undefined && text !== base) fixes.set(toRelative(cwd, filePath), { base, text });
  }
  return fixes;
}

/** Runs the migrate-from-effect rules (no fix) over every source file below `cwd`. */
export async function lintSources(cwd: string): Promise<LintOutcome> {
  const eslint = await sourceLinter(cwd, false);
  const results = await eslint.lintFiles([resolve(cwd)]);
  const findings: CheckFinding[] = [];
  const warnings: CheckFinding[] = [];
  const withEffect = new Set<string>();
  for (const result of results) {
    const file = toRelative(cwd, result.filePath);
    for (const message of result.messages) {
      if (message.fatal === true) {
        const { warning, entry } = fatalEntry(file, message);
        (warning ? warnings : findings).push(entry);
        continue;
      }
      if (message.ruleId === null) continue;
      withEffect.add(file);
      findings.push(ruleFinding(file, message, message.ruleId));
    }
  }
  return { findings, warnings, files: results.length, filesWithEffect: withEffect.size };
}
