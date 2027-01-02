import { markersOf, stageLabelOf } from './claim-io.ts';
import type { ClaimInput, ClaimPorts } from './claim-io.ts';
import type { Fresh, Verdict } from './claim-start.ts';
import { ESCALATION_LABEL } from './escalation.ts';
import { oldestFirst } from '@better-effect/zf-model';
import { holderOf } from '@better-effect/zf-process-rules';
import type { ClaimMarker, ParsedMarker } from '@better-effect/zf-process-rules';

export function newestClaimOf(
  markers: readonly ParsedMarker[],
  state: string,
): ClaimMarker | undefined {
  return markers
    .filter((marker): marker is ClaimMarker => marker.kind === 'claim' && marker.stage === state)
    .toSorted(oldestFirst)
    .at(-1);
}

function waitsForOwner(fresh: Fresh): boolean {
  return fresh.issue.labels.includes(ESCALATION_LABEL);
}

function labelled(input: ClaimInput, fresh: Fresh): boolean {
  return fresh.issue.state === 'open' && fresh.issue.labels.includes(stageLabelOf(input.state));
}

export function verdictOf(
  ports: ClaimPorts,
  input: ClaimInput,
  runID: string,
  fresh: Fresh,
): Verdict {
  const markers = markersOf(fresh.comments);
  if (input.mode === 'takeover') {
    const newest = newestClaimOf(markers, input.state);
    if (newest !== undefined && newest.id !== input.seenClaimId) return 'stay';
  }
  const holder = holderOf(markers, ports.clock.now(), ports.leaseMs);
  if (!labelled(input, fresh)) return 'moved';
  if (waitsForOwner(fresh)) return 'waits';
  return holder === undefined || holder.run === runID ? 'go' : 'held';
}

export function pausedVerdictOf(
  ports: ClaimPorts,
  input: ClaimInput & { readonly old: ClaimMarker },
  fresh: Fresh,
): Verdict {
  if (!labelled(input, fresh)) return 'stay-moved';
  if (waitsForOwner(fresh)) return 'stay-waits';
  const holder = holderOf(markersOf(fresh.comments), ports.clock.now(), ports.leaseMs);
  return holder === undefined || holder.id === input.old.id ? 'go' : 'stay';
}
