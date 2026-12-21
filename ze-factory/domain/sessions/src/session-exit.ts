export const START_EXIT_MAX = 300;

const LINE_BREAK: Readonly<RegExp> = Object.freeze(/\r?\n/u);

function squeezed(text: string): string {
  return text.replaceAll(/\s+/gu, '');
}

function endOfSqueezed(screen: string, count: number): number {
  let seen = 0;
  for (let index = 0; index < screen.length; index += 1) {
    if (screen.slice(index, index + 1).trim() !== '') seen += 1;
    if (seen === count) return index + 1;
  }
  return -1;
}

export function outputAfter(screen: string, line: string): readonly string[] | undefined {
  const wanted = squeezed(line);
  const found = squeezed(screen).lastIndexOf(wanted);
  if (wanted === '' || found === -1) return undefined;
  const end = endOfSqueezed(screen, found + wanted.length);
  if (end === -1) return undefined;
  const rest = screen
    .slice(end)
    .split(LINE_BREAK)
    .map((each) => each.trim())
    .filter((each) => each !== '');
  return rest.slice(0, -1);
}

export function startExitReason(output: readonly string[]): string {
  return (output[0] ?? '').trim().slice(0, START_EXIT_MAX);
}
