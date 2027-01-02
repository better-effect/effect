import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { sayOnce } from '@better-effect/zf-job-contract';
import type { JobPassPorts } from '@better-effect/zf-job-contract';
import { LEASE_MS } from '@better-effect/zf-model';
import type { TrackerComment, TrackerError } from '@better-effect/zf-model';
import { holderOf, parseMarker, withoutFooter } from '@better-effect/zf-process-rules';
import { holdOf } from './person-text.ts';
import type { Hold } from './person-text.ts';

export interface CloseInput {
  readonly number: number;
  readonly title: string;
  readonly body: string;
  readonly labels: readonly string[];
  readonly word: 'Finished' | 'Happened' | 'Verified' | 'Not needed';
  readonly said: string;
  readonly lines: readonly string[];
  readonly reason: 'completed' | 'not planned';
  readonly confirm?: Op<boolean, TrackerError>;
  readonly verdict?: Pick<TrackerComment, 'url' | 'createdAt'>;
}

export type CloseEnd = 'closed' | 'changed' | 'reopened' | 'claimed' | Hold;

type Shown = Pick<CloseInput, 'title' | 'body' | 'labels'>;

function isSame(a: Shown, b: Shown): boolean {
  const labels = new Set(a.labels);
  const same =
    labels.size === new Set(b.labels).size && b.labels.every((label) => labels.has(label));
  return a.title === b.title && a.body === b.body && same;
}

function isHeld(comments: readonly TrackerComment[], now: number): boolean {
  const markers = comments.map(parseMarker).filter((marker) => marker !== undefined);
  return holderOf(markers, now, LEASE_MS) !== undefined;
}

function holdBeforeWrite(
  ports: Pick<JobPassPorts, 'tracker' | 'clock'>,
  input: CloseInput,
): Op<CloseEnd | readonly TrackerComment[], TrackerError> {
  return op<{ errors: TrackerError }>('close-finished-read')(
    async (ctx): Promise<CloseEnd | readonly TrackerComment[]> => {
      const { number, verdict } = input;
      const read = await ctx.use(ports.tracker.issue(number));
      if (read.state === 'closed' || !isSame(read, input)) return 'changed';
      const standing = await ctx.use(ports.tracker.issueStanding(number));
      if (!standing.open) return 'changed';
      if (standing.reopened) return 'reopened';
      const comments = await ctx.use(ports.tracker.comments(number));
      if (isHeld(comments, ports.clock.now())) return 'claimed';
      return holdOf(comments, verdict) ?? comments;
    },
  );
}

function standingEvidence(
  { word, said, lines }: CloseInput,
  comments: readonly TrackerComment[],
): boolean | 'changed' {
  const matching = comments.filter(
    (c) =>
      c.trusted &&
      (word === 'Happened'
        ? c.body.startsWith('Happened:')
        : c.body.split(/\r?\n/u)[0] === `${word}: ${said}`),
  );
  if (matching.length === 0) return false;
  if (word !== 'Finished') return true;
  const roster = lines.toSorted().join('\n');
  return matching.some(
    (c) => withoutFooter(c.body).split('\n').slice(1).toSorted().join('\n') === roster,
  )
    ? true
    : 'changed';
}

export function closeWithEvidence(
  ports: Pick<JobPassPorts, 'tracker' | 'clock'>,
  input: CloseInput,
): Op<CloseEnd, TrackerError> {
  return op<{ errors: TrackerError }>('close-finished-write')(async (ctx): Promise<CloseEnd> => {
    const { number, word, said, lines, reason } = input;
    const comments = await ctx.use(holdBeforeWrite(ports, input));
    if (typeof comments === 'string') return comments;
    const stands = standingEvidence(input, comments);
    if (stands === 'changed') return 'changed';
    if (!stands) {
      await ctx.use(sayOnce(ports, { item: number, firstLine: `${word}: ${said}`, lines }));
      const changed = await ctx.use(holdBeforeWrite(ports, input));
      if (typeof changed === 'string') return changed;
      if (word === 'Finished' && standingEvidence(input, changed) !== true) return 'changed';
    }
    if (input.confirm !== undefined && !(await ctx.use(input.confirm))) return 'changed';
    await ctx.use(ports.tracker.closeIssue(number, reason));
    return 'closed';
  });
}
