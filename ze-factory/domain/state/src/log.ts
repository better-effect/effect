import { op, run } from '@better-effect/kernel';
import type { Clock, Op } from '@better-effect/kernel';
import type { StateError, JSONValue } from '@better-effect/zf-model';
import { EVENT_VERSION, isoOf } from '@better-effect/zf-model';
import type { Log, LogEvent } from '@better-effect/zf-ports';
import { maskedRecord, maskedText } from './log-mask.ts';

export interface LogInput {
  readonly append: (line: string) => Op<void, StateError>;
  readonly clock: Clock;
  readonly out: (line: string) => void;
  readonly err: (line: string) => void;
  readonly quiet?: () => boolean;
}

export interface FlushableLog extends Log {
  flush: () => Op<void>;
}

function maskedField(value: string | undefined): string | undefined {
  return value === undefined ? undefined : maskedText(value);
}

export function eventLine(at: string, event: LogEvent): string {
  return JSON.stringify({
    at,
    v: EVENT_VERSION,
    slot: maskedField(event.slot),
    runId: maskedField(event.runId),
    issue: event.issue,
    state: maskedField(event.state),
    event: maskedText(event.event),
    detail: event.detail === undefined ? undefined : maskedRecord(event.detail),
  });
}

export function makeLog(input: LogInput): FlushableLog {
  let tail: Promise<void> = Promise.resolve();
  const appendAfter = async (previous: Promise<void>, line: string): Promise<void> => {
    await previous;
    const written = await run(input.append(line));
    if (written.kind === 'ok') return;
    const why = written.kind === 'failure' ? written.error.message : written.kind;
    input.err(maskedText(`contribute: the event log was not written: ${why}`));
  };
  const event = (logged: LogEvent): void => {
    tail = appendAfter(tail, eventLine(isoOf(input.clock.now()), logged));
  };
  const printed = (stream: 'out' | 'err', said: string): void => {
    const text = maskedText(said);
    if (input.quiet?.() === true) {
      const detail: Readonly<Record<string, JSONValue>> = { stream, text };
      event({ event: 'console', detail });
    } else if (stream === 'out') {
      input.out(text);
    } else {
      input.err(text);
    }
  };
  return {
    say: (line) => {
      printed('out', `contribute: ${line}`);
    },
    line: (who, text) => {
      printed('out', `${who}  ${text}`);
    },
    warn: (line) => {
      printed('err', line);
    },
    event,
    flush: () =>
      op('log-flush')(async () => {
        await tail;
      }),
  };
}
