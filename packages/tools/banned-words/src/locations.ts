import { parseArgs } from 'node:util';
import { err, ok, settleSync } from '@better-effect/kernel';
import type { Err, Ok } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { BannedWordsUsageError } from './errors.ts';
import type { Locations } from './model.ts';

export const LOCATIONS_USAGE =
  'usage: banned-words --packages <folder> --mapping <folder> [--docs <folder>]... [--generated <folder>]... [--api-reports <folder>] [--exceptions-file <file>] [--json]';

export interface ParsedArgs {
  readonly locations: Locations;
  readonly json: boolean;
}

function refused(message: string): Err<BannedWordsUsageError> {
  return err(new BannedWordsUsageError({ message }));
}

export function locationsOf(args: readonly string[]): Ok<ParsedArgs> | Err<BannedWordsUsageError> {
  const parsed = settleSync(() =>
    parseArgs({
      args,
      options: {
        packages: { type: 'string', multiple: true, default: [] },
        mapping: { type: 'string', multiple: true, default: [] },
        docs: { type: 'string', multiple: true, default: [] },
        generated: { type: 'string', multiple: true, default: [] },
        'api-reports': { type: 'string', multiple: true, default: [] },
        'exceptions-file': { type: 'string', multiple: true, default: [] },
        json: { type: 'boolean', default: false },
      },
    }),
  );
  if (parsed.kind !== 'ok') return refused(errorMessage(parsed.defect));
  const { json, ...lists } = parsed.value.values;
  const empty = Object.entries(lists).find(([, values]) => values.includes(''));
  if (empty !== undefined) return refused(`missing value for --${empty[0]}`);
  const packages = lists.packages.at(-1);
  const mapping = lists.mapping.at(-1);
  if (packages === undefined || mapping === undefined) return refused(LOCATIONS_USAGE);
  const apiReports = lists['api-reports'].at(-1);
  const exceptionsFile = lists['exceptions-file'].at(-1);
  return ok({
    locations: {
      packages,
      mapping,
      docs: lists.docs,
      generated: lists.generated,
      ...(apiReports === undefined ? {} : { apiReports }),
      ...(exceptionsFile === undefined ? {} : { exceptionsFile }),
    },
    json,
  });
}
