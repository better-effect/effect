import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';

export type HostName = 'eslint' | 'rslint' | 'oxlint';

export type EffectiveRules = Readonly<Record<string, unknown>>;

export interface Fingerprint {
  readonly count: number;
  readonly digest: string;
}

export interface ConfigBlock {
  readonly files?: readonly string[];
  readonly rules?: Readonly<Record<string, unknown>>;
}

export const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');
export const HOST_NAMES: readonly HostName[] = ['eslint', 'rslint', 'oxlint'];

const DIGEST_LENGTH = 16;
const OFF = 'off';
const OXLINT_CONFIG = '.oxlintrc.json';
const CATEGORY_PREFIX = 'category:';
const LEVELS: ReadonlyMap<unknown, string> = new Map<unknown, string>([
  [0, OFF],
  [1, 'warn'],
  [2, 'error'],
  [OFF, OFF],
  ['allow', OFF],
  ['warn', 'warn'],
  ['error', 'error'],
  ['deny', 'error'],
]);

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const asList = (value: unknown): readonly unknown[] => {
  if (!Array.isArray(value)) {
    return [];
  }
  const list: readonly unknown[] = value;
  return list;
};

const stringsOf = (value: unknown): readonly string[] =>
  asList(value).filter((entry) => typeof entry === 'string');

export function normalizeEntry(entry: unknown): unknown {
  const parts = Array.isArray(entry) ? asList(entry) : [entry];
  const level = LEVELS.get(parts[0]);
  if (level === undefined || level === OFF) {
    return undefined;
  }
  return parts.length > 1 ? [level, ...parts.slice(1)] : level;
}

export function normalizeRules(rules: Readonly<Record<string, unknown>>): EffectiveRules {
  const kept: [string, unknown][] = [];
  for (const [name, entry] of Object.entries(rules)) {
    const normalized = normalizeEntry(entry);
    if (normalized !== undefined) {
      kept.push([name, normalized]);
    }
  }
  return Object.fromEntries(kept.toSorted(([left], [right]) => left.localeCompare(right)));
}

export function fingerprint(rules: EffectiveRules): Fingerprint {
  const canonical = JSON.stringify(Object.entries(normalizeRules(rules)));
  return {
    count: Object.keys(normalizeRules(rules)).length,
    digest: createHash('sha256').update(canonical).digest('hex').slice(0, DIGEST_LENGTH),
  };
}

const GLOB_TOKEN = /\*\*\/|\*\*|\*|\?|[.+^${}()|[\]\\]/g;

function globToRegExp(pattern: string): RegExp {
  const source = pattern.replaceAll(GLOB_TOKEN, (token) => {
    switch (token) {
      case '**/':
        return '(?:.*/)?';
      case '**':
        return '.*';
      case '*':
        return '[^/]*';
      case '?':
        return '[^/]';
      default:
        return `\\${token}`;
    }
  });
  return new RegExp(`^${source}$`);
}

export function appliesTo(block: ConfigBlock, file: string): boolean {
  return (
    block.files === undefined || block.files.some((pattern) => globToRegExp(pattern).test(file))
  );
}

export function rulesFromBlocks(blocks: readonly ConfigBlock[], file: string): EffectiveRules {
  const merged: Record<string, unknown> = {};
  for (const block of blocks.filter((candidate) => appliesTo(candidate, file))) {
    Object.assign(merged, block.rules);
  }
  return normalizeRules(merged);
}

const ANY_SEGMENT = 'a';
const SAMPLE_ROOT = 'a.ts';
const TRAILING_RECURSIVE = /\/\*\*$/u;
const LEADING_RECURSIVE = /\*\*\//gu;
const STAR = /\*/gu;

export function sampleFileOf(pattern: string): string {
  return pattern
    .replace(TRAILING_RECURSIVE, `/${SAMPLE_ROOT}`)
    .replace(LEADING_RECURSIVE, `${ANY_SEGMENT}/`)
    .replace(STAR, ANY_SEGMENT);
}

export function sampleFilesOf(blocks: readonly ConfigBlock[]): readonly string[] {
  const patterns = blocks.flatMap((block) => block.files ?? []);
  return [...new Set([SAMPLE_ROOT, ...patterns.map(sampleFileOf)])];
}

function levelOf(entry: unknown): string | undefined {
  const head = Array.isArray(entry) ? asList(entry)[0] : entry;
  return typeof head === 'string' ? head : undefined;
}

export function missingRules(
  host: HostName,
  file: string,
  expected: EffectiveRules,
  actual: EffectiveRules,
): readonly string[] {
  const found = normalizeRules(actual);
  return Object.entries(normalizeRules(expected)).flatMap(([name, entry]) => {
    const wanted = levelOf(entry);
    const level = levelOf(found[name]);
    if (level === undefined) return [`row ${name} is missing in ${host} for ${file}`];
    return level === wanted
      ? []
      : [`row ${name} is ${level} in ${host} for ${file}, the generator says ${wanted ?? ''}`];
  });
}

function toBlock(entry: unknown): ConfigBlock[] {
  if (!isRecord(entry)) {
    return [];
  }
  const files = entry['files'];
  const rules = entry['rules'];
  return [
    {
      ...(files === undefined ? {} : { files: stringsOf(files) }),
      ...(isRecord(rules) ? { rules } : {}),
    },
  ];
}

async function loadDefaultList(file: string): Promise<readonly unknown[]> {
  const loaded: unknown = await import(pathToFileURL(path.join(REPO_ROOT, file)).href);
  return isRecord(loaded) ? asList(loaded['default']) : [];
}

async function eslintRules(file: string): Promise<EffectiveRules> {
  const configs = await loadDefaultList('eslint.config.ts');
  const eslint = new ESLint({
    cwd: REPO_ROOT,
    overrideConfigFile: true,
    overrideConfig: configs.filter(isRecord).map((entry): Linter.Config => ({ ...entry })),
  });
  const calculated: unknown = await eslint.calculateConfigForFile(path.join(REPO_ROOT, file));
  const rules = isRecord(calculated) ? calculated['rules'] : undefined;
  return normalizeRules(isRecord(rules) ? rules : {});
}

async function rslintRules(file: string): Promise<EffectiveRules> {
  const blocks = (await loadDefaultList('rslint.config.ts')).flatMap(toBlock);
  return rulesFromBlocks(blocks, file);
}

function readJsonFile(file: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(readFileSync(path.join(REPO_ROOT, file), 'utf8'));
  return isRecord(parsed) ? parsed : {};
}

function oxlintRules(file: string): EffectiveRules {
  const config = readJsonFile(OXLINT_CONFIG);
  const extended = stringsOf(config['extends']).map((entry) =>
    readJsonFile(path.join(path.dirname(OXLINT_CONFIG), entry)),
  );
  const categories = isRecord(config['categories']) ? config['categories'] : {};
  const categoryRules = Object.fromEntries(
    Object.entries(categories).map(([name, level]) => [`${CATEGORY_PREFIX}${name}`, level]),
  );
  const own: ConfigBlock[] = [
    ...extended.flatMap((entry) => toBlock({ rules: entry['rules'] })),
    { rules: { ...categoryRules, ...(isRecord(config['rules']) ? config['rules'] : {}) } },
    ...asList(config['overrides']).flatMap(toBlock),
  ];
  return rulesFromBlocks(own, file);
}

export async function effectiveRules(host: HostName, file: string): Promise<EffectiveRules> {
  switch (host) {
    case 'eslint':
      return eslintRules(file);
    case 'rslint':
      return rslintRules(file);
    case 'oxlint':
      return oxlintRules(file);
  }
}
