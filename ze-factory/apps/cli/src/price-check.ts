import { CheckFailed, isCodeHarness } from '@better-effect/zf-model';
import type { HarnessID } from '@better-effect/zf-model';
import type { HarnessPlugin } from '@better-effect/zf-harness-contract';
import { PRICE_AGE_DAYS, priceAgeDays, priceOf } from '@better-effect/zf-pricing';
import type { PriceTable, PricingError } from '@better-effect/zf-pricing';
import type { SyncResult } from '@better-effect/kernel';
import { lineOf } from './check-line.ts';
import type { CheckLine } from './check-line.ts';

export const PRICE_FIX =
  'add a row for each model from the official price page of its vendor, or start with --allow-unpriced';

export interface PricedLine {
  readonly harness: HarnessID;
  readonly model: string;
}

export interface PriceCheckInput {
  readonly lines: readonly PricedLine[];
  readonly prices: SyncResult<PriceTable, PricingError>;
  readonly file: string;
  readonly allowUnpriced: boolean;
  readonly plugins: readonly HarnessPlugin[];
  readonly now?: number;
}

export interface PriceCheck {
  readonly lines: readonly CheckLine[];
  readonly refusal: CheckFailed | undefined;
  readonly checked: string;
}

function modelsOf(input: PriceCheckInput): readonly string[] {
  const priced = input.lines.filter((line) => !isCodeHarness(line.harness));
  const names = priced.map((line) => {
    const plugin = input.plugins.find((each) => each.id === line.harness);
    return plugin === undefined ? line.model : plugin.models.normalize(line.model);
  });
  return [...new Set(names)];
}

function unpricedOf(input: PriceCheckInput, models: readonly string[]): readonly string[] {
  const { prices } = input;
  return prices.kind === 'ok'
    ? models.filter((model) => priceOf(prices.value, model) === undefined)
    : models;
}

function readProblemOf(prices: PriceCheckInput['prices']): string {
  return prices.kind === 'failure' ? prices.error.message : 'the price table cannot be read';
}

function pricesLine(input: PriceCheckInput, missing: readonly string[]): CheckLine {
  const { prices, file } = input;
  if (missing.length === 0) {
    const checked = prices.kind === 'ok' ? prices.value.checked : 'unknown';
    return lineOf(
      '12',
      'prices',
      'OK',
      `every model of the slots has an API list price in ${file} (checked ${checked})`,
    );
  }
  const names = missing.join(', ');
  if (input.allowUnpriced) {
    return lineOf(
      '12',
      'prices',
      'WARN',
      `no API list price for ${names} in ${file}: their traces hold cost=unpriced`,
    );
  }
  const where = prices.kind === 'ok' ? ` in ${file}` : `: ${readProblemOf(prices)}`;
  return lineOf('12', 'prices', 'FAIL', `no API list price for ${names}${where}`, PRICE_FIX);
}

function tokenLine(input: PriceCheckInput): CheckLine {
  const silent = [
    ...new Set(
      input.lines.flatMap((line) =>
        input.plugins.some((plugin) => plugin.id === line.harness && plugin.usage.tokens === 'none')
          ? [line.harness]
          : [],
      ),
    ),
  ];
  if (silent.length === 0) {
    return lineOf('12b', 'token reports', 'OK', 'every harness of the slots reports tokens');
  }
  const their = silent.length === 1 ? 'its' : 'their';
  return lineOf(
    '12b',
    'token reports',
    'WARN',
    `${silent.join(', ')} reports no tokens: ${their} traces hold tokens=unknown usage=harness-reports-none`,
  );
}

function ageLine(input: PriceCheckInput): readonly CheckLine[] {
  const { prices, now } = input;
  if (prices.kind !== 'ok' || now === undefined) return [];
  const age = priceAgeDays(prices.value, now);
  return age === undefined || age <= PRICE_AGE_DAYS
    ? []
    : [
        lineOf(
          '12',
          'prices age',
          'WARN',
          `the price table was checked ${String(age)} days ago; check the vendor pages`,
        ),
      ];
}

export function priceCheck(input: PriceCheckInput): PriceCheck {
  const missing = unpricedOf(input, modelsOf(input));
  const line = pricesLine(input, missing);
  const refusal =
    line.level === 'FAIL'
      ? new CheckFailed({
          check: 'prices',
          message: `prices: ${line.detail}`,
          fix: line.fix ?? '',
        })
      : undefined;
  return {
    lines: [line, tokenLine(input), ...ageLine(input)],
    refusal,
    checked: input.prices.kind === 'ok' ? input.prices.value.checked : 'unknown',
  };
}
