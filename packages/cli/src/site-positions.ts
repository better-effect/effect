import { offsetOf } from './codemod-rules.ts';
import type { SiteDraft } from './types.ts';

interface Piece {
  readonly text: string;
  readonly start: number;
}

type Position = Pick<SiteDraft, 'line' | 'column'>;

type Follower = (position: Position) => Position;

type Pairs = ReadonlyMap<number, number>;

const piecesOf = (text: string, pattern: RegExp, base = 0): readonly Piece[] =>
  [...text.matchAll(pattern)].map((match) => ({ text: match[0], start: base + match.index }));

const linesOf = (text: string): readonly Piece[] => piecesOf(text, /\S[^\n]*/gu);

const startOf = (previous: readonly number[] | undefined, index: number): number =>
  previous === undefined ? 0 : Math.max(previous[index] ?? -1, (previous[index - 1] ?? -2) + 1);

function slide(
  before: readonly Piece[],
  after: readonly Piece[],
  start: number,
  diagonal: number,
): number {
  let at = start;
  while (at < before.length && before[at]?.text === after[at - diagonal]?.text) at += 1;
  return at;
}

function frontiersOf(
  before: readonly Piece[],
  after: readonly Piece[],
): readonly (readonly number[])[] {
  const frontiers: number[][] = [];
  for (let edits = 0; edits <= before.length + after.length; edits += 1) {
    const previous = frontiers[edits - 1];
    const frontier: number[] = [];
    frontiers.push(frontier);
    for (let index = 0; index <= edits; index += 1) {
      const diagonal = 2 * index - edits;
      const reached = slide(before, after, startOf(previous, index), diagonal);
      frontier.push(reached);
      if (reached >= before.length && reached - diagonal >= after.length) return frontiers;
    }
  }
  return frontiers;
}

const isDeletion = (previous: readonly number[] | undefined, index: number): boolean =>
  previous !== undefined && (previous[index - 1] ?? -2) + 1 >= (previous[index] ?? -1);

function pairsOf(before: readonly Piece[], after: readonly Piece[]): Pairs {
  const frontiers = frontiersOf(before, after);
  const pairs = new Map<number, number>();
  let index = (frontiers.at(-1)?.length ?? 1) - 1;
  for (let edits = frontiers.length - 1; edits >= 0; edits -= 1) {
    const previous = frontiers[edits - 1];
    const diagonal = 2 * index - edits;
    const end = frontiers[edits]?.[index] ?? 0;
    for (let at = startOf(previous, index); at < end; at += 1) pairs.set(at, at - diagonal);
    if (isDeletion(previous, index)) index -= 1;
  }
  return pairs;
}

interface Gap {
  readonly from: number;
  readonly to: number;
  readonly newFrom: number;
  readonly newTo: number;
}

function gapAround(pairs: Pairs, at: number, count: number, newCount: number): Gap {
  let last = at;
  while (last >= 0 && !pairs.has(last)) last -= 1;
  let to = at + 1;
  while (to < count && !pairs.has(to)) to += 1;
  return {
    from: last + 1,
    to,
    newFrom: (pairs.get(last) ?? -1) + 1,
    newTo: pairs.get(to) ?? newCount,
  };
}

const tokensOf = (lines: readonly Piece[]): readonly Piece[] =>
  lines.flatMap((line) => piecesOf(line.text, /[\w$]+|[^\s\w$]/gu, line.start));

const lastAt = (pieces: readonly Piece[], offset: number): number =>
  pieces.findLastIndex((piece) => piece.start <= offset);

function movedOffset(
  before: readonly Piece[],
  after: readonly Piece[],
  pairs: Pairs,
  offset: number,
): number | undefined {
  const at = lastAt(before, offset);
  const old = before[at];
  const kept = after[pairs.get(at) ?? -1];
  return old === undefined || kept === undefined ? undefined : kept.start + offset - old.start;
}

function positionOf(text: string, offset: number): Position {
  const lines = text.slice(0, offset).split('\n');
  return { line: lines.length, column: (lines.at(-1)?.length ?? 0) + 1 };
}

function followerOf(before: string, after: string): Follower {
  if (before === after || after === '') return ({ line, column }) => ({ line, column });
  const oldLines = linesOf(before);
  const newLines = linesOf(after);
  const pairs = pairsOf(oldLines, newLines);
  const offsetInGap = (offset: number): number => {
    const gap = gapAround(pairs, lastAt(oldLines, offset), oldLines.length, newLines.length);
    const oldTokens = tokensOf(oldLines.slice(gap.from, gap.to));
    const newTokens = tokensOf(newLines.slice(gap.newFrom, gap.newTo));
    const kept = pairsOf(oldTokens, newTokens);
    const moved = movedOffset(oldTokens, newTokens, kept, offset);
    if (moved !== undefined) return moved;
    const place = gapAround(kept, lastAt(oldTokens, offset), oldTokens.length, newTokens.length);
    const next = newTokens[place.newFrom] ?? newLines[gap.newTo] ?? newLines.at(-1);
    return next?.start ?? 0;
  };
  return ({ line, column }) => {
    const offset = offsetOf(before, line, column);
    return positionOf(after, movedOffset(oldLines, newLines, pairs, offset) ?? offsetInGap(offset));
  };
}

export function followSites(
  sites: readonly SiteDraft[],
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>,
): SiteDraft[] {
  const followers = new Map<string, Follower>();
  return sites.map((site) => {
    const { file } = site;
    const follow = followers.get(file) ?? followerOf(before.get(file) ?? '', after.get(file) ?? '');
    followers.set(file, follow);
    return { ...site, ...follow(site) };
  });
}
