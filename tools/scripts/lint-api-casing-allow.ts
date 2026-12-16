import { existsSync } from 'node:fs';
import path from 'node:path';
import { err, ok } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { readJsonFileSync } from '@better-effect/tools-io/script-io';
import { CASING_ALLOW_FILE, CasingAllowError } from './lint-api-casing-allow-error.ts';
import { isRecord } from '@better-effect/kernel/guards';

export { CASING_ALLOW_FILE };

const MIDNIGHT_UTC = 'T00:00:00Z';
const DAY_LENGTH = 'YYYY-MM-DD'.length;

export interface CasingException {
  readonly file: string;
  readonly name: string;
  readonly reason: string;
  readonly expires: string;
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function isCalendarDay(text: string): boolean {
  const read = new Date(`${text}${MIDNIGHT_UTC}`);
  return !Number.isNaN(read.getTime()) && read.toISOString().slice(0, DAY_LENGTH) === text;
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
  if (!existsSync(file)) return ok([]);
  const list = readJsonFileSync(file, CASING_ALLOW_FILE);
  if (list.kind === 'failure') {
    return err(new CasingAllowError({ message: `${CASING_ALLOW_FILE} cannot be read as JSON` }));
  }
  if (list.kind !== 'ok') return list;
  if (!Array.isArray(list.value)) {
    return err(new CasingAllowError({ message: `${CASING_ALLOW_FILE} holds no array` }));
  }
  const entries: readonly unknown[] = list.value;
  let collected: Result<readonly CasingException[], CasingAllowError> = ok([]);
  for (const [index, value] of entries.entries()) {
    collected = appendEntry(collected, value, index);
    if (collected.kind !== 'ok') return collected;
  }
  return collected;
}
