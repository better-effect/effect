export interface WaitSpan {
  readonly from: number;
  readonly to: number;
}

export function spansLength(spans: readonly WaitSpan[]): number {
  return spans.reduce((sum, { from, to }) => sum + to - from, 0);
}

export function withSpan(known: readonly WaitSpan[], span: WaitSpan): readonly WaitSpan[] {
  const touching = known.filter(({ from, to }) => from <= span.to && to >= span.from);
  return [
    ...known.filter((each) => !touching.includes(each)),
    {
      from: Math.min(span.from, ...touching.map(({ from }) => from)),
      to: Math.max(span.to, ...touching.map(({ to }) => to)),
    },
  ];
}
