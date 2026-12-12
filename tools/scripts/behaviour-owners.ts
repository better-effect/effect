import path from 'node:path';
import { panic, settleSync } from '@better-effect/kernel';
import { isPositiveSafeInteger, isRecord } from '@better-effect/kernel/guards';
import { DEFAULT_LEDGER } from '../../packages/tools/behaviour-coverage/src/index.ts';
import { parseJsonSync, readText } from './airlocks/script-io.ts';

export interface LedgerEntry {
  readonly id: string;
  readonly kind: string;
  readonly beTarget: string;
  readonly upstream: string;
  readonly family: string;
}

export interface OwnerTopic {
  readonly owner: number;
  readonly pattern: string;
}

export interface OwnerPackage {
  readonly default: number;
  readonly topics?: readonly OwnerTopic[];
}

export interface OwnerRules {
  readonly aliases: Readonly<Record<string, string>>;
  readonly recipePattern: string;
  readonly families: Readonly<Record<string, string>>;
  readonly packages: Readonly<Record<string, OwnerPackage>>;
}

export type OwnerResult =
  | { readonly ok: true; readonly lists: Readonly<Record<number, readonly string[]>> }
  | { readonly ok: false; readonly problems: readonly string[] };

export const OWNERS_FILE = 'tools/scripts/behaviour-owners.json';

const USAGE =
  'usage: node tools/scripts/behaviour-owners.ts [--ledger <file>] [--rules <file>] [--json]';
const PACKAGE_MARK = /@better-effect\/([A-Za-z0-9_-]+)/u;
const EMPTY_TARGETS: ReadonlySet<string> = new Set(['', 'n/a', '-']);
const COUNTED_KINDS: ReadonlySet<string> = new Set(['spec', 'open']);

interface Flags {
  readonly ledger: string;
  readonly rules: string;
  readonly json: boolean;
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function compile(pattern: string): RegExp | undefined {
  const settled = settleSync(() => new RegExp(pattern, 'u'));
  return settled.kind === 'ok' ? settled.value : undefined;
}

export function parseEntries(text: string, file: string): readonly LedgerEntry[] {
  const entries: LedgerEntry[] = [];
  const lines = text.split('\n');
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index] ?? '';
    if (line.trim() === '') continue;
    const parsed = parseJsonSync(line, file);
    if (parsed.kind !== 'ok') panic(`${file}:${String(index + 1)}: row is not JSON`);
    entries.push(entryOf(parsed.value));
  }
  return entries;
}

function entryOf(parsed: unknown): LedgerEntry {
  const record = isRecord(parsed) ? parsed : {};
  return {
    id: textOf(record['id']),
    kind: textOf(record['kind']),
    beTarget: textOf(record['beTarget']),
    upstream: textOf(record['upstream']),
    family: textOf(record['family']),
  };
}

export function parseRules(text: string): OwnerRules | string {
  const parsed = parseJsonSync(text, 'rules');
  if (parsed.kind !== 'ok') return 'rules are not JSON';
  if (!isRecord(parsed.value)) return 'rules are not an object';
  const aliases = stringMap(parsed.value['aliases'], 'aliases');
  if (typeof aliases === 'string') return aliases;
  const recipePattern = textOf(parsed.value['recipePattern']);
  if (compile(recipePattern) === undefined) return 'recipePattern is not a regular expression';
  const packages = packagesOf(parsed.value['packages']);
  if (typeof packages === 'string') return packages;
  const families = stringMap(parsed.value['families'], 'families');
  if (typeof families === 'string') return families;
  const unknown = unknownFamily(families, packages);
  return unknown ?? { aliases, recipePattern, families, packages };
}

function stringMap(value: unknown, field: string): Readonly<Record<string, string>> | string {
  if (!isRecord(value)) return `${field} is not an object`;
  const out: Record<string, string> = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item !== 'string') return `${field} is not a string`;
    out[key] = item;
  }
  return out;
}

