import { op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { TrackerError } from '@better-effect/zf-model';
import type { JobPassPorts } from './contract.ts';

export interface OnceComment {
  readonly item: number;
  readonly firstLine: string;
  readonly lines: readonly string[];
}

function firstOf(body: string): string {
  return (body.split('\n', 1)[0] ?? '').trim();
}

export function sayOnce(
  ports: Pick<JobPassPorts, 'tracker'>,
  { item, firstLine, lines }: OnceComment,
): Op<'said' | 'stands', TrackerError> {
  return op<{ errors: TrackerError }>('job-say-once')(async (ctx): Promise<'said' | 'stands'> => {
    const first = firstLine.trim();
    if (first === '' || /[\r\n]/u.test(firstLine)) {
      return panic(
        new TypeError(`firstLine is not one line of text: ${JSON.stringify(firstLine)}`),
      );
    }
    const comments = await ctx.use(ports.tracker.comments(item));
    if (comments.some(({ trusted, body }) => trusted && firstOf(body) === first)) return 'stands';
    await ctx.use(ports.tracker.postComment(item, [first, ...lines].join('\n')));
    return 'said';
  });
}
