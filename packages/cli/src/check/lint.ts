import { resolve } from 'node:path';
import { op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import { parser } from 'typescript-eslint';
import { toRelative } from '../codemod-rules.ts';
import { loadDefaultPlugin } from '../codemod.ts';
import type { Ports } from '../ports.ts';
import type { CheckFinding, CheckPreset } from '../types.ts';
import { detectPresets, mergedLevels, mergedOptions } from './presets.ts';
import type { PresetLevel } from './presets.ts';
import { isArray, isRecord } from '@better-effect/kernel/guards';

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

function levelsToRun(
  plugin: ESLint.Plugin,
  presets: readonly CheckPreset[],
): ReadonlyMap<string, PresetLevel> {
  const available = Object.keys(plugin.rules ?? {});
  const enabled = [...mergedLevels({ ...plugin }, presets)].filter(([, level]) => level !== 'off');
  const fallback = CK_SOURCE_RULES.map((name): [string, PresetLevel] => [name, 'error']);
  const wanted = (enabled.length > 0 ? enabled : fallback).filter(
    ([name]) => !name.startsWith(CODEMOD_PREFIX) && available.includes(name),
  );
  return new Map(wanted.map(([name, level]) => [`${FINDING_PREFIX}${name}`, level]));
}

function sourceRules(
  plugin: ESLint.Plugin,
  presets: readonly CheckPreset[],
  airlockFolder?: string,
): Linter.RulesRecord {
  const options = mergedOptions({ ...plugin }, presets);
  const rules: Linter.RulesRecord = {};
  for (const [id, level] of levelsToRun(plugin, presets)) {
    const name = id.slice(FINDING_PREFIX.length);
    const configured = options.get(name) ?? [];
    const args =
      name === 'airlock-at-edges' && airlockFolder !== undefined
        ? (() => {
            const first = configured[0];
            const prior =
              isRecord(first) && isArray(first['airlockDirs'])
                ? first['airlockDirs'].filter((item): item is string => typeof item === 'string')
                : [];
            return [
              { ...(isRecord(first) ? first : {}), airlockDirs: [...prior, airlockFolder] },
              ...configured.slice(1),
            ];
          })()
        : configured;
    rules[id] = [level, ...args];
  }
  return rules;
}

export async function lintedRules(presets: readonly CheckPreset[]): Promise<ReadonlySet<string>> {
  const plugin = await loadDefaultPlugin();
  return new Set(levelsToRun(plugin, presets).keys());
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
  return { rule: ruleId, file, line: message.line, message: message.message };
}

async function sourceLinter(
  cwd: string,
  fix: boolean,
  scoped: boolean,
  presets: readonly CheckPreset[],
  airlockFolder?: string,
): Promise<ESLint> {
  const plugin = await loadDefaultPlugin();
  const rules = sourceRules(plugin, presets, airlockFolder);
  return new ESLint({
    cwd,
    overrideConfigFile: true,
    fix,
    errorOnUnmatchedPattern: !scoped,
    overrideConfig: [
      { ignores: [...IGNORED] },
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

export const lintFixes = (
  cwd: string,
  uncached: Ports,
  scope: readonly string[],
): Op<ReadonlyMap<string, LintFix>> =>
  op('lintFixes')(async (ctx): Promise<ReadonlyMap<string, LintFix>> => {
    const ports = readingOnce(uncached);
    const { presets } = await ctx.use(detectPresets(cwd, ports, scope));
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
  });

export async function lintSources(
  cwd: string,
  presets: readonly CheckPreset[],
  airlockFolder?: string,
): Promise<LintOutcome> {
  const eslint = await sourceLinter(cwd, false, false, presets, airlockFolder);
  const levels = levelsToRun(await loadDefaultPlugin(), presets);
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
      const { ruleId } = message;
      if (ruleId === null) continue;
      const level = levels.get(ruleId);
      if (level === undefined) continue;
      if (level === 'warn') {
        warnings.push(ruleFinding(file, message, ruleId));
        continue;
      }
      withEffect.add(file);
      findings.push(ruleFinding(file, message, ruleId));
    }
  }
  return { findings, warnings, files: results.length, filesWithEffect: withEffect.size };
}
