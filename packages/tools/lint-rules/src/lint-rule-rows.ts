import { isRecord, isRecordOrArray } from '@better-effect/kernel/guards';

export type LintTool = 'eslint' | 'oxlint';

export interface MissingRow {
  readonly rule: string;
  readonly tools: readonly LintTool[];
}

export const TYPESCRIPT_ESLINT_PREFIX = '@typescript-eslint/';
export const OXLINT_TYPESCRIPT_PREFIX = 'typescript/';
export const BETTER_EFFECT_PREFIX = '@better-effect/';
export const LOCAL_PREFIX = 'local/';
export const LINT_TOOLS: readonly LintTool[] = Object.freeze(['eslint', 'oxlint']);
export const OXLINT_CORE_SCOPE = 'eslint';

const OFF_LEVELS: ReadonlySet<unknown> = new Set(['off', 'allow', 0]);

interface OxlintRule {
  readonly scope: string;
  readonly value: string;
  readonly category: string;
  readonly type_aware: boolean;
}

type Enabled = Readonly<Record<LintTool, readonly string[]>>;

export function canonicalId(id: string): string {
  return id.startsWith(OXLINT_TYPESCRIPT_PREFIX)
    ? `${TYPESCRIPT_ESLINT_PREFIX}${id.slice(OXLINT_TYPESCRIPT_PREFIX.length)}`
    : id;
}

function listOf(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

function entriesOf(value: unknown): readonly (readonly [string, unknown])[] {
  return isRecord(value) ? Object.entries(value) : [];
}

function isOn(setting: unknown): boolean {
  const level = Array.isArray(setting) ? listOf(setting)[0] : setting;
  return !OFF_LEVELS.has(level);
}

function idsWhere(rules: unknown, enabled: boolean): readonly string[] {
  return entriesOf(rules)
    .filter(([, setting]) => isOn(setting) === enabled)
    .map(([id]) => canonicalId(id));
}

function sortedUnique(ids: readonly string[]): readonly string[] {
  return [...new Set(ids)].toSorted((left, right) => left.localeCompare(right));
}

function rulesOf(config: unknown): unknown {
  return isRecord(config) ? config['rules'] : undefined;
}

function memberOf(value: unknown, key: string): unknown {
  return isRecordOrArray(value) ? value[key] : undefined;
}

function idsOfRow(row: unknown): readonly unknown[] {
  const perHost = memberOf(row, 'ids');
  return [memberOf(row, 'id'), ...(isRecordOrArray(perHost) ? Object.values(perHost) : [])];
}

function idsOfBlocks(rootBlocks: unknown): readonly string[] {
  if (typeof rootBlocks !== 'function') return [];
  return LINT_TOOLS.flatMap((host) => listOf(Reflect.apply(rootBlocks, undefined, [host]))).flatMap(
    (block) => {
      const rules = memberOf(block, 'rules');
      return isRecordOrArray(rules) ? Object.keys(rules) : [];
    },
  );
}

export interface CatalogueModules {
  readonly catalogue: unknown;
  readonly borrowed: unknown;
  readonly rootBlocks: unknown;
}

export interface RowFiles {
  readonly catalogue: string;
  readonly rows: string;
  readonly config: string;
}

export function rowIdsOf({ catalogue, borrowed, rootBlocks }: CatalogueModules): readonly string[] {
  const rows = [
    ...listOf(memberOf(catalogue, 'CATALOGUE')),
    ...listOf(memberOf(borrowed, 'BORROWED_ROWS')),
  ];
  const ids = rows.flatMap(idsOfRow);
  return [
    ...ids.filter((id) => typeof id === 'string'),
    ...idsOfBlocks(memberOf(rootBlocks, 'rootBlocks')),
  ];
}

export function enabledFromEslint(configs: readonly unknown[]): readonly string[] {
  return sortedUnique(configs.flatMap((config) => idsWhere(rulesOf(config), true)));
}

function isOxlintRule(value: unknown): value is OxlintRule {
  return (
    isRecord(value) &&
    typeof value['scope'] === 'string' &&
    typeof value['value'] === 'string' &&
    typeof value['category'] === 'string' &&
    typeof value['type_aware'] === 'boolean'
  );
}

function oxlintId({ scope, value }: OxlintRule): string {
  return scope === OXLINT_CORE_SCOPE ? value : canonicalId(`${scope}/${value}`);
}

function fromCategories(config: unknown, ruleList: unknown): readonly string[] {
  const fields = isRecord(config) ? config : {};
  const plugins = new Set<unknown>([OXLINT_CORE_SCOPE, ...listOf(fields['plugins'])]);
  const categories = new Set(
    entriesOf(fields['categories'])
      .filter(([, level]) => isOn(level))
      .map(([name]) => name),
  );
  const off = new Set(idsWhere(fields['rules'], false));
  return listOf(ruleList)
    .filter(isOxlintRule)
    .filter((rule) => categories.has(rule.category) && plugins.has(rule.scope))
    .map(oxlintId)
    .filter((id) => !off.has(id));
}

function typeAwareIds(ruleList: unknown): ReadonlySet<string> {
  return new Set(
    listOf(ruleList)
      .filter(isOxlintRule)
      .filter((rule) => rule.type_aware)
      .map(oxlintId),
  );
}

export function enabledFromOxlint(printedConfig: string, ruleList: string): readonly string[] {
  const config: unknown = JSON.parse(printedConfig);
  const rules: unknown = JSON.parse(ruleList);
  const overrides = listOf(isRecord(config) ? config['overrides'] : undefined);
  const typeAware = typeAwareIds(rules);
  return sortedUnique([
    ...idsWhere(rulesOf(config), true),
    ...overrides.flatMap((override) => idsWhere(rulesOf(override), true)),
    ...fromCategories(config, rules),
  ]).filter((id) => !typeAware.has(id));
}

function isThirdParty(id: string): boolean {
  return !id.startsWith(BETTER_EFFECT_PREFIX);
}

export function checkedRules(enabled: Enabled): readonly string[] {
  return sortedUnique(LINT_TOOLS.flatMap((tool) => enabled[tool].filter(isThirdParty)));
}

export function missingRows(enabled: Enabled, rowIds: readonly string[]): readonly MissingRow[] {
  const rows = new Set(rowIds.map(canonicalId));
  return checkedRules(enabled)
    .filter((rule) => !rows.has(rule))
    .map((rule) => ({
      rule,
      tools: LINT_TOOLS.filter((tool) => enabled[tool].includes(rule)),
    }));
}

export function formatMissing({ rule, tools }: MissingRow, rowsFile: string): string {
  return `lint-rule-rows: ${rule} is enabled by ${tools.join(' and ')} and has no row; add a row to ${rowsFile}`;
}
