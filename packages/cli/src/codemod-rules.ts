import { relative, resolve, sep } from 'node:path';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import { parser } from 'typescript-eslint';
import { op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { attempt } from './airlocks/attempt.ts';
import {
  scanClockRuntimeFactories,
  scanFactoryMapImports,
  scanGenOpImports,
  scanImporters,
  scanMemoReads,
  scanOpImports,
  scanPlainDepsImports,
  scanServiceImports,
} from './compose/importers.ts';
import type { Ports } from './ports.ts';
import type { SiteDraft } from './types.ts';
import { isRecordOrArray } from '@better-effect/kernel/guards';

export const DEFAULT_MAX_PASSES = 10;

const PLUGIN_NAMESPACE = 'be';

const MIGRATE_PREFIX = 'migrate-';

export type FileHintOptions = Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>;

const SERVICES_RULE = 'migrate-services';
const TIME_RULE = 'migrate-time';

const RUN_RULE = 'migrate-run';
const CACHE_RULE = 'migrate-cache';
const GEN_RULE = 'migrate-gen';

export function hintRuleOptions(
  sources: ReadonlyMap<string, string>,
): ReadonlyMap<string, FileHintOptions> {
  const options = new Map<string, Record<string, Readonly<Record<string, readonly string[]>>>>();
  const entry = (file: string): Record<string, Readonly<Record<string, readonly string[]>>> => {
    const found = options.get(file) ?? {};
    options.set(file, found);
    return found;
  };
  for (const [file, hints] of scanImporters(sources)) {
    if (hints.providedDepsExports.length > 0) {
      entry(file)[SERVICES_RULE] = {
        providedDepsExports: hints.providedDepsExports,
      };
    }
  }
  for (const [file, plainDepsImports] of scanPlainDepsImports(sources)) {
    entry(file)[SERVICES_RULE] = {
      ...entry(file)[SERVICES_RULE],
      plainDepsImports,
    };
  }
  for (const [file, found] of scanServiceImports(sources)) {
    entry(file)[SERVICES_RULE] = {
      ...entry(file)[SERVICES_RULE],
      ...(found.staticLayerImports.length > 0
        ? { staticLayerImports: found.staticLayerImports }
        : {}),
      serviceImports: found.serviceImports,
    };
  }
  const clockRuntime = scanClockRuntimeFactories(sources);
  for (const [file, names] of clockRuntime.exports) {
    entry(file)[SERVICES_RULE] = {
      ...entry(file)[SERVICES_RULE],
      clockRuntimeExports: names,
    };
  }
  for (const [file, names] of clockRuntime.imports) {
    entry(file)[TIME_RULE] = { runtimeFactoryImports: names };
  }
  for (const [file, names] of scanMemoReads(sources)) {
    if (names.length > 0) {
      entry(file)[CACHE_RULE] = { memoExports: names };
      entry(file)[GEN_RULE] = { memoExports: names };
    }
  }
  return new Map(
    [...options.keys()].toSorted(byFile).map((file) => [file, options.get(file) ?? {}]),
  );
}

function byFile(a: string, b: string): number {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

function withGenOpImports(
  cwd: string,
  listed: readonly string[],
  found: ReadonlyMap<string, Record<string, readonly string[]>>,
  readable: ReadonlyMap<string, readonly string[]>,
  base: ReadonlyMap<string, FileHintOptions>,
): ReadonlyMap<string, FileHintOptions> {
  const entries = new Map<string, FileHintOptions>();
  for (const absolute of listed) {
    const file = toRelative(cwd, absolute);
    const run = found.get(file);
    entries.set(file, {
      ...(run === undefined ? {} : { [RUN_RULE]: run }),
      [GEN_RULE]: {
        ...base.get(file)?.[GEN_RULE],
        opImports: readable.get(absolute) ?? [],
      },
    });
  }
  return entries;
}

const readListedTexts = (cwd: string, files: readonly string[], ports: Ports) =>
  op('readListedTexts')(async (): Promise<Map<string, string>> => {
    const texts = new Map<string, string>();
    for (const file of files) {
      const absolute = resolve(cwd, file);
      const read = await attempt(async () => ports.fs.readText(absolute));
      if (read.kind === 'ok') texts.set(absolute.split(sep).join('/'), read.value);
    }
    return texts;
  });

export const readFactoryHints = (
  cwd: string,
  files: readonly string[],
  ports: Ports,
  base: ReadonlyMap<string, FileHintOptions> = new Map(),
): Op<ReadonlyMap<string, FileHintOptions>> =>
  op('readFactoryHints')(async (ctx): Promise<ReadonlyMap<string, FileHintOptions>> => {
    const texts = await ctx.use(readListedTexts(cwd, files, ports));
    const found = new Map<string, Record<string, readonly string[]>>();
    const add = (absolute: string, key: string, names: readonly string[]): void => {
      const file = toRelative(cwd, absolute);
      found.set(file, { ...found.get(file), [key]: names });
    };
    for (const [absolute, names] of scanFactoryMapImports(texts))
      add(absolute, 'factoryMapImports', names);
    const ops = scanOpImports(texts);
    const genOps = scanGenOpImports(texts);
    for (const [absolute, names] of ops) add(absolute, 'opImports', names);
    return withGenOpImports(cwd, [...texts.keys()], found, genOps, base);
  });

export interface CodemodWriteError {
  readonly file: string;
  readonly message: string;
}

export function isPlugin(value: unknown): value is ESLint.Plugin {
  return isRecordOrArray(value) && isRecordOrArray(value['rules']);
}

const EFFECT_SPECIFIER = Object.freeze(/['"](?:effect|effect\/[^'"]*|@effect\/[^'"]*)['"]/u);

export const usesEffect = (path: string, ports: Ports): Op<boolean> =>
  op('usesEffect')(async (): Promise<boolean> => {
    const read = await attempt(async () => ports.fs.readText(path));
    return read.kind === 'ok' && EFFECT_SPECIFIER.test(read.value);
  });

export function toRelative(cwd: string, absolute: string): string {
  return relative(cwd, absolute).split(sep).join('/');
}

export function quotedToken(message: string): string | undefined {
  return /`([^`]+)`/.exec(message)?.[1];
}

export function offsetOf(text: string, line: number, column: number): number {
  let offset = 0;
  for (let current = 1; current < line; current += 1) {
    const next = text.indexOf('\n', offset);
    if (next < 0) return text.length;
    offset = next + 1;
  }
  return offset + column - 1;
}

const LEADING_MEMBER = Object.freeze(/^([A-Za-z_$][\w$]*)\.([A-Za-z_$][\w$]*)/);

function keyFromSource(
  text: string,
  message: Linter.LintMessage,
  known: ReadonlyMap<string, unknown>,
): string | undefined {
  const start = offsetOf(text, message.line, message.column);
  const match = LEADING_MEMBER.exec(text.slice(start, start + 120));
  const key = match === null ? undefined : `${match[1] ?? ''}.${match[2] ?? ''}`;
  return key !== undefined && known.has(key) ? key : undefined;
}

export interface KeyChannel {
  readonly rows: ReadonlyMap<string, unknown>;
  readonly messageKeys: ReadonlyMap<string, string>;
  readonly messageKeyWins: ReadonlySet<string>;
}

export function siteKey(
  text: string,
  message: Linter.LintMessage,
  channel: KeyChannel,
): string | undefined {
  const id = `${ruleName(message.ruleId ?? '')}/${message.messageId ?? ''}`;
  const viaMessage = channel.messageKeys.get(id);
  const messageRow =
    viaMessage !== undefined && channel.rows.has(viaMessage) ? viaMessage : undefined;
  if (messageRow !== undefined && channel.messageKeyWins.has(id)) return messageRow;
  return keyFromSource(text, message, channel.rows) ?? messageRow;
}

function ruleName(ruleId: string): string {
  const prefix = `${PLUGIN_NAMESPACE}/`;
  return ruleId.startsWith(prefix) ? ruleId.slice(prefix.length) : ruleId;
}

export function draftOf(file: string, message: Linter.LintMessage, key?: string): SiteDraft {
  return {
    rule: ruleName(message.ruleId ?? ''),
    messageId: message.messageId ?? '',
    file,
    line: message.line,
    column: message.column,
    key,
    message: message.message,
  };
}

const DEFAULT_RULE_OPTIONS: Readonly<Record<string, Readonly<Record<string, unknown>>>> =
  Object.freeze({
    'migrate-tagged-error': Object.freeze({ closeTagSwitch: true }),
  });

function optionsFor(name: string, hint: unknown): unknown {
  const defaults = DEFAULT_RULE_OPTIONS[name];
  if (defaults === undefined) return hint;
  if (hint === undefined) return defaults;
  return typeof hint === 'object' && hint !== null && !Array.isArray(hint)
    ? { ...defaults, ...hint }
    : hint;
}

export function buildRules(
  plugin: ESLint.Plugin,
  ruleOptions: Readonly<Record<string, unknown>>,
): Linter.RulesRecord {
  const rules: Linter.RulesRecord = {};
  for (const name of Object.keys(plugin.rules ?? {})) {
    if (!name.startsWith(MIGRATE_PREFIX)) continue;
    const options = optionsFor(name, ruleOptions[name]);
    rules[`${PLUGIN_NAMESPACE}/${name}`] = options === undefined ? 'error' : ['error', options];
  }
  return rules;
}

function literalGlob(file: string): string {
  return file.replaceAll(/[\\*?[\]{}()!+@]/gu, (char) => `\\${char}`);
}

export function hintEntries(
  hints: ReadonlyMap<string, FileHintOptions>,
  ruleOptions: Readonly<Record<string, unknown>>,
  rules: Linter.RulesRecord,
): Linter.Config[] {
  return [...hints].flatMap(([file, byRule]) => {
    const fileRules: Linter.RulesRecord = {};
    for (const [rule, hint] of Object.entries(byRule)) {
      const id = `${PLUGIN_NAMESPACE}/${rule}`;
      if (rules[id] === undefined) continue;
      const base = ruleOptions[rule];
      fileRules[id] = ['error', isRecordOrArray(base) ? { ...base, ...hint } : hint];
    }
    return Object.keys(fileRules).length === 0
      ? []
      : [{ files: [literalGlob(file)], rules: fileRules }];
  });
}

export function createEslint(
  cwd: string,
  plugin: ESLint.Plugin,
  rules: Linter.RulesRecord,
  fix: boolean,
  perFile: readonly Linter.Config[] = [],
): ESLint {
  return new ESLint({
    cwd,
    overrideConfigFile: true,
    ignore: false,
    fix,
    overrideConfig: [
      {
        files: ['**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}'],
        plugins: { [PLUGIN_NAMESPACE]: plugin },
        rules,
        languageOptions: {
          parser,
          parserOptions: { projectService: true, tsconfigRootDir: cwd },
        },
      },
      ...perFile,
    ],
  });
}

export const readHints = (
  cwd: string,
  files: readonly string[],
  ports: Ports,
): Op<ReadonlyMap<string, FileHintOptions>> =>
  op('readHints')(async (ctx): Promise<ReadonlyMap<string, FileHintOptions>> => {
    const texts = await ctx.use(readListedTexts(cwd, files, ports));
    const hints = new Map<string, FileHintOptions>();
    for (const [absolute, options] of hintRuleOptions(texts)) {
      hints.set(toRelative(cwd, absolute), options);
    }
    return hints;
  });

export { isRecordOrArray as isRecord } from '@better-effect/kernel/guards';
