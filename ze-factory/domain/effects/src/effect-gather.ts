import { all } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt, TrackerError } from '@better-effect/zf-model';
import type { ItemSnapshot, PullSnapshot, ResultEffect, GitError } from '@better-effect/zf-model';
import type { CheckFacts, ItemMarker } from './effect-checks.ts';
import {
  itemMarkersOf,
  newestOfKey,
  MARKER_LINES,
  parseMarker,
  grantLinkOf,
  evidenceOf,
} from '@better-effect/zf-process-rules';
import type { EffectDeps, EffectInput } from './effect-types.ts';
import { stageOf } from './effect-own.ts';
import { readLedger } from './ledger-safe.ts';
import type { MarkerKey } from '@better-effect/zf-process-rules';
import type { SwapFacts } from './transitions.ts';
import { prefetchItems, sharedOf } from '@better-effect/zf-ports';
import type { LedgerEntry } from '@better-effect/zf-state';

interface PullSide {
  readonly pull: ItemSnapshot['pull'];
  readonly pullComments: ItemSnapshot['pullComments'];
}

export interface Gathered {
  readonly snapshot: ItemSnapshot;
  readonly facts: CheckFacts;
  readonly markers: readonly ItemMarker[];
}

const AUTHOR_KEY_OF_STATE: Readonly<Record<string, MarkerKey>> = Object.freeze({
  'plan-review': 'plan-ready',
  'red-review': 'tests-ready',
  'code-review': 'implementation-ready',
});

function knownPullOf(d: EffectDeps, i: EffectInput): number | undefined {
  const slot = d.state.get().slots.find((item) => item.slot === i.slot);
  return (slot?.run ?? i.run).pull ?? i.run.pull ?? undefined;
}

const NO_HEADS: readonly string[] = Object.freeze(['', 'none']);

function pushedHeadOf(d: EffectDeps, i: EffectInput): string | undefined {
  const slot = d.state.get().slots.find((item) => item.slot === i.slot);
  const head = (slot?.run ?? i.run).head;
  return NO_HEADS.includes(head) ? undefined : head;
}

function pushedByRun(ledger: readonly LedgerEntry[], head: string): boolean {
  const names = (phase: LedgerEntry['phase']): readonly number[] =>
    ledger.flatMap((entry) =>
      entry.kind === 'push' && entry.phase === phase && entry.receipt.head === head
        ? [entry.index]
        : [],
    );
  const sent = names('intent');
  return names('done').some((index) => sent.includes(index));
}

function withOwnPush(d: EffectDeps, i: EffectInput, pull: PullSnapshot): Op<PullSnapshot> {
  return op('effect-own-push')(async (ctx) => {
    const head = pushedHeadOf(d, i);
    const start = i.order.pull?.headSha;
    if (head === undefined || head === start || pull.headSha !== start) return pull;
    const ledger = await ctx.use(attempt(readLedger(d.files, i.run.runDir)));
    return ledger.kind === 'ok' && pushedByRun(ledger.value, head)
      ? { ...pull, headSha: head }
      : pull;
  });
}

function pullSide(d: EffectDeps, i: EffectInput): Op<PullSide, TrackerError> {
  const n = i.order.issue.number;
  return op<{ errors: TrackerError }>('effect-pull-side')(async (ctx) => {
    const tracker = sharedOf(d.tracker);
    const number = knownPullOf(d, i) ?? (await ctx.use(tracker.openPullOf(`issue-${String(n)}`)));
    if (number === undefined) return { pull: undefined, pullComments: [] };
    const [pull, pullComments] = await ctx.use(
      all([tracker.pull(number), tracker.comments(number)]),
    );
    return { pull: await ctx.use(withOwnPush(d, i, pull)), pullComments };
  });
}

export function snapshotOf(d: EffectDeps, i: EffectInput): Op<ItemSnapshot, TrackerError> {
  const n = i.order.issue.number;
  return op<{ errors: TrackerError }>('effect-snapshot')(async (ctx) => {
    await ctx.use(prefetchItems(d.tracker, [n], [n]));
    const tracker = sharedOf(d.tracker);
    const [issue, issueComments, blockers, claimRefs, side] = await ctx.use(
      all([
        tracker.issue(n),
        tracker.comments(n),
        tracker.dependencies(n),
        tracker.claimRefs(),
        pullSide(d, i),
      ]),
    );
    return {
      issue,
      issueComments,
      pull: side.pull,
      pullComments: side.pullComments,
      blockers,
      claimRefs,
      readAt: d.clock.now(),
    };
  });
}

function runCommitsOf(d: EffectDeps, i: EffectInput): Op<readonly string[], GitError> {
  const wt = i.run.worktree?.path;
  const base = i.order.worktree?.baseSha;
  return wt === undefined || base === undefined
    ? op<{ errors: GitError }>('no-run-commits')(async () => Promise.resolve([]))
    : d.git.ownCommits(wt, base);
}

