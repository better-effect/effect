import { parseEndLine, parseStartLine } from '@better-effect/zf-process-rules';
import type { ParsedMarker } from '@better-effect/zf-process-rules';
import { DAY_MS, EVENT_LIMIT } from '../config.ts';
import { digits } from './texts.ts';
import { timeOf } from './order.ts';
import type { BoardComment, BoardEvent, BoardEventKind, MarkedComment } from './types.ts';

interface Described {
  readonly kind: BoardEventKind;
  readonly worker: string;
  readonly fields: string;
}

function describeMarker(marker: ParsedMarker): Described {
  if (marker.kind === 'claim') {
    const fields = [marker.stage, marker.step].filter((part) => part !== undefined).join(' · ');
    return { kind: 'CLAIM', worker: marker.worker, fields };
  }
  if (marker.kind === 'released') {
    return {
      kind: 'RELEASED',
      worker: marker.worker,
      fields: `${marker.stage} · ${marker.reason}`,
    };
  }
  const tokens = `${typeof marker.tokens === 'number' ? digits(marker.tokens) : marker.tokens} tokens`;
  const fields = `${marker.outcome} · off-path ${String(marker.offPath)} · ${tokens}`;
  return { kind: 'TRACE', worker: marker.worker, fields };
}

function describeLine(comment: BoardComment): Described | undefined {
  const start = parseStartLine(comment.body);
  if (start !== undefined) {
    const fields = `${String(start.slots.length)} slots`;
    return { kind: 'CONTRIBUTE START', worker: start.startId, fields };
  }
  const end = parseEndLine(comment.body);
  if (end === undefined) return undefined;
  const fields = `${end.reason}${end.cap ? ` --${end.cap.flag} ${String(end.cap.current)} / ${String(end.cap.configured)}` : ''} · runs ${String(end.runs)}`;
  return { kind: 'CONTRIBUTE END', worker: end.startId, fields };
}

function eventOf(comment: BoardComment, described: Described): BoardEvent {
  return {
    at: comment.createdAt,
    author: comment.author,
    issue: comment.issue,
    url: comment.url,
    ...described,
  };
}

export function markerEvent(entry: MarkedComment): BoardEvent {
  return eventOf(entry.comment, describeMarker(entry.marker));
}

export function boardEvents(
  marked: readonly MarkedComment[],
  sweepComments: readonly BoardComment[],
  now: number,
): readonly BoardEvent[] {
  const fromMarkers = marked.map(markerEvent);
  const fromLines = sweepComments.flatMap((comment) => {
    const described = describeLine(comment);
    return described === undefined ? [] : [eventOf(comment, described)];
  });
  return [...fromMarkers, ...fromLines]
    .filter((event) => timeOf(event.at) >= now - DAY_MS)
    .toSorted((a, b) => timeOf(b.at) - timeOf(a.at))
    .slice(0, EVENT_LIMIT);
}
