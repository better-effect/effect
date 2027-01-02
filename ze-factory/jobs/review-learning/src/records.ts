import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { learningRecord, learningRecords } from '@better-effect/zf-job-contract';
import type { JobPass, JobPassPorts, JobFault } from '@better-effect/zf-job-contract';
import type { TrackerComment } from '@better-effect/zf-model';
export function canPublish(pass: JobPass): Op<boolean> {
  return op('learning-still-held')(
    async (ctx) => pass.mayGoOn() && (!pass.stillHeld || (await ctx.use(pass.stillHeld()))),
  );
}
function contains(notes: readonly TrackerComment[], body: string): boolean {
  return notes.some((n) => n.trusted && n.body === body);
}
export function publish(
  ports: JobPassPorts,
  pass: JobPass,
  item: number,
  lines: readonly string[],
): Op<boolean, JobFault> {
  return op<{ errors: JobFault }>('publish-learning-record')(async (ctx) => {
    const body = lines.join('\n');
    let notes = await ctx.use(ports.tracker.comments(item));
    for (const part of learningRecord(body)) {
      if (contains(notes, part)) continue;
      if (!(await ctx.use(canPublish(pass)))) return false;
      await ctx.use(ports.tracker.postComment(item, part));
      notes = await ctx.use(ports.tracker.comments(item));
      if (!contains(notes, part)) return false;
    }
    return contains(learningRecords(notes), body);
  });
}
