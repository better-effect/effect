import { op, run } from '@better-effect/kernel';
import type { Clock, Op } from '@better-effect/kernel';
import type { StateError } from '@better-effect/zf-model/internal/errors.ts';
import { isoOf } from '@better-effect/zf-model/internal/model.ts';
import type { JSONValue } from '@better-effect/zf-model/internal/model.ts';
import type { Log, LogEvent } from '@better-effect/zf-ports/internal/log.ts';

export const MASK = '***';
export const SECRET_KEY: Readonly<RegExp> = Object.freeze(
  /(?:KEY|TOKEN|SECRET|Key|Token|Secret)$/u,
);

export interface LogInput {
  readonly append: (line: string) => Op<void, StateError>;
  readonly clock: Clock;
  readonly out: (line: string) => void;
  readonly err: (line: string) => void;
}

export interface FlushableLog extends Log {
  flush: () => Op<void>;
}

function maskedDetail(
  detail: Readonly<Record<string, JSONValue>>,
): Readonly<Record<string, JSONValue>> {
  return Object.fromEntries(
    Object.entries(detail).map(([key, value]) => [key, SECRET_KEY.test(key) ? MASK : value]),
  );
}

export function eventLine(at: string, event: LogEvent): string {
  return JSON.stringify({
    at,
    slot: event.slot,
    runId: event.runId,
    event: event.event,
    detail: event.detail === undefined ? undefined : maskedDetail(event.detail),
  });
}

export function makeLog(input: LogInput): FlushableLog {
  let tail: Promise<void> = Promise.resolve();
  const appendAfter = async (previous: Promise<void>, line: string): Promise<void> => {
    await previous;
    const written = await run(input.append(line));
    if (written.kind === 'ok') return;
    const why = written.kind === 'failure' ? written.error.message : written.kind;
    input.err(`contribute: the event log was not written: ${why}`);
  };
  return {
    say: (line) => {
      input.out(`contribute: ${line}`);
    },
    line: (who, text) => {
      input.out(`${who}  ${text}`);
    },
    warn: (line) => {
      input.err(line);
    },
    event: (event) => {
      tail = appendAfter(tail, eventLine(isoOf(input.clock.now()), event));
    },
    flush: () =>
      op('log-flush')(async () => {
        await tail;
      }),
  };
}
