import { bouncesOf } from './bounces.ts';
import { inWindow } from './events.ts';
import { noRunIDCount, runEndsOf, unpostedCount } from './runs.ts';
import type { RunReport, ReportInput } from './report-types.ts';
import { causesOf, heavyOf, ordersOf, roundsOf, skipsOf, timesOf, tokensOf } from './sections.ts';
import { verdictsOf } from './verdicts.ts';

export function buildReport(input: ReportInput): RunReport {
  const events = inWindow(input.events, input.from);
  const ends = runEndsOf(events);
  const folders = ends.flatMap((end) => {
    const folder = input.folders.get(end.runID);
    return folder === undefined ? [] : [folder];
  });
  return {
    from: input.from,
    to: input.to,
    ends,
    orders: ordersOf(ends, input.folders),
    causes: causesOf(ends),
    times: timesOf(ends, input.folders),
    rounds: roundsOf(folders),
    verdicts: verdictsOf(ends, input.folders),
    bounces: bouncesOf(ends, input.folders),
    tokens: tokensOf(ends, input.folders),
    heavy: heavyOf(events),
    skips: skipsOf(events),
    unreadable:
      input.unreadable +
      noRunIDCount(events) +
      folders.reduce((total, folder) => total + folder.unreadable, 0),
    unposted: unpostedCount(events),
  };
}
