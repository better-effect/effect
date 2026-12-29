import { takeOption } from '@better-effect/tools-io/options';
import type { TakenOption } from '@better-effect/tools-io/options';

export const DEFAULT_BASE = 'origin/main';
export const PREFIX = 'check-test-ids: ';

const SPECS_FLAG = '--specs';
const CHANGED_FLAG = '--changed';
const BASE_FLAG = '--base';
const CATALOGUE_FLAG = '--catalogue';
const ROWS_FLAG = '--rows';
const HARNESS_FLAG = '--harness';
const FLAG_PREFIX = '--';

export interface CheckLocations {
  readonly catalogue: string;
  readonly rows: string;
  readonly harness: string;
}

export type Attempt<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly line: string };

export type Parsed =
  | {
      readonly ok: true;
      readonly kind: 'specs';
      readonly dir: string;
      readonly locations: CheckLocations;
    }
  | { readonly ok: true; readonly kind: 'changed'; readonly base: string }
  | { readonly ok: false; readonly line: string };

function parseChanged(args: readonly string[]): Parsed {
  const [flag, base, ...rest] = args;
  if (flag === undefined) return { ok: true, kind: 'changed', base: DEFAULT_BASE };
  if (flag !== BASE_FLAG) return { ok: false, line: `${PREFIX}unknown argument: ${flag}` };
  if (base === undefined) return { ok: false, line: `${PREFIX}${BASE_FLAG} needs a commit` };
  const [extra] = rest;
  return extra === undefined
    ? { ok: true, kind: 'changed', base }
    : { ok: false, line: `${PREFIX}unknown argument: ${extra}` };
}

function parseSpecs(args: readonly string[]): Attempt<string> {
  const [first, dir, ...rest] = args;
  if (first === undefined) return { ok: false, line: `${PREFIX}missing argument: ${SPECS_FLAG}` };
  if (first !== SPECS_FLAG) return { ok: false, line: `${PREFIX}unknown argument: ${first}` };
  if (dir === undefined) return { ok: false, line: `${PREFIX}${SPECS_FLAG} needs a folder` };
  const [extra] = rest;
  return extra === undefined
    ? { ok: true, value: dir }
    : { ok: false, line: `${PREFIX}unknown argument: ${extra}` };
}

function fileOf(taken: TakenOption, flag: string): Attempt<string> {
  const { value } = taken;
  return value === undefined || value === '' || value.startsWith(FLAG_PREFIX)
    ? { ok: false, line: `${PREFIX}${flag} needs a file` }
    : { ok: true, value };
}

export function parseArgs(args: readonly string[]): Parsed {
  if (args[0] === CHANGED_FLAG) return parseChanged(args.slice(1));
  const catalogueTaken = takeOption(args, CATALOGUE_FLAG);
  const rowsTaken = takeOption(catalogueTaken.rest, ROWS_FLAG);
  const harnessTaken = takeOption(rowsTaken.rest, HARNESS_FLAG);
  const catalogue = fileOf(catalogueTaken, CATALOGUE_FLAG);
  if (!catalogue.ok) return catalogue;
  const rows = fileOf(rowsTaken, ROWS_FLAG);
  if (!rows.ok) return rows;
  const harness = fileOf(harnessTaken, HARNESS_FLAG);
  if (!harness.ok) return harness;
  const dir = parseSpecs(harnessTaken.rest);
  if (!dir.ok) return dir;
  const locations = { catalogue: catalogue.value, rows: rows.value, harness: harness.value };
  return { ok: true, kind: 'specs', dir: dir.value, locations };
}
