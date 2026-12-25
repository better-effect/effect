import { all } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { IssueSnapshot, TrackerComment } from '@better-effect/zf-model';
import { freshComments } from '@better-effect/zf-ports';
import { newestOf } from '@better-effect/zf-process-rules';
import { limitedOnce, markersOf, refIsIn, tried } from './claim-io.ts';
import type { ClaimInput, ClaimPorts, Got } from './claim-io.ts';
import type { Started } from './claim-start.ts';

export interface PostReads {
  readonly assigned: boolean;
  readonly comments: Got<readonly TrackerComment[]>;
  readonly refs: Got<readonly string[]>;
}

function isAssigned(ports: ClaimPorts, assignees: readonly string[]): boolean {
  const login = ports.login?.toLowerCase();
  return login !== undefined && assignees.some((each) => each.toLowerCase() === login);
}

function assigned(ports: ClaimPorts, issue: IssueSnapshot): Op<boolean> {
  return op('claim-assign')(async (ctx) => {
    if (isAssigned(ports, issue.assignees)) return true;
    return (await ctx.use(tried(ports, () => ports.tracker.assign(issue.number)))).ok;
  });
}

export function readAfterPost(ports: ClaimPorts, item: IssueSnapshot): Op<PostReads> {
  const issue = item.number;
  return op('claim-read-after-post')(async (ctx) => {
    const read = await ctx.use(
      all({
        assigned: assigned(ports, item),
        comments: tried(ports, () => freshComments(ports.tracker, issue)),
        refs: tried(ports, () => ports.tracker.claimRefs()),
      }),
    );
    return { assigned: read.assigned, comments: read.comments, refs: read.refs };
  });
}

export function ownMarkerIsUntrusted(
  comments: Got<readonly TrackerComment[]>,
  commentID: number,
): boolean {
  return comments.ok && comments.value.some((each) => each.id === commentID && !each.trusted);
}

function isOvertaken(
  comments: Got<readonly TrackerComment[]>,
  own: { readonly runId: string; readonly id: number },
): boolean {
  if (!comments.ok || !comments.value.some((each) => each.id === own.id)) return false;
  const newest = newestOf(markersOf(comments.value));
  return newest?.kind !== 'claim' || newest.run !== own.runId;
}

export function readBack(
  ports: ClaimPorts,
  input: ClaimInput,
  started: Started,
  seen: Pick<PostReads, 'comments' | 'refs'> & {
    readonly sha: string | undefined;
    readonly commentId: number;
  },
): Op<'claimed' | 'lost'> {
  return op('claim-read-back')(async (ctx) => {
    const { sha, refs } = seen;
    if (isOvertaken(seen.comments, { runId: started.runId, id: seen.commentId })) return 'lost';
    if (!refs.ok || refIsIn(refs.value, started.ref) || sha === undefined) return 'claimed';
    const owns = async (): Promise<boolean | undefined> => {
      const read = await ctx.use(tried(ports, () => freshComments(ports.tracker, input.issue)));
      if (!read.ok) return undefined;
      const newest = newestOf(markersOf(read.value));
      return newest?.kind === 'claim' && newest.run === started.runId;
    };
    const first = await owns();
    if (first !== true) return first === false ? 'lost' : 'claimed';
    const again = await ctx.use(
      tried(limitedOnce(ports), () => ports.tracker.createRef(started.ref, sha), false),
    );
    if (!again.ok || again.value === 'created') return 'claimed';
    return (await owns()) === false ? 'lost' : 'claimed';
  });
}
