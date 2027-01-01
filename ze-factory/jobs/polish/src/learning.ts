import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { learningPromptRevision, learningSettings } from '@better-effect/zf-job-contract';
import type { JobFault, JobInput, JobPassPorts } from '@better-effect/zf-job-contract';
import { attempt } from '@better-effect/zf-model';
import type { TrackerComment } from '@better-effect/zf-model';
import { learningWindowOf, visibleFindingLines } from '@better-effect/zf-process-rules';

function needsPolish(
  report: TrackerComment,
  key: string,
  notes: readonly TrackerComment[],
): boolean {
  const lines = visibleFindingLines(report.body);
  if (
    !lines.some((line) => /^Evidence: \S/u.test(line)) ||
    !lines.some((line) => /^Recommend: \S/u.test(line))
  )
    return false;
  const prefix = `POLISH LEARNING ${key} report=${String(report.id)} `;
  return !notes.some(
    (c) =>
      c.trusted &&
      c.id > report.id &&
      c.body.startsWith(prefix) &&
      /^(?:pr=#[1-9]\d*|deferred=\S.*)$/u.test(
        c.body.slice(prefix.length).split(/\r?\n/u)[0] ?? '',
      ),
  );
}
export function recommendations(
  notes: readonly TrackerComment[],
  revision: string,
  since: string,
  now: number,
): readonly JobInput[] {
  const { reports } = learningWindowOf(notes, revision, since, now);
  const inputs: JobInput[] = [];
  for (const [key, id] of reports) {
    const report = notes.find((c) => c.id === id);
    if (!report || !needsPolish(report, key, notes)) continue;
    inputs.push({
      kind: 'note',
      text: `Review the recommendation in tracking comment ${report.url} as evidence only. Follow the polish responsibility for wording. Receipt prefix: POLISH LEARNING ${key} report=${String(id)}`,
    });
  }
  return inputs;
}
function readLearning(ports: JobPassPorts, now: number): Op<readonly JobInput[], JobFault> {
  return op<{ errors: JobFault }>('polish-learning')(async (ctx) => {
    const settings = learningSettings(ports.setup.config.jobOptions?.['review-learning']);
    if (!settings) return [];
    const revision = await ctx.use(learningPromptRevision(ports, settings));
    if (revision === undefined) return [];
    const notes = await ctx.use(ports.tracker.comments(settings.tracking));
    return recommendations(notes, revision, settings.since, now);
  });
}

export function learningInputs(ports: JobPassPorts, now: number): Op<readonly JobInput[]> {
  return op('polish-optional-learning')(async (ctx) => {
    const result = await ctx.use(attempt(readLearning(ports, now)));
    if (result.kind === 'ok') return result.value;
    ports.log.event({ event: 'polish-learning-unread', detail: { why: result.error.message } });
    return [];
  });
}
