import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Pick } from '@better-effect/tools-pick';
import type { TrackerError } from '@better-effect/zf-model';
import type { CandidatePorts } from './candidate-ports.ts';
import { tried } from './claim-io.ts';

const NEEDS_HEAD: readonly string[] = Object.freeze(['red-review', 'code-review', 'merge']);

export type PullFound =
  | { readonly kind: 'line'; readonly line: Pick; readonly found: boolean }
  | { readonly kind: 'failed'; readonly read: 'pull'; readonly error: TrackerError };

export function lineWithPull(ports: CandidatePorts, line: Pick): Op<PullFound> {
  return op('candidate-line-with-pull')(async (ctx) => {
    const same: PullFound = { kind: 'line', line, found: false };
    const asked = ports.findPull === true && line.pull === undefined;
    if (!asked || !NEEDS_HEAD.includes(line.state)) return same;
    const branch = `issue-${String(line.number)}`;
    const read = await ctx.use(tried(ports, () => ports.tracker.openPullOf(branch)));
    if (!read.ok) return { kind: 'failed', read: 'pull', error: read.error };
    if (read.value === undefined) return same;
    ports.log.event({
      event: 'line-pull-found',
      detail: { issue: line.number, state: line.state, pull: read.value },
    });
    return { kind: 'line', line: { ...line, pull: read.value }, found: true };
  });
}
