import { resolve } from 'node:path';
import { causeOf, op, panic, settle } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import { parser } from 'typescript-eslint';
import { toRelative } from '../codemod-rules.ts';
import { loadDefaultPlugin } from '../codemod.ts';
import { ROOT_AIRLOCKS } from '../init/placement.ts';
import type { Ports } from '../ports.ts';
import type { CheckFinding, CheckPreset } from '../types.ts';
import { TEST_PATH } from '../polish/fence.ts';
import { POLISH_PRESET, detectPresets, mergedLevels, mergedOptions } from './presets.ts';
import { unreadableLinkOf } from './unreadable-links.ts';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import { NAME_LENGTH_RULE } from '@better-effect/lint/internal';

const NAMESPACE = '@better-effect';

export const FINDING_PREFIX = `${NAMESPACE}/`;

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
}

export interface LintLibrary {
  readonly folder: string;
  readonly moduleFolder: string;
}

const EDGE_MODULES: readonly string[] = Object.freeze(['lambda', 'workers', 'main']);

function edgesIn(moduleFolder: string): readonly string[] {
  return EDGE_MODULES.map((module) => `${moduleFolder}/${module}`);
}

function textsIn(value: unknown): readonly string[] | undefined {
  return isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : undefined;
}

function libraryOptions(
  name: string,
  configured: readonly unknown[],
  library: LintLibrary | undefined,
): readonly unknown[] {
  if (library === undefined) return configured;
  const given = configured[0];
  const first: Readonly<Record<string, unknown>> = isRecord(given) ? given : {};
  const rest = configured.slice(1);
  if (name === 'airlock-at-edges' || name === 'fallible-returns-result') {
    const airlockDirs = [...(textsIn(first['airlockDirs']) ?? []), library.folder];
    return [{ ...first, airlockDirs }, ...rest];
  }
  if (name === 'bound-hard-deadlines') {
    const prior = textsIn(first['edgeFiles']) ?? edgesIn(ROOT_AIRLOCKS.moduleFolder);
    return [{ ...first, edgeFiles: [...prior, ...edgesIn(library.moduleFolder)] }, ...rest];
  }
  return configured;
}

function sourceRules(
  plugin: ESLint.Plugin,
  presets: readonly CheckPreset[],
  library?: LintLibrary,
): Linter.RulesRecord {
  const available = Object.keys(plugin.rules ?? {});
  const fromPreset = [...mergedLevels({ ...plugin }, presets)]
    .filter(([, level]) => level !== 'off')
    .map(([name]) => name);
  const wanted = (fromPreset.length > 0 ? fromPreset : CK_SOURCE_RULES).filter(
    (name) => !name.startsWith(CODEMOD_PREFIX),
  );
  const options = mergedOptions({ ...plugin }, presets);
  const rules: Linter.RulesRecord = {};
  for (const name of wanted) {
    if (!available.includes(name)) continue;
    const args = libraryOptions(name, options.get(name) ?? [], library);
    rules[`${NAMESPACE}/${name}`] = ['error', ...args];
  }
  if (presets.includes(POLISH_PRESET)) {
    rules[NAME_LENGTH_RULE.id] = ['error', ...NAME_LENGTH_RULE.options];
  }
  return rules;
}

export async function lintedRules(presets: readonly CheckPreset[]): Promise<ReadonlySet<string>> {
  const plugin = await loadDefaultPlugin();
  return new Set(Object.keys(sourceRules(plugin, presets)));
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
  const fix = ruleId === NAME_LENGTH_RULE.id ? ` Fix: ${NAME_LENGTH_RULE.note}` : '';
  return { rule: ruleId, file, line: message.line, message: `${message.message}${fix}` };
}

interface LinterSetup {
  readonly cwd: string;
  readonly fix: boolean;
  readonly scoped: boolean;
  readonly presets: readonly CheckPreset[];
  readonly library?: LintLibrary | undefined;
}

function literalPattern(file: string): string {
  return file.replaceAll(/[!#()*+?@[\\\]{|}]/gu, String.raw`\$&`);
}

async function sourceLinter(
  { cwd, fix, scoped, presets, library }: LinterSetup,
  links: readonly CheckFinding[],
): Promise<ESLint> {
  const plugin = await loadDefaultPlugin();
  const rules = sourceRules(plugin, presets, library);
  return new ESLint({
    cwd,
    overrideConfigFile: true,
    fix,
    errorOnUnmatchedPattern: !scoped && links.length === 0,
    overrideConfig: [
      { ignores: [...IGNORED, ...links.map(({ file }) => literalPattern(file))] },
      { linterOptions: { reportUnusedDisableDirectives: 'off' } },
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

interface ReadableLint {
  readonly eslint: ESLint;
  readonly results: readonly ESLint.LintResult[];
  readonly links: readonly CheckFinding[];
}

const lintReadable = (
  setup: LinterSetup,
  ports: Ports,
  inputs: readonly string[],
): Op<ReadableLint> =>
  op('lintReadable')(async (ctx): Promise<ReadableLint> => {
    const links: CheckFinding[] = [];
    for (;;) {
      const eslint = await sourceLinter(setup, links);
      const linted = await ctx.use(
        settle(op('lintFiles')(async () => eslint.lintFiles([...inputs]))),
      );
      if (linted.kind === 'aborted') return panic(linted.reason);
      if (linted.kind === 'ok') return { eslint, results: linted.value, links };
      const cause = causeOf(linted);
      const link = await unreadableLinkOf(setup.cwd, ports, cause);
      if (link === undefined || links.some(({ file }) => file === link.file)) return panic(cause);
      links.push(link);
    }
  });

export const lintFixes = (
  cwd: string,
  uncached: Ports,
  scope: readonly string[],
): Op<ReadonlyMap<string, LintFix>> =>
  op('lintFixes')(async (ctx): Promise<ReadonlyMap<string, LintFix>> => {
    const ports = readingOnce(uncached);
    const { presets } = await ctx.use(detectPresets(cwd, ports, scope));
    const inputs = scope.length === 0 ? [resolve(cwd)] : scope.map((entry) => resolve(cwd, entry));
    const setup: LinterSetup = { cwd, fix: true, scoped: scope.length > 0, presets };
    const { eslint, results } = await ctx.use(lintReadable(setup, ports, inputs));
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
  });

async function lintOutcomeOf(
  cwd: string,
  presets: readonly CheckPreset[],
  { results, links }: ReadableLint,
): Promise<LintOutcome> {
  const linted = await lintedRules(presets);
  const findings: CheckFinding[] = [...links];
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
      if (message.ruleId === null || !linted.has(message.ruleId)) continue;
      if (message.ruleId === NAME_LENGTH_RULE.id && TEST_PATH.test(file)) continue;
      withEffect.add(file);
      findings.push(ruleFinding(file, message, message.ruleId));
    }
  }
  return { findings, warnings, files: results.length, filesWithEffect: withEffect.size };
}

export const lintSources = (
  cwd: string,
  ports: Ports,
  presets: readonly CheckPreset[],
  library?: LintLibrary,
): Op<LintOutcome> =>
  op('lintSources')(async (ctx): Promise<LintOutcome> => {
    const setup: LinterSetup = { cwd, fix: false, scoped: false, presets, library };
    const linted = await ctx.use(lintReadable(setup, ports, [resolve(cwd)]));
    return lintOutcomeOf(cwd, presets, linted);
  });
