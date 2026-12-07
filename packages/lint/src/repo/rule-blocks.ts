import { fail } from 'node:assert/strict';
import type {
  CompilerFlagNeed,
  InternalGate as CatalogueGate,
  InternalSetting as CatalogueSetting,
  LintHost,
} from '../catalogue.ts';
import { GLOB_ORDER } from '../catalogue/globs.ts';
import { PLUGIN_PREFIX } from '../presets.ts';
import type { RuleEntry } from '../presets.ts';
import { borrowedRuleId } from './host-ids.ts';

export type {
  CompilerFlag,
  CompilerFlagNeed,
  InternalLevel,
  LintHost,
} from '../catalogue.ts';

export type InternalGate = CatalogueGate | 'both';

export type HostGate = CatalogueGate;

export interface InternalSetting extends Omit<CatalogueSetting, 'hosts' | 'gate'> {
  readonly gate: InternalGate;
  readonly hosts?: readonly string[];
}

export interface RuleRow {
  readonly id: string;
  readonly host: readonly string[];
  readonly internal: readonly InternalSetting[];
  readonly requires?: readonly CompilerFlagNeed[];
  readonly ids?: Readonly<Partial<Record<LintHost, string>>>;
}

export interface HostBlock {
  readonly files?: readonly string[];
  readonly rules: Readonly<Record<string, RuleEntry>>;
}

interface NamedRow {
  readonly name: string;
  readonly row: RuleRow;
}

interface Draft {
  readonly files?: readonly string[];
  readonly rules: Record<string, RuleEntry>;
}

const KNOWN_HOSTS: readonly string[] = Object.freeze(['eslint', 'rslint', 'oxlint']);
const KNOWN_GATES: readonly string[] = Object.freeze(['root', 'changed']);
const EVERY_FILE = -1;

function problemOf(row: RuleRow): string | undefined {
  const hosts = [...row.host, ...row.internal.flatMap((setting) => setting.hosts ?? [])];
  const host = hosts.find((name) => !KNOWN_HOSTS.includes(name));
  if (host !== undefined) return `unknown host "${host}"`;
  const gate = row.internal.find((setting) => !KNOWN_GATES.includes(setting.gate));
  if (gate !== undefined) return `unknown gate "${gate.gate}"`;
  const contradicts = row.internal.some(
    (setting) => setting.level === 'off' && setting.options !== undefined,
  );
  return contradicts ? 'an off setting with options' : undefined;
}

function checked(row: RuleRow): void {
  const problem = problemOf(row);
  if (problem !== undefined) fail(`rule row "${row.id}" has ${problem}`);
}

function entryOf({ level, options = [] }: InternalSetting): RuleEntry {
  return options.length === 0 ? level : [level, ...options];
}

function settingsFor(row: RuleRow, host: LintHost, gate: HostGate): readonly InternalSetting[] {
  if (!row.host.includes(host)) return [];
  return row.internal.filter(
    (setting) => setting.gate === gate && (setting.hosts?.includes(host) ?? true),
  );
}

export function sameFiles(
  left: readonly string[] | undefined,
  right: readonly string[] | undefined,
): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function rankOf({ files }: Draft): number {
  if (files === undefined) return EVERY_FILE;
  const at = GLOB_ORDER.findIndex((known) => sameFiles(known, files));
  return at === EVERY_FILE ? GLOB_ORDER.length : at;
}

function draftFor(drafts: Map<string, Draft>, files: readonly string[] | undefined): Draft {
  const key = JSON.stringify(files ?? null);
  const found = drafts.get(key);
  if (found !== undefined) return found;
  const draft: Draft = { ...(files === undefined ? {} : { files }), rules: {} };
  drafts.set(key, draft);
  return draft;
}

export function buildHostBlocks(
  host: LintHost,
  rows: readonly RuleRow[],
  borrowedRows: readonly RuleRow[],
  gate: HostGate,
): readonly HostBlock[] {
  const named: readonly NamedRow[] = [
    ...rows.map((row) => ({ name: `${PLUGIN_PREFIX}/${row.id}`, row })),
    ...borrowedRows.map((row) => ({ name: borrowedRuleId(host, row), row })),
  ];
  const drafts = new Map<string, Draft>();
  for (const { name, row } of named) {
    checked(row);
    for (const setting of settingsFor(row, host, gate)) {
      draftFor(drafts, setting.files).rules[name] = entryOf(setting);
    }
  }
  return [...drafts.values()].toSorted((left, right) => rankOf(left) - rankOf(right));
}
