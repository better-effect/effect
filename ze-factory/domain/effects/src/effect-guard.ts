import type { Gathered } from './effect-gather.ts';
import type { EffectDeps, EffectInput } from './effect-types.ts';
import type { MarkerKey } from '@better-effect/zf-process-rules/internal/marker-keys.ts';
import type { RunRecord } from '@better-effect/zf-model/internal/model.ts';

const AUTHOR_KEYS: readonly MarkerKey[] = Object.freeze([
  'plan-ready',
  'tests-ready',
  'implementation-ready',
  'verdict-approved',
  'verdict-changes-requested',
  'dispute-accepted',
  'dispute-rejected',
  'frozen-line-missing',
]);

function foreignAfterClaim(d: EffectDeps, run: RunRecord, g: Gathered): boolean {
  const claim = g.snapshot.issueComments.find((comment) => comment.id === run.claimCommentId);
  if (claim === undefined) return false;
  const since = Date.parse(claim.createdAt);
  return g.markers.some(
    (marker) =>
      AUTHOR_KEYS.includes(marker.key) &&
      marker.author !== d.login &&
      Date.parse(marker.createdAt) > since,
  );
}

function headMoved(i: EffectInput, run: RunRecord, g: Gathered): boolean {
  const expected = run.head === '' || run.head === 'none' ? i.order.pull?.headSha : run.head;
  const pull = g.snapshot.pull;
  return pull !== undefined && expected !== undefined && pull.headSha !== expected;
}

export function guardOf(
  d: EffectDeps,
  i: EffectInput,
  run: RunRecord,
  g: Gathered,
): string | undefined {
  if (headMoved(i, run, g) || foreignAfterClaim(d, run, g)) return 'item-changed';
  const eligible = d.eligibility(g.snapshot, i.order);
  const wanted = i.order.facts.independence;
  return eligible.answer !== 'yes' || (wanted !== null && eligible.independence !== wanted)
    ? 'not-eligible'
    : undefined;
}
