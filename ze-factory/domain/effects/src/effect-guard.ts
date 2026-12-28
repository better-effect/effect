import type { Gathered } from './effect-gather.ts';
import type { EffectDeps, EffectInput } from './effect-types.ts';
import type { MarkerKey } from '@better-effect/zf-process-rules';
import type { ItemSnapshot, RunRecord } from '@better-effect/zf-model';
import type { LedgerEntry } from '@better-effect/zf-state';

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

interface OwnWrites {
  readonly ids: readonly number[];
  readonly urls: readonly string[];
}

function ownWritesOf(ledger: readonly LedgerEntry[]): OwnWrites {
  const receipts = ledger
    .filter((entry) => entry.phase === 'done' && entry.kind === 'comment')
    .map((entry) => entry.receipt);
  return {
    ids: receipts.flatMap(({ comment }) => (comment === undefined ? [] : [comment])),
    urls: receipts.flatMap(({ url }) => (url === undefined ? [] : [url])),
  };
}

function withoutOwn(snapshot: ItemSnapshot, own: OwnWrites): ItemSnapshot {
  return {
    ...snapshot,
    issueComments: snapshot.issueComments.filter((comment) => !own.ids.includes(comment.id)),
    pullComments: snapshot.pullComments.filter((comment) => !own.ids.includes(comment.id)),
  };
}

function foreignAfterClaim(d: EffectDeps, run: RunRecord, g: Gathered, own: OwnWrites): boolean {
  const claim = g.snapshot.issueComments.find((comment) => comment.id === run.claimCommentId);
  if (claim === undefined) return false;
  const since = Date.parse(claim.createdAt);
  return g.markers.some(
    (marker) =>
      AUTHOR_KEYS.includes(marker.key) &&
      marker.author !== d.login &&
      !own.urls.includes(marker.url) &&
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
  ledger: readonly LedgerEntry[],
): string | undefined {
  const own = ownWritesOf(ledger);
  if (headMoved(i, run, g) || foreignAfterClaim(d, run, g, own)) return 'item-changed';
  const eligible = d.eligibility(withoutOwn(g.snapshot, own), i.order);
  const wanted = i.order.facts.independence;
  return eligible.answer !== 'yes' || (wanted !== null && eligible.independence !== wanted)
    ? 'not-eligible'
    : undefined;
}
