import type { Anchor } from './plan.ts';

export interface Hunk {
  readonly start: number;
  readonly removed: number;
  readonly added: number;
}

export type Drift =
  | { readonly kind: 'gone' }
  | { readonly kind: 'text-changed'; readonly lines: readonly string[] }
  | { readonly kind: 'anchors-hold'; readonly moved: readonly string[] };

function sizeOf(count: string | undefined): number {
  return count === undefined ? 1 : Number(count);
}

export function hunksOf(diff: string): readonly Hunk[] {
  return [...diff.matchAll(/^@@ -(\d+)(?:,(\d+))? \+\d+(?:,(\d+))? @@/gm)].map(
    ([, start = '', removed, added]) => ({
      start: Number(start),
      removed: sizeOf(removed),
      added: sizeOf(added),
    }),
  );
}

function isTouched(anchor: Anchor, hunk: Hunk): boolean {
  if (hunk.removed === 0) return hunk.start >= anchor.first && hunk.start < anchor.last;
  return hunk.start <= anchor.last && hunk.start + hunk.removed - 1 >= anchor.first;
}

export function shiftOf(line: number, hunks: readonly Hunk[]): number {
  return hunks
    .filter((hunk) => (hunk.removed === 0 ? hunk.start < line : hunk.start + hunk.removed <= line))
    .reduce((sum, hunk) => sum + hunk.added - hunk.removed, 0);
}

function rangeText(first: number, last: number): string {
  return first === last ? String(first) : `${String(first)}-${String(last)}`;
}

export function driftOf(
  anchors: readonly Anchor[],
  hunks: readonly Hunk[],
  onMain: boolean,
): Drift {
  if (!onMain) return { kind: 'gone' };
  const changed = anchors.filter((anchor) => hunks.some((hunk) => isTouched(anchor, hunk)));
  if (anchors.length === 0 || hunks.length === 0 || changed.length > 0) {
    return {
      kind: 'text-changed',
      lines: changed.map(({ first, last }) => rangeText(first, last)),
    };
  }
  return {
    kind: 'anchors-hold',
    moved: anchors.flatMap(({ path, first, last }) => {
      const shift = shiftOf(first, hunks);
      const old = rangeText(first, last);
      return shift === 0
        ? []
        : [`${path}:${old} is now ${path}:${rangeText(first + shift, last + shift)} (same text)`];
    }),
  };
}
