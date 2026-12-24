import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { HarnessTelemetry } from '@better-effect/zf-harness-contract/otel';
import { parseLine } from '@better-effect/zf-harness-contract/otel';
import type { SessionTelemetry } from './model.ts';
import { logRecordsOf } from './otlp.ts';
import { scanWindow } from './scan.ts';
import { SERVER_SERVICE, stallOf, TOOL_SPAN_PREFIX } from './server.ts';
import { sessionSpansOf, slowestSpans, toolSpansIn } from './slow.ts';
import type { SlowExtras, SlowSpan, StallMark } from './slow.ts';

type Extras = Readonly<Record<string, SlowExtras>>;

function addStalls(parsed: unknown, since: number, stalls: StallMark[]): void {
  for (const record of logRecordsOf(parsed)) {
    const millis = record.time >= since ? stallOf(record) : undefined;
    if (millis !== undefined) stalls.push({ time: record.time, millis });
  }
}

function isWanted(line: string, sessions: readonly SessionTelemetry[]): boolean {
  return (
    line.includes(TOOL_SPAN_PREFIX) ||
    sessions.some((session) => line.includes(session.key.sessionID))
  );
}

function addSpans(
  services: readonly string[],
  line: string,
  parsed: unknown,
  sessions: readonly SessionTelemetry[],
  spans: Map<string, SlowSpan[]>,
): void {
  const tools = line.includes(TOOL_SPAN_PREFIX);
  for (const session of sessions) {
    const id = session.key.sessionID;
    const own = line.includes(id) ? sessionSpansOf(services, parsed, id) : [];
    const served = tools ? toolSpansIn(parsed, session.firstEventAt, session.lastEventAt) : [];
    spans.get(id)?.push(...own, ...served);
  }
}

function extrasOf(
  sessions: readonly SessionTelemetry[],
  stalls: readonly StallMark[],
  spans: ReadonlyMap<string, readonly SlowSpan[]>,
): Extras {
  return Object.fromEntries(
    sessions.map((session) => [
      session.key.sessionID,
      {
        stalls: stalls.filter(
          (stall) => stall.time >= session.firstEventAt && stall.time <= session.lastEventAt,
        ),
        spans: slowestSpans(spans.get(session.key.sessionID) ?? []),
      },
    ]),
  );
}

export function slowExtrasOf(
  entries: readonly HarnessTelemetry[],
  directory: string,
  since: number,
  sessions: readonly SessionTelemetry[],
): Op<Extras> {
  const services = entries.flatMap((entry) =>
    entry.traces === undefined ? [] : [entry.traces.service],
  );
  return op('slow-extras')(async (ctx) => {
    const stalls: StallMark[] = [];
    const spans = new Map<string, SlowSpan[]>(
      sessions.map((session) => [session.key.sessionID, []]),
    );
    await ctx.use(
      scanWindow(
        directory,
        since,
        (line) => {
          if (line.includes(SERVER_SERVICE)) addStalls(parseLine(line), since, stalls);
        },
        (line) => {
          if (isWanted(line, sessions)) addSpans(services, line, parseLine(line), sessions, spans);
        },
      ),
    );
    return extrasOf(sessions, stalls, spans);
  });
}
