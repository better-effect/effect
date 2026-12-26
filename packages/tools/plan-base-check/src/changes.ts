import { driftOf, hunksOf } from './drift.ts';
import type { Drift, Hunk } from './drift.ts';
import { anchorsOf, listingOf } from './plan.ts';
import type { Anchor } from './plan.ts';
import { diffSince, generatedAmong, lineCountAt, trackedOnMain } from './repository.ts';

export interface Change {
  readonly path: string;
  readonly drift: Drift;
  readonly anchors: readonly Anchor[];
  readonly hunks: readonly Hunk[];
}

function changeOf(cwd: string, text: string, base: string, onMain: boolean, path: string): Change {
  const anchors = anchorsOf(text, path);
  const count = anchors.length === 0 ? 0 : lineCountAt(cwd, base, path);
  const real = anchors.every(({ last }) => last <= count) ? anchors : [];
  const hunks = real.length === 0 ? [] : hunksOf(diffSince(cwd, base, path));
  return { path, drift: driftOf(real, hunks, onMain), anchors: real, hunks };
}

function heldNotes({ path, drift }: Change): readonly string[] {
  if (drift.kind !== 'anchors-hold') return [];
  return drift.moved.length === 0
    ? [`note: ${path} changed, and each line that the plan names is the same.`]
    : drift.moved.map((line) => `note: ${line}.`);
}

export interface ChangesAsk {
  readonly cwd: string;
  readonly text: string;
  readonly base: string;
  readonly changed: readonly string[];
  readonly numbered?: readonly string[];
}

export interface Changes {
  readonly failing: readonly Change[];
  readonly held: readonly Change[];
  readonly named: readonly string[];
  readonly notes: readonly string[];
}

export function changesOf({ cwd, text, base, changed, numbered = [] }: ChangesAsk): Changes {
  const tracked = trackedOnMain(cwd);
  const { listed, cited: spans } = listingOf(text, changed, new Set([...tracked, ...changed]));
  const more = changed.filter((name) => numbered.includes(name) && !listed.includes(name));
  const cited = [...new Set([...spans, ...more])].toSorted();
  const generated = generatedAmong(cwd, [...listed, ...cited]);
  const made = (path: string): Change => changeOf(cwd, text, base, tracked.has(path), path);
  const hand = (path: string): boolean => !generated.has(path);
  const first = listed.filter((path) => hand(path)).map((path) => made(path));
  const second = cited.filter((path) => hand(path)).map((path) => made(path));
  const isOnlyCited = ({ drift }: Change): boolean =>
    drift.kind === 'text-changed' && drift.lines.length === 0;
  const all = [...first, ...second.filter((change) => !isOnlyCited(change))];
  return {
    failing: all.filter(({ drift }) => drift.kind !== 'anchors-hold'),
    held: all.filter(({ drift }) => drift.kind === 'anchors-hold'),
    named: [...listed, ...cited],
    notes: [
      ...all.flatMap((change) => heldNotes(change)),
      ...second
        .filter((change) => isOnlyCited(change))
        .map(({ path }) => `note: ${path} changed, and the plan only cites it.`),
      ...[...generated].toSorted().map((path) => `note: ${path} changed, and it is generated.`),
    ],
  };
}

export function changedLine({ path, drift }: Change, pullRequest: number | undefined): string {
  const lines = drift.kind === 'text-changed' ? drift.lines : [];
  const what = [
    ...(pullRequest === undefined ? [] : [`changed in #${String(pullRequest)}`]),
    ...(drift.kind === 'gone' ? ['gone from main'] : []),
    ...(lines.length === 0 ? [] : [`other text at line ${lines.join(', ')}`]),
  ];
  return what.length === 0 ? `  ${path}` : `  ${path} (${what.join(', ')})`;
}
