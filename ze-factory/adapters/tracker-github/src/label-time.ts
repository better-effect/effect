import { op } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import type { TrackerError } from '@better-effect/zf-model';
import type { IssueTrackerPort, LabelTimes } from '@better-effect/zf-ports';
import type { GhTools } from './gh-tools.ts';
import { decodeAll } from './tracker-decode.ts';

interface LabelEvent {
  readonly event: string;
  readonly name: string;
  readonly at: string;
}

function readEvent(row: unknown): LabelEvent | undefined {
  if (!isRecord(row) || typeof row['event'] !== 'string') return undefined;
  const { event, label, created_at: at } = row;
  if (event !== 'labeled' && event !== 'unlabeled') return { event, name: '', at: '' };
  if (
    !isRecord(label) ||
    typeof label['name'] !== 'string' ||
    typeof at !== 'string' ||
    !Number.isFinite(Date.parse(at))
  )
    return undefined;
  return { event, name: label['name'], at };
}

export function labelTimesOf(tools: GhTools): IssueTrackerPort['labelTimes'] {
  return (n, label) =>
    op<{ errors: TrackerError }>('label-times')(async (ctx): Promise<LabelTimes> => {
      const path = `${tools.api}/issues/${String(n)}/events?per_page=100`;
      const events = await ctx.use(
        tools.pagedRows('label-times', path, (lines) => decodeAll(lines, readEvent)),
      );
      const latest = (event: string): string | undefined =>
        events
          .filter((e) => e.name === label && e.event === event)
          .map((e) => e.at)
          .toSorted((a, b) => Date.parse(b) - Date.parse(a))[0];
      return { on: latest('labeled'), off: latest('unlabeled') };
    });
}
