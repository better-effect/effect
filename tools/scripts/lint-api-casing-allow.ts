// The dated exception list of `lint:api/casing` (DL-152): names that break the casing today and are
// tolerated until a day, each with the reason that says who removes the entry.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

/** Where the list is, from the root of the repository. */
export const CASING_ALLOW_FILE = 'tools/scripts/lint-api-casing-allow.json';

const MIDNIGHT_UTC = 'T00:00:00Z';
const DAY_LENGTH = 'YYYY-MM-DD'.length;

/** One tolerated name. */
export interface CasingException {
  readonly file: string;
  readonly name: string;
  readonly reason: string;
  /** The last day the entry holds, as `YYYY-MM-DD`. */
  readonly expires: string;
}

/** The list cannot be used; the message names the file and, for a bad entry, its index. */
export class CasingAllowError extends Error {
  override readonly name = 'CasingAllowError';
}

type Json = Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function isCalendarDay(text: string): boolean {
  const read = new Date(`${text}${MIDNIGHT_UTC}`);
  return !Number.isNaN(read.getTime()) && read.toISOString().slice(0, DAY_LENGTH) === text;
}

function entryError(index: number, problem: string): CasingAllowError {
  return new CasingAllowError(`${CASING_ALLOW_FILE}: entry ${String(index)} ${problem}`);
}

function toException(value: unknown, index: number): CasingException {
  const { file, name, reason, expires } = isRecord(value) ? value : {};
  if (!isText(file) || !isText(name) || !isText(reason) || !isText(expires)) {
    throw entryError(index, 'needs the non-empty strings file, name, reason and expires');
  }
  if (!isCalendarDay(expires)) {
    throw entryError(index, `has expires "${expires}", which is no calendar day as YYYY-MM-DD`);
  }
  return { file, name, reason, expires };
}

function parsedList(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new CasingAllowError(`${CASING_ALLOW_FILE} cannot be read as JSON`, { cause: error });
  }
}

/** The entries of the list under `root`; a root without the file has none. */
export function readExceptions(root: string): readonly CasingException[] {
  const file = path.join(root, CASING_ALLOW_FILE);
  if (!existsSync(file)) return [];
  const list = parsedList(file);
  if (!Array.isArray(list)) throw new CasingAllowError(`${CASING_ALLOW_FILE} holds no array`);
  const seen = new Set<string>();
  return list.map((value: unknown, index) => {
    const entry = toException(value, index);
    const pair = JSON.stringify([entry.file, entry.name]);
    if (seen.has(pair)) throw entryError(index, `repeats ${entry.name} of ${entry.file}`);
    seen.add(pair);
    return entry;
  });
}
