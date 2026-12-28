export const NEWLINE = 10;

function earliest(found: number, at: number): number {
  return at !== -1 && (found === -1 || at < found) ? at : found;
}

export function marksIn(
  body: Buffer,
  marks: readonly Buffer[],
  onLine: (line: string) => void,
): void {
  const next = marks.map((mark) => body.indexOf(mark));
  let position = 0;
  for (;;) {
    let found = -1;
    for (const [index, mark] of marks.entries()) {
      const at = next[index] ?? -1;
      next[index] = at !== -1 && at < position ? body.indexOf(mark, position) : at;
      found = earliest(found, next[index] ?? -1);
    }
    if (found === -1) return;
    const start = body.lastIndexOf(NEWLINE, found) + 1;
    const stop = body.indexOf(NEWLINE, found);
    onLine(body.toString('utf8', start, stop === -1 ? body.length : stop));
    if (stop === -1) return;
    position = stop + 1;
  }
}
