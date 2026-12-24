export const SHOWN_LINES = 8;
export const SHOWN_WIDTH = 200;
const NEXT_PART: Readonly<RegExp> = Object.freeze(
  /^(?:> nx run |NX |Warning: command |[✔✖] {1,2}nx run )/u,
);
const NOISE: Readonly<RegExp> = Object.freeze(/^(?:>|warning:)/iu);

export function taskBodyOf(log: string, task: string): readonly string[] | undefined {
  const lines = log.split(/\r?\n/u);
  const start = lines.findIndex((line) => line.trim() === `> nx run ${task}`);
  if (start < 0) return undefined;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => NEXT_PART.test(line.trim()));
  return end < 0 ? rest : rest.slice(0, end);
}

export function taskLinesOf(log: string, task: string): readonly string[] {
  const body = (taskBodyOf(log, task) ?? [])
    .map((line) => line.trim())
    .filter((line) => line !== '' && !NOISE.test(line));
  return body.slice(0, SHOWN_LINES).map((line) => line.slice(0, SHOWN_WIDTH));
}

export function taskTextOf(log: string, task: string): string {
  const lines = taskLinesOf(log, task);
  if (lines.length === 0) return task;
  return `${task} (the first lines of its output that are no warning: ${lines.join(' | ')})`;
}
