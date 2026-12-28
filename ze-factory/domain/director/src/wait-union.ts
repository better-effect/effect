type Interval = readonly [number, number];

export function waitUnion(): (from: number, to: number) => number {
  let known: readonly Interval[] = [];
  const lengthOf = (spans: readonly Interval[]): number =>
    spans.reduce((sum, [start, end]) => sum + end - start, 0);
  return (from, to) => {
    const before = lengthOf(known);
    const touching = known.filter(([start, end]) => start <= to && end >= from);
    const joined: Interval = [
      Math.min(from, ...touching.map(([start]) => start)),
      Math.max(to, ...touching.map(([, end]) => end)),
    ];
    known = [...known.filter((span) => !touching.includes(span)), joined];
    return lengthOf(known) - before;
  };
}