function packagesOf(value: unknown): Readonly<Record<string, OwnerPackage>> | string {
  if (!isRecord(value)) return 'packages is not an object';
  const out: Record<string, OwnerPackage> = {};
  for (const [name, item] of Object.entries(value)) {
    const read = packageOf(item);
    if (typeof read === 'string') return read;
    out[name] = read;
  }
  return out;
}

function packageOf(value: unknown): OwnerPackage | string {
  if (!isRecord(value)) return 'packages is not an object';
  const fallback = isPositiveSafeInteger(value['default']) ? value['default'] : undefined;
  if (fallback === undefined) return 'default is not a positive integer';
  if (value['topics'] === undefined) return { default: fallback };
  const topics = topicsOf(value['topics']);
  if (typeof topics === 'string') return topics;
  return { default: fallback, topics };
}

function topicsOf(value: unknown): readonly OwnerTopic[] | string {
  if (!Array.isArray(value)) return 'topics is not a list';
  const topics: OwnerTopic[] = [];
  for (const item of value) {
    const topic = topicOf(item);
    if (typeof topic === 'string') return topic;
    topics.push(topic);
  }
  return topics;
}

function topicOf(value: unknown): OwnerTopic | string {
  if (!isRecord(value)) return 'topics is not an object';
  const owner = isPositiveSafeInteger(value['owner']) ? value['owner'] : undefined;
  if (owner === undefined) return 'owner is not a positive integer';
  const pattern = textOf(value['pattern']);
  if (compile(pattern) === undefined) return 'pattern is not a regular expression';
  return { owner, pattern };
}

function unknownFamily(
  families: Readonly<Record<string, string>>,
  packages: Readonly<Record<string, OwnerPackage>>,
): string | undefined {
  for (const name of Object.values(families)) {
    if (packages[name] === undefined) return `families names an unknown package ${name}`;
  }
  return undefined;
}

function directPackage(entry: LedgerEntry, rules: OwnerRules): string | undefined {
  const found = PACKAGE_MARK.exec(entry.beTarget);
  if (found !== null) {
    const name = found[1] ?? '';
    return rules.aliases[name] ?? name;
  }
  if (EMPTY_TARGETS.has(entry.beTarget)) return undefined;
  const recipe = compile(rules.recipePattern);
  if (recipe?.test(entry.beTarget) === true) return 'recipes';
  return undefined;
}

function tallyOf(
  entries: readonly LedgerEntry[],
  rules: OwnerRules,
): ReadonlyMap<string, ReadonlyMap<string, number>> {
  const byFamily = new Map<string, Map<string, number>>();
  for (const entry of entries) {
    const name = directPackage(entry, rules);
    if (name === undefined) continue;
    const counts = byFamily.get(entry.family) ?? new Map<string, number>();
    counts.set(name, (counts.get(name) ?? 0) + 1);
    byFamily.set(entry.family, counts);
  }
  return byFamily;
}

function leadingPackage(
  counts: ReadonlyMap<string, number>,
  order: readonly string[],
): string | undefined {
  let best: string | undefined;
  let bestCount = 0;
  const seen = new Set<string>();
  for (const name of [...order, ...counts.keys()]) {
    if (seen.has(name)) continue;
    seen.add(name);
    const count = counts.get(name) ?? 0;
    if (count > bestCount) {
      best = name;
      bestCount = count;
    }
  }
  return best;
}

function resolvedPackage(
  entry: LedgerEntry,
  rules: OwnerRules,
  tally: ReadonlyMap<string, ReadonlyMap<string, number>>,
  order: readonly string[],
): string | undefined {
  const direct = directPackage(entry, rules);
  if (direct !== undefined) return direct;
  const counts = tally.get(entry.family);
  const lead = counts === undefined ? undefined : leadingPackage(counts, order);
  return lead ?? rules.families[entry.family];
}

