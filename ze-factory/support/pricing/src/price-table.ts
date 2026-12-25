import { isRecord } from '@better-effect/kernel/guards';
import type { UnknownRecord } from '@better-effect/kernel/guards';

export const CONTEXT_MARK = Object.freeze(/\[[^\]]*\]$/u);
export const DATE_MARK = Object.freeze(/-\d{8}$/u);

export const PRICE_AGE_DAYS = 90;
const DAY_MS = 86_400_000;

export interface PriceRates {
  readonly input: number;
  readonly cacheWrite?: number | undefined;
  readonly cachedInput: number;
  readonly output: number;
}

export interface LongContextRates extends PriceRates {
  readonly above: number;
}

export interface PriceRow extends PriceRates {
  readonly longContext?: LongContextRates | undefined;
  readonly source?: string | undefined;
  readonly aliases?: readonly string[] | undefined;
}

export interface PriceTable {
  readonly checked: string;
  readonly models: Readonly<Record<string, PriceRow>>;
}

function rateOf(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function ratesOf(row: UnknownRecord): PriceRates | undefined {
  const input = rateOf(row['input']);
  const cachedInput = rateOf(row['cachedInput']);
  const output = rateOf(row['output']);
  const cacheWrite = rateOf(row['cacheWrite']);
  if (input === undefined || cachedInput === undefined || output === undefined) return undefined;
  if (row['cacheWrite'] !== undefined && cacheWrite === undefined) return undefined;
  return { input, ...(cacheWrite === undefined ? {} : { cacheWrite }), cachedInput, output };
}

function longContextOf(value: unknown): LongContextRates | undefined {
  if (!isRecord(value)) return undefined;
  const rates = ratesOf(value);
  const above = rateOf(value['above']);
  return rates === undefined || above === undefined ? undefined : { ...rates, above };
}

function aliasesOf(value: unknown): readonly string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const names: readonly unknown[] = value;
  return names.every((name): name is string => typeof name === 'string')
    ? Object.freeze([...names])
    : undefined;
}

function extrasOf(value: UnknownRecord): Partial<PriceRow> | undefined {
  const source = value['source'];
  const aliases = value['aliases'];
  if (source !== undefined && typeof source !== 'string') return undefined;
  const names = aliases === undefined ? undefined : aliasesOf(aliases);
  if (aliases !== undefined && names === undefined) return undefined;
  return {
    ...(source === undefined ? {} : { source }),
    ...(names === undefined ? {} : { aliases: names }),
  };
}

function longPartOf(value: UnknownRecord): Partial<PriceRow> | undefined {
  if (value['longContext'] === undefined) return {};
  const longContext = longContextOf(value['longContext']);
  return longContext === undefined ? undefined : { longContext };
}

function rowOf(value: unknown): PriceRow | undefined {
  if (!isRecord(value)) return undefined;
  const rates = ratesOf(value);
  const long = longPartOf(value);
  const extras = extrasOf(value);
  if (rates === undefined || long === undefined || extras === undefined) return undefined;
  return { ...rates, ...long, ...extras };
}

function isCheckedDate(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

export function hasCheckedDate(table: unknown): boolean {
  return isRecord(table) && isCheckedDate(table['checked']);
}

export function parsePrices(value: unknown): PriceTable | undefined {
  if (!isRecord(value) || !isRecord(value['models']) || !isCheckedDate(value['checked'])) {
    return undefined;
  }
  const models: Record<string, PriceRow> = {};
  for (const [model, entry] of Object.entries(value['models'])) {
    const row = rowOf(entry);
    if (row === undefined) return undefined;
    models[model] = row;
  }
  return { checked: value['checked'], models: Object.freeze(models) };
}

function byAlias(table: PriceTable, name: string): PriceRow | undefined {
  return Object.values(table.models).find((row) => row.aliases?.includes(name) === true);
}

function byName(table: PriceTable, name: string): PriceRow | undefined {
  return Object.hasOwn(table.models, name) ? table.models[name] : byAlias(table, name);
}

export function plainModelOf(model: string): string {
  return model.replace(CONTEXT_MARK, '').replace(DATE_MARK, '');
}

export function priceOf(table: PriceTable, model: string): PriceRow | undefined {
  const plain = plainModelOf(model);
  return byName(table, model) ?? byName(table, plain);
}

export function priceAgeDays(table: PriceTable, now: number): number | undefined {
  const checked = Date.parse(table.checked);
  return Number.isNaN(checked) ? undefined : Math.max(0, Math.floor((now - checked) / DAY_MS));
}
