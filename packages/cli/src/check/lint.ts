import { relative, resolve, sep } from 'node:path';
import { ESLint } from 'eslint';
import type { Linter, Rule } from 'eslint';
import { parser } from 'typescript-eslint';
import { loadDefaultPlugin } from '../codemod.ts';
import type { Ports } from '../ports.ts';
import type { CheckFinding, CheckPreset } from '../types.ts';
import { detectPresets, mergedLevels } from './presets.ts';

const NAMESPACE = 'be';

const COUNTER_NAMESPACE = 'be-check';

const COUNTER_RULE = 'count-disables';

const DISABLE_DIRECTIVE: RegExp = Object.freeze(
  /^(?:eslint|oxlint|rslint)-disable(?:-next-line|-line)?(?=\s|$)/,
);

export const FINDING_PREFIX = '@better-effect/';

export const CK_SOURCE_RULES: readonly string[] = Object.freeze([
  'no-effect-import',
  'no-generator-ops',
  'no-pipe-chains',
  'no-effect-data-shape',
  'no-duration-string',
]);

const CODEMOD_PREFIX = 'migrate-';

const SOURCE_GLOB = '**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}';

const IGNORED: readonly string[] = Object.freeze([
  '**/dist/**',
  '**/out-tsc/**',
  '**/coverage/**',
  '**/*.d.ts',
  '**/*.be-probe.ts',
]);

export interface LintOutcome {
  readonly findings: readonly CheckFinding[];
  readonly warnings: readonly CheckFinding[];
  readonly files: number;
  readonly filesWithEffect: number;
  readonly disables: number;
}

interface DisableTally {
  count: number;
}

function toRelative(cwd: string, absolute: string): string {
  return relative(cwd, absolute).split(sep).join('/');
}

function sourceRules(plugin: ESLint.Plugin, presets: readonly CheckPreset[]): Linter.RulesRecord {
  const available = Object.keys(plugin.rules ?? {});
  const fromPreset = [...mergedLevels({ ...plugin }, presets)]
    .filter(([, level]) => level !== 'off')
    .map(([name]) => name);
  const wanted = (fromPreset.length > 0 ? fromPreset : CK_SOURCE_RULES).filter(
    (name) => !name.startsWith(CODEMOD_PREFIX),
  );
  const rules: Linter.RulesRecord = {};
  for (const name of wanted) {
    if (available.includes(name)) rules[`${NAMESPACE}/${name}`] = 'error';
  }
  return rules;
}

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

function disableCounter(tally: DisableTally): ESLint.Plugin {
  const rule: Rule.RuleModule = {
    meta: { type: 'problem', schema: [] },
    create: (context) => ({
      Program(): void {
        for (const comment of context.sourceCode.getAllComments()) {
          if (DISABLE_DIRECTIVE.test(comment.value.trim())) tally.count += 1;
        }
      },
    }),
  };
  return { rules: { [COUNTER_RULE]: rule } };
}

async function sourceLinter(
  cwd: string,
  fix: boolean,
  scoped: boolean,
  presets: readonly CheckPreset[],
  tally?: DisableTally,
): Promise<ESLint> {
  const plugin = await loadDefaultPlugin();
  const rules = sourceRules(plugin, presets);
  const counted: Linter.RulesRecord =
    tally === undefined ? {} : { [`${COUNTER_NAMESPACE}/${COUNTER_RULE}`]: 'error' };
  return new ESLint({
    cwd,
    overrideConfigFile: true,
    fix,
    errorOnUnmatchedPattern: !scoped,
    overrideConfig: [
      { ignores: [...IGNORED] },
      {
        files: [SOURCE_GLOB],
        plugins: {
          [NAMESPACE]: plugin,
          ...(tally === undefined ? {} : { [COUNTER_NAMESPACE]: disableCounter(tally) }),
        },
        rules: { ...rules, ...counted },
        languageOptions: {
          parser,
          parserOptions: { projectService: true, tsconfigRootDir: cwd },
        },
      },
    ],
  });
}

export interface LintFix {
  readonly base: string;
  readonly text: string;
}

function readingOnce(ports: Ports): Ports {
  const texts = new Map<string, string>();
  return {
    ...ports,
    fs: {
      ...ports.fs,
      readText: async (path) => {
        const known = texts.get(path);
        if (known !== undefined) return known;
        const text = await ports.fs.readText(path);
        texts.set(path, text);
        return text;
      },
    },
  };
}

export async function lintFixes(
  cwd: string,
  uncached: Ports,
  scope: readonly string[],
): Promise<ReadonlyMap<string, LintFix>> {
  const ports = readingOnce(uncached);
  const { presets } = await detectPresets(cwd, ports, scope);
  const eslint = await sourceLinter(cwd, true, scope.length > 0, presets);
  const inputs = scope.length === 0 ? [resolve(cwd)] : scope.map((entry) => resolve(cwd, entry));
  const results = await eslint.lintFiles(inputs);
  const candidates = results
    .filter((result) => result.output !== undefined)
    .map((result) => result.filePath)
    .toSorted();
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

export async function lintSources(
  cwd: string,
  presets: readonly CheckPreset[],
): Promise<LintOutcome> {
  const tally: DisableTally = { count: 0 };
  const eslint = await sourceLinter(cwd, false, false, presets, tally);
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
  return {
    findings,
    warnings,
    files: results.length,
    filesWithEffect: withEffect.size,
    disables: tally.count,
  };
}
