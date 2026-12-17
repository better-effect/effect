import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { airlockSync, err, ok } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { parsePrices } from '../cost.ts';
import type { PriceTable } from '../cost-model.ts';
import { WorkerReportError } from '../errors.ts';

export const DEFAULT_PRICES: string = Object.freeze(
  fileURLToPath(new URL('../../prices.json', import.meta.url)),
);

function failureOf(file: string): (thrown: unknown) => WorkerReportError {
  return (thrown) =>
    new WorkerReportError({
      message: `the price table ${file} cannot be read: ${errorMessage(thrown)}`,
      cause: thrown,
    });
}

export function readPrices(file: string): SyncResult<PriceTable, WorkerReportError> {
  const read = airlockSync((): unknown => JSON.parse(readFileSync(file, 'utf8')), failureOf(file));
  if (read.kind !== 'ok') return read;
  const table = parsePrices(read.value);
  return table === undefined
    ? err(
        new WorkerReportError({
          message: `the price table ${file} has a model with no valid rates`,
        }),
      )
    : ok(table);
}