function ownerNumber(entry: LedgerEntry, pkg: OwnerPackage): number {
  for (const topic of pkg.topics ?? []) {
    const pattern = compile(topic.pattern);
    if (pattern === undefined) continue;
    if (pattern.test(entry.beTarget) || pattern.test(entry.upstream)) return topic.owner;
  }
  return pkg.default;
}

export function ownersOf(entries: readonly LedgerEntry[], rules: OwnerRules): OwnerResult {
  const order = Object.keys(rules.packages);
  const tally = tallyOf(entries, rules);
  const problems: string[] = [];
  const lists = new Map<number, string[]>();
  for (const entry of entries) {
    if (!COUNTED_KINDS.has(entry.kind)) continue;
    const name = resolvedPackage(entry, rules, tally, order);
    if (name === undefined) {
      problems.push(`no package for ${entry.id}`);
      continue;
    }
    const pkg = rules.packages[name];
    if (pkg === undefined) {
      problems.push(`unknown package ${name} for ${entry.id}`);
      continue;
    }
    const owner = ownerNumber(entry, pkg);
    const ids = lists.get(owner) ?? [];
    ids.push(entry.id);
    lists.set(owner, ids);
  }
  if (problems.length > 0) return { ok: false, problems };
  return { ok: true, lists: recordOf(lists) };
}

function recordOf(
  buckets: ReadonlyMap<number, readonly string[]>,
): Readonly<Record<number, readonly string[]>> {
  const lists: Record<number, readonly string[]> = {};
  for (const [owner, ids] of buckets) {
    lists[owner] = ids;
  }
  return lists;
}

function parseArgs(args: readonly string[]): Flags | string {
  let ledger = DEFAULT_LEDGER;
  let rules = OWNERS_FILE;
  let json = false;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index] ?? '';
    if (arg === '--json') {
      json = true;
      continue;
    }
    if (arg !== '--ledger' && arg !== '--rules') return `usage: unknown flag ${arg}`;
    const value = args[index + 1];
    if (value === undefined || value.startsWith('--')) return `usage: missing value for ${arg}`;
    if (arg === '--ledger') ledger = value;
    else rules = value;
    index += 1;
  }
  return { ledger, rules, json };
}

async function textFile(cwd: string, file: string): Promise<string | undefined> {
  const read = await readText(path.resolve(cwd, file), file);
  return read.kind === 'ok' ? read.value : undefined;
}

function printLists(lists: Readonly<Record<number, readonly string[]>>, json: boolean): void {
  const keys = Object.keys(lists).toSorted((left, right) => Number(left) - Number(right));
  if (json) {
    const ordered: Record<string, readonly string[]> = {};
    for (const key of keys) {
      const ids = lists[Number(key)];
      if (ids !== undefined) ordered[key] = ids;
    }
    console.log(JSON.stringify(ordered));
    return;
  }
  let total = 0;
  for (const key of keys) {
    const ids = lists[Number(key)] ?? [];
    total += ids.length;
    console.log(`#${key} ${String(ids.length)} rows`);
  }
  console.log(`${String(total)} rows`);
}

export async function main(args: readonly string[], cwd: string): Promise<number> {
  const flags = parseArgs(args);
  if (typeof flags === 'string') {
    console.error(USAGE);
    console.error(flags);
    return 2;
  }
  const ledgerText = await textFile(cwd, flags.ledger);
  if (ledgerText === undefined) {
    console.error(flags.ledger);
    return 2;
  }
  const rulesText = await textFile(cwd, flags.rules);
  if (rulesText === undefined) {
    console.error(flags.rules);
    return 2;
  }
  const entries = parseEntries(ledgerText, flags.ledger);
  const rules = parseRules(rulesText);
  if (typeof rules === 'string') {
    console.error(rules);
    return 2;
  }
  const result = ownersOf(entries, rules);
  if (!result.ok) {
    for (const problem of result.problems) console.error(problem);
    return 1;
  }
  printLists(result.lists, flags.json);
  return 0;
}

if (process.argv[1] === import.meta.filename) {
  process.exitCode = await main(process.argv.slice(2), process.cwd());
}
