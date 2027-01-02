import { handoff } from './trials.ts';
import { canPublish } from './records.ts';
import { settle, sealedWindow, beginWindow } from './settle.ts';
import { inspectTargets, targetCounts, withKnownTargets } from './targets.ts';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type {
  JobFault,
  JobPass,
  JobPassPorts,
  JobPlugin,
  PassPlan,
} from '@better-effect/zf-job-contract';
import { learningRecords, sayOnce } from '@better-effect/zf-job-contract';
import { learningWindowOf as windowOf } from '@better-effect/zf-process-rules';
import type { TrackerComment } from '@better-effect/zf-model';
import type { Evidence } from './history.ts';
import type { Selection } from './archives.ts';
import type { TargetChanges } from './targets.ts';
import { isoOf } from '@better-effect/zf-model';
import { selectArchives, orderKeys } from './archives.ts';
import { inWindow, discoveryLine, previousDiscoveries } from './selection.ts';
import { coverage, digest } from './history.ts';
import {
  learningSettings as settings,
  learningPromptRevision as promptRevision,
  learningOptionProblems as optionProblems,
} from '@better-effect/zf-job-contract';
import type { LearningSettings as Settings } from '@better-effect/zf-job-contract';

function quiet(summary: string): PassPlan {
  return { kind: 'done', summary };
}
type Window = ReturnType<typeof windowOf>;
interface Scan {
  readonly window: Window;
  readonly changed: readonly TrackerComment[];
  readonly tracking: number;
}
interface Inputs extends TargetChanges, Selection {
  readonly changedRows: readonly Evidence[];
  readonly window: Window;
}

function readInputs(ports: JobPassPorts, pass: JobPass, scan: Scan): Op<Inputs, JobFault> {
  return op<{ errors: JobFault }>('learning-inputs')(async (ctx) => {
    const { window, changed, tracking } = scan;
    const changedRows = inWindow(changed, ports.setup.repository, window, tracking);
    const targets = await ctx.use(inspectTargets(ports, changedRows, window, pass.mayGoOn));
    const sources = [...changedRows, ...targets.inspected.flatMap((t) => t.origins)];
    const archives = await ctx.use(selectArchives(ports, window, sources, pass.mayGoOn));
    if (window.awaitingArchives && archives.recovered.length === 0 && pass.mayGoOn()) {
      const availableWindow = {
        ...window,
        until: isoOf(Math.floor(pass.startedAt / 1000) * 1000),
        pending: false,
        frozen: undefined,
        awaitingArchives: false,
      };
      return ctx.use(readInputs(ports, pass, { ...scan, window: availableWindow }));
    }
    return {
      window,
      changedRows,
      ...withKnownTargets(targets, archives.recovered, window.targets, ports.setup.repository),
      ...archives,
    };
  });
}
function orderLineOf(orders: Selection['orders']): string {
  const keys = orderKeys(orders);
  return keys.length === 0 ? 'Orders -' : `Orders ${keys.join(' ')}`;
}
function discoveries(recovered: readonly Evidence[]): readonly string[] {
  return recovered.length > 0 ? ['Recovered orders'] : [];
}
function learn(
  ports: JobPassPorts,
  pass: JobPass,
  options: Settings,
  revision: string,
): Op<PassPlan, JobFault> {
  return op<{ errors: JobFault }>('learning-read')(async (ctx) => {
    const { tracker } = ports;
    const { tracking } = options;
    const notes = learningRecords(await ctx.use(tracker.comments(tracking)));
    const prior = windowOf(notes, revision, options.since, pass.startedAt);
    const completed = await ctx.use(
      settle(ports, pass, { notes, ids: prior.pendingIds, tracking }),
    );
    if (completed !== undefined) return quiet(completed);
    if (Date.parse(prior.until) <= Date.parse(prior.since)) return quiet(coverage([]));
    const changed = await ctx.use(tracker.changedComments(isoOf(Date.parse(prior.since) - 1000)));
    const { window, changedRows, orders, recovered, inspected, stamps } = await ctx.use(
      readInputs(ports, pass, { window: prior, changed, tracking }),
    );
    const { since, until, pending } = window;
    const rows = [...changedRows, ...recovered];
    const empty = rows.length + inspected.length === 0;
    if (empty && !pending) return quiet(coverage(rows));
    const key = digest([revision, since, until, rows, orders, inspected]);
    const header = `LEARNING WINDOW ${revision} ${since} ${until} ${key}`;
    const touched = [...new Set(rows.flatMap((r) => [r.source, ...r.targets]))];
    const summary = targetCounts(rows, inspected);
    const orderLine = orderLineOf(orders);
    const windowLines = sealedWindow([
      header,
      summary,
      discoveryLine(rows),
      ...discoveries(recovered),
      `Threads ${touched.join(' ')}`,
      `Targets ${stamps.join(' ')}`,
      orderLine,
    ]);
    const data = {
      notes,
      header,
      tracking,
      key,
      revision,
      orders,
      sources: [
        ...rows,
        ...inspected.flatMap((t) => t.origins),
        ...previousDiscoveries(window.earliest),
      ],
    };
    const resumed = await ctx.use(
      beginWindow(ports, pass, { ...data, ids: prior.pendingIds }, windowLines),
    );
    if (resumed !== undefined) return quiet(resumed);
    if (!pass.mayGoOn()) return quiet('Lease ended after collecting evidence');
    if (empty)
      await ctx.use(
        sayOnce(ports, {
          item: tracking,
          firstLine: `LEARNING REPORT ${key}`,
          lines: [
            'Excluded: All inputs changed during this window. Revisit edits in the next window.',
          ],
        }),
      );

    const fresh = learningRecords(await ctx.use(tracker.comments(tracking)));
    if (!(await ctx.use(canPublish(pass)))) return quiet('Lease ended before handoff');
    const updated = windowOf(fresh, revision, options.since, pass.startedAt);
    const result = await ctx.use(
      settle(ports, pass, { notes: fresh, ids: updated.pendingIds, tracking }),
    );
    if (result !== undefined) return quiet(result);
    return ctx.use(
      handoff(
        ports,
        pass,
        { ...data, notes: fresh },
        { since, until, summary, rows, targets: inspected },
      ),
    );
  });
}
function prepare(ports: JobPassPorts, pass: JobPass): Op<PassPlan, JobFault> {
  return op<{ errors: JobFault }>('learning-prepare')(async (ctx) => {
    const options = settings(ports.setup.options);
    if (!options) return quiet('Review learning is unconfigured');
    const revision = await ctx.use(promptRevision(ports, options));
    if (revision === undefined) return quiet('Prompt evidence unavailable');
    return ctx.use(learn(ports, pass, options, revision));
  });
}
export const reviewLearningJob: JobPlugin = Object.freeze({
  name: 'review-learning',
  fallbackMinutes: 360,
  model: Object.freeze({ phrase: 'review historical findings' }),
  prepare,
  optionProblems,
});
