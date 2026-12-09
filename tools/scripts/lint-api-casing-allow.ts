import path from 'node:path';
import { err, ok } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { isRecord } from '@better-effect/kernel/guards';
import { hasFile, readJsonFile } from './airlocks/casing-allow-io.ts';
import { CASING_ALLOW_FILE, CasingAllowError } from './lint-api-casing-allow-error.ts';

export { CASING_ALLOW_FILE };

export const CALENDAR_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

export const MONTH_LENGTHS: readonly number[] = Object.freeze([
  0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31,
]);

export interface CasingException {
  readonly file: string;
  readonly name: string;
  readonly reason: string;
  readonly expires: string;
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function isLeapYear(year: number): boolean {
  return year % 400 === 0 || (year % 4 === 0 && year % 100 !== 0);
}

function isCalendarDay(text: string): boolean {
  const match = CALENDAR_DAY.exec(text);
  if (match === null) return false;
  const yearText = match[1];
  const monthText = match[2];
  const dayText = match[3];
  if (yearText === undefined || monthText === undefined || dayText === undefined) return false;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const length = MONTH_LENGTHS[month] ?? 0;
  const days = month === 2 && isLeapYear(year) ? length + 1 : length;
  return day >= 1 && day <= days;
}

function entryError(index: number, problem: string): CasingAllowError {
  return new CasingAllowError({
    message: `${CASING_ALLOW_FILE}: entry ${String(index)} ${problem}`,
  });
}

function toException(value: unknown, index: number): Result<CasingException, CasingAllowError> {
  const { file, name, reason, expires } = isRecord(value) ? value : {};
  if (!isText(file) || !isText(name) || !isText(reason) || !isText(expires)) {
    return err(entryError(index, 'needs the non-empty strings file, name, reason and expires'));
  }
  if (!isCalendarDay(expires)) {
    return err(
      entryError(index, `has expires "${expires}", which is no calendar day as YYYY-MM-DD`),
    );
  }
  return ok({ file, name, reason, expires });
}

function appendEntry(
  collected: Result<readonly CasingException[], CasingAllowError>,
  value: unknown,
  index: number,
): Result<readonly CasingException[], CasingAllowError> {
  if (collected.kind !== 'ok') return collected;
  const entry = toException(value, index);
  if (entry.kind !== 'ok') return entry;
  const repeated = collected.value.some(
    (seen) => seen.file === entry.value.file && seen.name === entry.value.name,
  );
  if (repeated) {
    return err(entryError(index, `repeats ${entry.value.name} of ${entry.value.file}`));
  }
  return ok([...collected.value, entry.value]);
}

export function readExceptions(root: string): Result<readonly CasingException[], CasingAllowError> {
  const file = path.join(root, CASING_ALLOW_FILE);
  if (!hasFile(file)) return ok([]);
  const list = readJsonFile(file);
  if (list.kind !== 'ok') return list;
  if (!Array.isArray(list.value)) {
    return err(new CasingAllowError({ message: `${CASING_ALLOW_FILE} holds no array` }));
  }
  const empty: Result<readonly CasingException[], CasingAllowError> = ok([]);
  const entries: readonly unknown[] = list.value;
  return entries.reduce(appendEntry, empty);
}
