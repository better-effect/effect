import { op } from '@better-effect/kernel';
import { sayOnce } from '@better-effect/zf-job-contract';
import { attempt } from '@better-effect/zf-model';
import type { QueueState } from '@better-effect/zf-model';
import type { Op } from '@better-effect/kernel';
import type { JobFault, JobPassPorts } from '@better-effect/zf-job-contract';
import type { TrackerComment } from '@better-effect/zf-model';
import type { MergeGroupRun } from '@better-effect/zf-ports';
import type { Counted } from './cause-count.ts';

export interface Link {
  readonly causes: readonly number[];
  readonly at: string;
}

export interface LinkRuns {
  readonly runs: readonly MergeGroupRun[];
  readonly counted: readonly Counted[];
}

const LINK = Object.freeze(
  /^This pull request left the merge queue at (\S+) for (a cause|causes) on main: (#[1-9]\d*(?:, #[1-9]\d*)*)\.$/u,
);
export function linkOf(comments: readonly TrackerComment[]): Link | undefined {
  for (const comment of comments
    .filter((c) => c.trusted)
    .toSorted((a, b) =>
      Date.parse(b.createdAt) === Date.parse(a.createdAt)
        ? b.id - a.id
        : Date.parse(b.createdAt) - Date.parse(a.createdAt),
    )) {
    const [, at, word, list] = LINK.exec(comment.body.split(/\r?\n/u, 1)[0] ?? '') ?? [];
    if (at === undefined || list === undefined || !Number.isFinite(Date.parse(at))) continue;
    const causes = list.split(', ').map((n) => Number(n.slice(1)));
    if (
      (word === 'a cause') === (causes.length === 1) &&
      causes.every((number, i) => Number.isSafeInteger(number) && number > (causes[i - 1] ?? 0))
    )
      return { at, causes };
  }
  return undefined;
}

export function ejection(queue: QueueState): string | undefined {
  if (queue.entry !== null || queue.state !== 'OPEN') return undefined;
  const [last, previous] = queue.events.toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at));
  if (
    last?.kind !== 'removed' ||
    (last.reason !== 'failed_checks' && last.reason !== 'checks_timed_out') ||
    previous === undefined ||
    Date.parse(previous.at) >= Date.parse(last.at)
  )
    return undefined;
  return last.at;
}

export function ejectingRunOf(
  queue: QueueState,
  pr: number,
  runs: readonly MergeGroupRun[],
): MergeGroupRun | undefined {
  const at = ejection(queue);
  if (at === undefined) return undefined;
  const added = Math.max(
    ...queue.events.filter((e) => e.kind === 'added').map((e) => Date.parse(e.at)),
  );
  if (!Number.isFinite(added)) return undefined;
  const end = Date.parse(at);
  const stay = runs.filter(
    (r) =>
      r.pull === pr &&
      Date.parse(r.startedAt) > added &&
      Date.parse(r.startedAt) < end + 1000 - (end % 1000),
  );
  const starts = new Set(stay.map((r) => Math.floor(Date.parse(r.startedAt) / 1000)));
  if (
    starts.has(Math.floor(end / 1000)) ||
    starts.size !== stay.length ||
    new Set(stay.map((r) => r.headSha)).size !== stay.length
  )
    return undefined;
  const latest = stay.toSorted((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))[0];
  return latest?.state === 'failed' ? latest : undefined;
}
interface Candidate {
  readonly pr: number;
  readonly runs: readonly MergeGroupRun[];
  readonly byRun: ReadonlyMap<number, readonly number[]>;
}
function postLink(ports: JobPassPorts, { pr, runs, byRun }: Candidate): Op<boolean, JobFault> {
  return op<{ errors: JobFault }>('main-care-link')(async (ctx) => {
    const queue = await ctx.use(ports.tracker.queueState(pr));
    const run = ejectingRunOf(queue, pr, runs);
    const at = ejection(queue);
    if (run === undefined || at === undefined) return false;
    const fresh = byRun.get(run.id);
    if (fresh === undefined || fresh.length === 0) return false;
    const prior = linkOf(await ctx.use(ports.tracker.comments(pr)));
    const causes = [...new Set([...fresh, ...(prior?.at === at ? prior.causes : [])])].toSorted(
      (a, b) => a - b,
    );
    const list = causes.map((n) => `#${String(n)}`).join(', ');
    const word = causes.length === 1 ? 'a cause' : 'causes';
    return (
      (await ctx.use(
        sayOnce(ports, {
          item: pr,
          firstLine: `This pull request left the merge queue at ${at} for ${word} on main: ${list}.`,
          lines: [
            `Run: https://github.com/${ports.setup.repository}/actions/runs/${String(run.id)}`,
            `A new try can fail again until the repair of ${list} is on main. This comment asks for no answer.`,
          ],
        }),
      )) === 'said'
    );
  });
}
export const linkEjected: (
  ports: JobPassPorts,
  causes: ReadonlyMap<string, number>,
  runs: LinkRuns,
) => Op<readonly string[], JobFault> = (ports, causes, { runs, counted }) =>
  op<{ errors: JobFault }>('main-care-links')(async (ctx) => {
    const byRun = new Map(
      counted.map(({ run, keys }) => [run.id, keys.flatMap((k) => causes.get(k.key) ?? [])]),
    );
    const pulls = new Set(
      counted.filter(({ run }) => (byRun.get(run.id)?.length ?? 0) > 0).map(({ run }) => run.pull),
    );
    if (pulls.size === 0) return [];
    const { board } = await ctx.use(ports.board(ports.clock.now()));
    let linked = 0;
    let missed = 0;
    for (const { number: pr } of board.pulls) {
      if (!pulls.has(pr)) continue;
      const result = await ctx.use(attempt(postLink(ports, { pr, runs, byRun })));
      if (result.kind !== 'ok') missed++;
      else if (result.value) linked++;
    }
    return [
      ...(linked > 0 ? [`linked ${String(linked)} to a cause`] : []),
      ...(missed > 0 ? [`${String(missed)} not read for a link`] : []),
    ];
  });
