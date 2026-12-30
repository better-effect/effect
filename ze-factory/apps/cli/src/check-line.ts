import { map, orElse, timeout } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { CHECK_LIMIT_MS, DEFAULT_START_CHECKS } from '@better-effect/zf-model';
import type { StartChecksConfig } from '@better-effect/zf-model';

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
  | '10b'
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
  readonly outage?: true;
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

export function softenedLine(line: CheckLine): CheckLine {
  return line.level === 'FAIL' ? { ...line, level: 'WARN', stops: false } : line;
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

export interface CheckLimit {
  readonly ms: number;
  readonly retries: number;
  readonly rateLimitMs?: number;
  readonly say?: (line: string) => void;
}

export interface CheckLimits {
  readonly general: CheckLimit;
  readonly fetch: CheckLimit;
  readonly telemetry: CheckLimit;
}

export const SHORT_LIMIT: CheckLimit = Object.freeze({ ms: CHECK_LIMIT_MS, retries: 0 });

const MS_A_SECOND = 1000;
const MS_A_MINUTE = 60_000;

export function limitsOf(config: { readonly startChecks?: StartChecksConfig }): CheckLimits {
  const section = config.startChecks ?? DEFAULT_START_CHECKS;
  const limit = (seconds: number): CheckLimit => ({
    ms: seconds * MS_A_SECOND,
    retries: section.retries,
  });
  const rateLimitMs = (section.rateLimitMinutes ?? 0) * MS_A_MINUTE;
  return {
    general: { ...limit(section.limitSeconds), rateLimitMs },
    fetch: limit(section.fetchSeconds),
    telemetry: limit(section.telemetrySeconds),
  };
}

export function limitText(limit: CheckLimit = SHORT_LIMIT): string {
  return `${String(limit.ms / MS_A_SECOND)} s`;
}

export function lateLine(
  id: CheckID,
  name: string,
  level: CheckLevel = 'FAIL',
  limit: CheckLimit = SHORT_LIMIT,
): CheckLine {
  return lineOf(id, name, level, `${name} did not answer in ${limitText(limit)}`);
}

export function within<A>(work: Op<A>, late: A, limit: CheckLimit = SHORT_LIMIT): Op<A> {
  return op('check-within')(async (ctx) => {
    for (let attempt = 0; ; attempt += 1) {
      const done = await ctx.use(
        timeout(
          map(work, (value) => ({ late: false as const, value })),
          limit.ms,
          { orElse: () => constant('check-late', { late: true as const }) },
        ),
      );
      if (!done.late) return done.value;
      if (attempt >= limit.retries) return late;
    }
  });
}

export function checked<E extends Failing>(
  id: CheckID,
  name: string,
  work: Op<CheckLine, E>,
  fix?: string,
  limit: CheckLimit = SHORT_LIMIT,
): Op<CheckLine> {
  const failed = orElse(work, (error) =>
    constant('check-failed', lineOf(id, name, 'FAIL', firstLine(error.message), fix)),
  );
  return within(failed, lateLine(id, name, 'FAIL', limit), limit);
}
