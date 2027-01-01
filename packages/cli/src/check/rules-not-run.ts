import { causeOf, op, panic, settle, settleSync } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { errorMessage, isArray, isRecord } from '@better-effect/kernel/guards';
import { ESLint } from 'eslint';
import { join, relative, resolve, sep } from 'node:path';
import type { Ports } from '../ports.ts';
import { listLintableFiles } from '../project.ts';
import type { CheckPreset } from '../types.ts';
import type { LintSource } from './configs.ts';
import { isInScope } from './fix-agent-scope.ts';
import { lintedRules } from './lint.ts';

const OXLINT_CONFIG = '.oxlintrc.json';
const TYPESCRIPT_PREFIX = 'typescript/';
const ESLINT_PREFIX = 'eslint/';
const ON_LEVELS: readonly unknown[] = Object.freeze([1, 2, 'warn', 'error', 'deny']);
const OFF_LEVELS: readonly unknown[] = Object.freeze([0, 'allow', 'off']);

interface ConfigRules {
  readonly configs: readonly string[];
  readonly warnings: readonly string[];
  readonly ids: readonly string[];
}

function rulesOn(holder: unknown): readonly string[] {
  const rules = isRecord(holder) ? holder['rules'] : undefined;
  if (!isRecord(rules)) return [];
  return Object.entries(rules)
    .filter(([, entry]) => ON_LEVELS.includes(isArray(entry) ? entry[0] : entry))
    .map(([id]) => id);
}

function eslintIdOf(id: string): string {
  if (id.startsWith(TYPESCRIPT_PREFIX)) {
    return `@typescript-eslint/${id.slice(TYPESCRIPT_PREFIX.length)}`;
  }
  return id.startsWith(ESLINT_PREFIX) ? id.slice(ESLINT_PREFIX.length) : id;
}

const eslintRules = (cwd: string, ports: Ports, scope: readonly string[]) =>
  op('eslintRules')(async (ctx): Promise<ConfigRules> => {
    const listed = await ctx.use(listLintableFiles(cwd, ports));
    const eslint = new ESLint({ cwd });
    const configs = new Set<string>();
    const ids = new Set<string>();
    for (const file of listed.filter((entry) => isInScope(entry, scope))) {
      const path = resolve(cwd, file);
      const config = await eslint.findConfigFile(path);
      if (config === undefined) continue;
      configs.add(relative(cwd, config).split(sep).join('/'));
      const calculated: unknown = await eslint.calculateConfigForFile(path);
      for (const id of rulesOn(calculated)) ids.add(id);
    }
    return { configs: [...configs].toSorted(), ids: [...ids], warnings: [] };
  });

function incompleteKeys(parsed: Readonly<Record<string, unknown>>): readonly string[] {
  const keys: string[] = [];
  if (Object.hasOwn(parsed, 'extends')) keys.push('extends');
  const categories = parsed['categories'];
  if (
    !isRecord(categories) ||
    !Object.hasOwn(categories, 'correctness') ||
    Object.values(categories).some((level) => !OFF_LEVELS.includes(level))
  ) {
    keys.push('categories');
  }
  return keys;
}

function oxlintWarnings(parsed: unknown): readonly string[] {
  if (!isRecord(parsed))
    return ['warning: check could not read .oxlintrc.json: expected an object'];
  const keys = incompleteKeys(parsed);
  if (keys.length === 0) return [];
  return [
    `warning: check does not expand ${keys.join(' or ')} in .oxlintrc.json. The list of rules it did not run may be incomplete.`,
  ];
}

const oxlintRules = (cwd: string, ports: Ports) =>
  op('oxlintRules')(async (): Promise<ConfigRules> => {
    const path = join(cwd, OXLINT_CONFIG);
    const fs = ports.fs;
    if (!(await fs.exists(path))) return { configs: [], ids: [], warnings: [] };
    const parsed: unknown = JSON.parse(await fs.readText(path));
    const overrides = isRecord(parsed) ? parsed['overrides'] : undefined;
    const holders = [parsed, ...(isArray(overrides) ? overrides : [])];
    return {
      configs: [OXLINT_CONFIG],
      ids: holders.flatMap(rulesOn).map(eslintIdOf),
      warnings: oxlintWarnings(parsed),
    };
  });

function failureOf(config: string, cause: unknown): ConfigRules {
  const formatted = settleSync(() => {
    const message: unknown = errorMessage(cause);
    return typeof message === 'string' ? message.replaceAll(/[\r\n]+/g, ' ').trim() : '';
  });
  const detail =
    formatted.kind === 'ok' && formatted.value !== '' ? formatted.value : 'unknown error';
  return {
    configs: [],
    ids: [],
    warnings: [`warning: check could not read ${config}: ${detail}`],
  };
}

function displayed(text: string): string {
  return text.replaceAll('\r', '\\r').replaceAll('\n', '\\n');
}

const readRules = (
  source: LintSource,
  read: Op<ConfigRules>,
  failures: ReadonlyMap<LintSource, unknown> | undefined,
) =>
  op('readRules')(async (ctx): Promise<ConfigRules> => {
    const config = source === 'eslint' ? 'the ESLint config' : OXLINT_CONFIG;
    if (failures?.has(source) === true) return failureOf(config, failures.get(source));
    const result = await ctx.use(settle(read));
    if (result.kind === 'aborted') return panic(result.reason);
    return result.kind === 'ok' ? result.value : failureOf(config, causeOf(result));
  });

export const rulesNotRunLines = (
  cwd: string,
  ports: Ports,
  scope: readonly string[],
  presets: readonly CheckPreset[],
  failures?: ReadonlyMap<LintSource, unknown>,
): Op<readonly string[]> =>
  op('rulesNotRunLines')(async (ctx): Promise<readonly string[]> => {
    const found = [
      await ctx.use(readRules('eslint', eslintRules(cwd, ports, scope), failures)),
      await ctx.use(readRules('oxlint', oxlintRules(cwd, ports), failures)),
    ];
    const warnings = found.flatMap((entry) => entry.warnings);
    const linted = await lintedRules(presets);
    const ids = [...new Set(found.flatMap((entry) => entry.ids))]
      .filter((id) => !linted.has(id))
      .toSorted();
    if (ids.length === 0) return warnings;
    const configs = found
      .flatMap((entry) => entry.configs)
      .map(displayed)
      .join(', ');
    return [
      ...warnings,
      `rules of ${configs} that check did not run (${String(ids.length)}): ${ids.map(displayed).join(', ')}`,
    ];
  });
