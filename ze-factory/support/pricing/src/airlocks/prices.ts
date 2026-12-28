import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { airlockSync, err, ok } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { PricingError } from '../errors.ts';
import { hasCheckedDate, parsePrices } from '../price-table.ts';
import type { PriceTable } from '../price-table.ts';

export const DEFAULT_PRICES: string = Object.freeze(
  fileURLToPath(new URL('../../prices.json', import.meta.url)),
);

export function readPrices(file: string): SyncResult<PriceTable, PricingError> {
  const read = airlockSync(
    (): unknown => JSON.parse(readFileSync(file, 'utf8')),
    (thrown) =>
      new PricingError({
        message: `the price table ${file} cannot be read: ${errorMessage(thrown)}`,
        cause: thrown,
      }),
  );
  if (read.kind !== 'ok') return read;
  const table = parsePrices(read.value);
  if (table !== undefined) return ok(table);
  return err(
    new PricingError({
      message: hasCheckedDate(read.value)
        ? `the price table ${file} has a model with no valid rates`
        : `the price table ${file} has no checked date`,
    }),
  );
}
