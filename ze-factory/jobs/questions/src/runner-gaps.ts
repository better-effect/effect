import { HOUR_MS } from '@better-effect/zf-model';
import type { TrackerComment } from '@better-effect/zf-model';
import { parseEndLine, parseStartLine } from '@better-effect/zf-process-rules';
interface Gap {
  readonly from: number;
  readonly until: number;
}
function windows(comments: readonly TrackerComment[]) {
  const ends = new Map<string, number>();
  const starts = [];
  for (const c of comments) {
    if (!c.trusted) continue;
    const start = parseStartLine(c.body);
    if (start) {
      starts.push(start);
      continue;
    }
    const end = parseEndLine(c.body);
    if (end && end.reason !== 'crash') ends.set(end.startId, Date.parse(end.at));
  }
  return { starts, ends };
}
export function runnerGapsOf(comments: readonly TrackerComment[], from: number): readonly Gap[] {
  const { starts, ends } = windows(comments);
  const gaps: Gap[] = [];
  let covered: number | undefined;
  for (const start of starts.toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    const at = Date.parse(start.at);
    const until = Math.max(at, Date.parse(start.beat ?? start.at), ends.get(start.startId) ?? at);
    if (covered !== undefined && at - covered > HOUR_MS) gaps.push({ from: covered, until: at });
    covered = Math.max(covered ?? from, until);
  }
  return gaps.toSorted((a, b) => b.until - b.from - (a.until - a.from)).slice(0, 3);
}
