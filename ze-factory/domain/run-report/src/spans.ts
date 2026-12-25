export interface Span {
  readonly from: number;
  readonly to: number;
}
export type Layer<Name extends string> = readonly [Name, readonly Span[]];

export function clipped(span: Span, window: Span): Span | undefined {
  const from = Math.max(span.from, window.from);
  const to = Math.min(span.to, window.to);
  return to > from ? { from, to } : undefined;
}

export function covers(span: Span, at: number): boolean {
  return span.from <= at && at < span.to;
}

export function overlapMs(spans: readonly Span[], window: Span): number {
  let total = 0;
  for (const span of spans) {
    const cut = clipped(span, window);
    if (cut !== undefined) total += cut.to - cut.from;
  }
  return total;
}

export function piecesOf(window: Span, cuts: readonly number[]): readonly Span[] {
  const inside = cuts.filter((at) => at > window.from && at < window.to);
  const points = [...new Set([window.from, ...inside, window.to])].toSorted((a, b) => a - b);
  return points.flatMap((from, index) => {
    const to = points[index + 1];
    return to === undefined || to <= from ? [] : [{ from, to }];
  });
}

export function shareOut<Name extends string>(
  window: Span,
  layers: readonly Layer<Name>[],
  rest: Name,
): ReadonlyMap<Name, number> {
  const cuts = layers.flatMap(([, spans]) => spans.flatMap((span) => [span.from, span.to]));
  const shares = new Map<Name, number>();
  for (const piece of piecesOf(window, cuts)) {
    const found = layers.find(([, spans]) => spans.some((span) => covers(span, piece.from)));
    const name = found?.[0] ?? rest;
    shares.set(name, (shares.get(name) ?? 0) + piece.to - piece.from);
  }
  return shares;
}