function grantOf(snapshot: ItemSnapshot, i: EffectInput): string | undefined {
  return i.order.facts.independence === 'granted'
    ? grantLinkOf(snapshot, {
        stage: i.order.state,
        agentId: i.order.agentId,
        head: snapshot.pull?.headSha,
      })
    : undefined;
}

function unpushedOf(
  d: EffectDeps,
  i: EffectInput,
  commits: readonly string[],
  stamped: string | undefined,
): Op<boolean> {
  const wt = i.run.worktree?.path;
  return op('effect-unpushed')(async (ctx) => {
    if (wt === undefined || commits.length === 0) return false;
    const local = await ctx.use(attempt(d.git.head(wt)));
    return local.kind === 'ok' && local.value !== '' && local.value !== stamped;
  });
}

function scratchBasesOf(d: EffectDeps, i: EffectInput): Op<readonly string[]> {
  return d.scratchBases === undefined
    ? op('no-scratch-bases')(async () => Promise.resolve([]))
    : d.scratchBases(i.run);
}

function unreadHead(error: GitError): TrackerError {
  return new TrackerError({
    message: `the remote head is unknown: ${error.message}`,
    class: 'outage',
    status: undefined,
    write: false,
  });
}

interface Heads {
  readonly pushed: string | undefined;
  readonly remote: string | undefined;
}

function headsOf(d: EffectDeps, i: EffectInput): Op<Heads, TrackerError> {
  return op<{ errors: TrackerError }>('effect-heads')(async (ctx) => {
    const read = await ctx.use(attempt(d.git.remoteHead(`issue-${String(i.order.issue.number)}`)));
    const pushed = pushedHeadOf(d, i);
    if (read.kind === 'ok') return { pushed, remote: read.value };
    return pushed === undefined ? ctx.fail(unreadHead(read.error)) : { pushed, remote: undefined };
  });
}

export function gather(d: EffectDeps, i: EffectInput): Op<Gathered, TrackerError> {
  return op<{ errors: TrackerError }>('effect-gather')(async (ctx) => {
    const [snapshot, heads, commits, scratchBases] = await ctx.use(
      all([snapshotOf(d, i), headsOf(d, i), attempt(runCommitsOf(d, i)), scratchBasesOf(d, i)]),
    );
    const markers = itemMarkersOf(snapshot);
    const runCommits = commits.kind === 'ok' ? commits.value : [];
    const stamped = heads.pushed ?? heads.remote;
    const unpushed = await ctx.use(unpushedOf(d, i, runCommits, stamped));
    const authorKey = AUTHOR_KEY_OF_STATE[i.order.state];
    return {
      snapshot,
      markers,
      facts: {
        state: i.order.state,
        issue: i.order.issue.number,
        agentId: i.order.agentId,
        model: i.order.model,
        vendor: i.order.vendor,
        runId: i.order.runId,
        pushedHead: heads.pushed,
        remoteHead: heads.remote,
        runCommits,
        unpushed,
        mainSha: i.order.mainSha,
        scratchBases,
        prHead: snapshot.pull?.headSha,
        prBody: snapshot.pull?.body,
        prDraft: snapshot.pull?.draft,
        labels: snapshot.issue.labels,
        markers,
        independence: i.order.facts.independence,
        grantUrl: grantOf(snapshot, i),
        authorModel:
          authorKey === undefined
            ? undefined
            : newestOfKey(markers, authorKey)?.fields.get('model'),
      },
    };
  });
}

export function markerKeyNamed(name: string): MarkerKey | undefined {
  return MARKER_LINES.find((line) => line.key === name)?.key;
}

export function postedKeys(effects: readonly ResultEffect[]): readonly MarkerKey[] {
  return effects.flatMap((effect) => {
    if (effect.kind !== 'comment') return [];
    const key = effect.marker === 'none' ? effect.marker : markerKeyNamed(effect.marker);
    return key === undefined ? [] : [key];
  });
}

function claimStageBefore(
  snapshot: ItemSnapshot,
  markers: readonly ItemMarker[],
): string | undefined {
  const frozen = newestOfKey(markers, 'frozen-line-missing');
  if (frozen === undefined) return undefined;
  const claims = snapshot.issueComments.flatMap((comment) => {
    const marker = parseMarker(comment);
    return marker?.kind === 'claim' && Date.parse(marker.createdAt) <= Date.parse(frozen.createdAt)
      ? [marker]
      : [];
  });
  return claims.at(-1)?.stage;
}

export function swapFactsOf(g: Gathered, posted: readonly MarkerKey[]): SwapFacts {
  const label = g.snapshot.issue.labels.find((name) => name.startsWith('stage:'));
  const stage = claimStageBefore(g.snapshot, g.markers);
  const evidence = evidenceOf({
    markers: g.markers,
    agentId: g.facts.agentId,
    prHead: g.facts.prHead,
    issueBody: g.snapshot.issue.body,
  });
  return {
    label: label === undefined ? undefined : stageOf(label.slice('stage:'.length)),
    newestStageMarker: evidence.newest?.key,
    claimStageBeforeFrozenLine: stage === undefined ? undefined : stageOf(stage),
    postedMarkers: posted,
    evidence,
  };
}
