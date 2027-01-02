import { handoff, evidenceLines } from './trials.ts';
import { inspectTargets, targetCounts } from './targets.ts';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type {
  JobFault,
  JobPass,
  JobPassPorts,
  JobPlugin,
  PassPlan,
} from '@better-effect/zf-job-contract';
import { sayOnce } from '@better-effect/zf-job-contract';
import {
  learningWindowOf as windowOf,
  learningReported as reported,
} from '@better-effect/zf-process-rules';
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
    return { window, changedRows, ...targets, ...archives };
  });
}
function canPublish(pass: JobPass): Op<boolean> {
  return op('learning-still-held')(
    async (ctx) => pass.mayGoOn() && (!pass.stillHeld || (await ctx.use(pass.stillHeld()))),
  );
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
    const notes = await ctx.use(tracker.comments(tracking));
    const prior = windowOf(notes, revision, options.since, pass.startedAt);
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
    if (!(await ctx.use(canPublish(pass)))) return quiet('Lease ended before publication');

    await ctx.use(
      sayOnce(ports, {
        item: tracking,
        firstLine: header,
        lines: [
          summary,
          discoveryLine(rows),
          ...(recovered.length > 0 ? ['Recovered orders'] : []),
          `Threads ${touched.join(' ')}`,
          `Targets ${stamps.join(' ')}`,
        ],
      }),
    );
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

    const fresh = await ctx.use(tracker.comments(tracking));
    if (!(await ctx.use(canPublish(pass)))) return quiet('Lease ended before handoff');
    const data = {
      notes: fresh,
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
    const report = reported(fresh, header, key);
    if (report === undefined)
      return ctx.use(
        handoff(ports, pass, data, { since, until, summary, rows, targets: inspected }),
      );
    await ctx.use(
      sayOnce(ports, {
        item: tracking,
        firstLine: `LEARNING COVERAGE ${revision} ${since} ${until} ${key} report=${String(report)}`,
        lines: [
          summary,
          `Orders ${orderKeys(orders).join(' ')}`,
          ...evidenceLines(data, ports.comparison, report),
        ],
      }),
    );
    return quiet(summary);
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
