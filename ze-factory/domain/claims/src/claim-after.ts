import { all } from '@better-effect/core';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { IssueSnapshot, TrackerComment } from '@better-effect/zf-model';
import { freshComments } from '@better-effect/zf-ports';
import { newestOf } from '@better-effect/zf-process-rules';
import { limitedOnce, markersOf, noteLimit, refIsIn, tried } from './claim-io.ts';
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

function refsNow(ports: ClaimPorts, ref: string | undefined): Op<Got<readonly string[]>> {
  return op('claim-refs-now')(async (ctx) => {
    const { refSha } = ports.tracker;
    if (ref !== undefined && refSha !== undefined) {
      const read = await ctx.use(settle(refSha(ref)));
      if (read.kind === 'ok') return { ok: true, value: read.value === undefined ? [] : [ref] };
      if (read.kind === 'failure') noteLimit(ports, read.error);
    }
    return ctx.use(tried(ports, () => ports.tracker.claimRefs()));
  });
}

export function readAfterPost(ports: ClaimPorts, item: IssueSnapshot, ref?: string): Op<PostReads> {
  const issue = item.number;
  return op('claim-read-after-post')(async (ctx) => {
    const read = await ctx.use(
      all({
        assigned: assigned(ports, item),
        comments: tried(ports, () => freshComments(ports.tracker, issue)),
        refs: refsNow(ports, ref),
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

type Standing = 'own' | 'overtaken' | 'unknown';

function standingOf(
  comments: Got<readonly TrackerComment[]>,
  own: { readonly runId: string; readonly id: number },
): Standing {
  if (!comments.ok || !comments.value.some((each) => each.id === own.id)) return 'unknown';
  const newest = newestOf(markersOf(comments.value));
  return newest?.kind === 'claim' && newest.run === own.runId ? 'own' : 'overtaken';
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
    const own = { runId: started.runId, id: seen.commentId };
    if (standingOf(seen.comments, own) === 'overtaken') return 'lost';
    if (!refs.ok || refIsIn(refs.value, started.ref) || sha === undefined) return 'claimed';
    const standing = async (): Promise<Standing> => {
      const read = await ctx.use(tried(ports, () => freshComments(ports.tracker, input.issue)));
      return standingOf(read, own);
    };
    const first = await standing();
    if (first !== 'own') return first === 'overtaken' ? 'lost' : 'claimed';
    const again = await ctx.use(
      tried(limitedOnce(ports), () => ports.tracker.createRef(started.ref, sha), false),
    );
    if (!again.ok || again.value === 'created') return 'claimed';
    return (await standing()) === 'overtaken' ? 'lost' : 'claimed';
  });
}
