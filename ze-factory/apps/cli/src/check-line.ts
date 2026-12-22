import { timeout, orElse } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { CHECK_LIMIT_MS } from '@better-effect/zf-model';

export type CheckID =
  | '1'
  | '1b'
  | '1c'
  | '2'
  | '2b'
  | '3'
  | '4'
  | '4b'
  | '4c'
  | '5'
  | '6'
  | '7'
  | '7b'
  | '7c'
  | '8'
  | '8b'
  | '9'
  | '10'
  | '11'
  | '12'
  | '12b'
  | '13';
export type CheckLevel = 'OK' | 'WARN' | 'FAIL';
export interface CheckLine {
  readonly id: CheckID;
  readonly name: string;
  readonly level: CheckLevel;
  readonly detail: string;
  readonly fix: string | undefined;
  readonly stops: boolean;
}
export interface Failing {
  readonly message: string;
}

export function lineOf(
  id: CheckID,
  name: string,
  level: CheckLevel,
  detail: string,
  fix?: string,
): CheckLine {
  return { id, name, level, detail, fix, stops: level === 'FAIL' };
}

export function firstLine(text: string): string {
  return (
    text
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line !== '') ?? text
  );
}

export function constant<A>(name: string, value: A): Op<A> {
  return op(name)(async () => Promise.resolve(value));
}

export function limitText(): string {
  return `${String(CHECK_LIMIT_MS / 1000)} s`;
}

export function lateLine(id: CheckID, name: string, level: CheckLevel = 'FAIL'): CheckLine {
  return lineOf(id, name, level, `${name} did not answer in ${limitText()}`);
}

export function within<A>(work: Op<A>, late: A): Op<A> {
  return timeout(work, CHECK_LIMIT_MS, { orElse: () => constant('check-late', late) });
}

export function checked<E extends Failing>(
  id: CheckID,
  name: string,
  work: Op<CheckLine, E>,
  fix?: string,
): Op<CheckLine> {
  const failed = orElse(work, (error) =>
    constant('check-failed', lineOf(id, name, 'FAIL', firstLine(error.message), fix)),
  );
  return within(failed, lateLine(id, name));
}
