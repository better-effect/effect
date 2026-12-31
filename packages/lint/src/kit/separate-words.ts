interface TextEdit {
  readonly range: readonly [number, number];
  readonly text: string;
}

interface Placed<Edited> {
  readonly edit: Edited;
  readonly index: number;
}

const LONGEST_CHARACTER = 2;
const LAST_SINGLE_UNIT_CODE_POINT = 0xff_ff;
const WORD_AT_START: RegExp = Object.freeze(/^[\p{ID_Continue}$]/u);

const lastCharacterOf = (text: string): string => {
  const tail = text.slice(-LONGEST_CHARACTER);
  return (tail.codePointAt(0) ?? 0) > LAST_SINGLE_UNIT_CODE_POINT ? tail : tail.slice(-1);
};

const joins = (before: string, after: string): boolean =>
  WORD_AT_START.test(lastCharacterOf(before)) && WORD_AT_START.test(after);

const joinsNewly = (source: string, offset: number, before: string, after: string): boolean =>
  joins(before, after) && !joins(source.slice(0, offset), source.slice(offset));

const byRange = ({ range: [from, to] }: TextEdit, { range: [start, end] }: TextEdit): number =>
  from === start ? to - end : from - start;

function touchingRuns<Edited extends TextEdit>(
  edits: readonly Edited[],
): readonly (readonly Placed<Edited>[])[] {
  const ordered = edits
    .map((edit, index): Placed<Edited> => ({ edit, index }))
    .toSorted((left, right) => byRange(left.edit, right.edit));
  const runs: Placed<Edited>[][] = [];
  let reached: number | undefined;
  for (const placed of ordered) {
    const [start, end] = placed.edit.range;
    if (start === reached) runs.at(-1)?.push(placed);
    else runs.push([placed]);
    reached = end;
  }
  return runs;
}

function separatedRun<Edited extends TextEdit>(
  source: string,
  run: readonly Placed<Edited>[],
): readonly Placed<Edited>[] {
  const start = run[0]?.edit.range[0] ?? 0;
  const end = run.at(-1)?.edit.range[1] ?? start;
  const after = source.slice(end);
  const written = run.map(({ edit }) => edit.text).join('');
  const following = written === '' ? after : written;
  const front = joinsNewly(source, start, source.slice(0, start), following) ? ' ' : '';
  const back = joinsNewly(source, end, written, after) ? ' ' : '';
  return run.map(({ edit, index }, position) => {
    const lead = position === 0 ? front : '';
    const trail = position === run.length - 1 ? back : '';
    return { index, edit: { ...edit, text: `${lead}${edit.text}${trail}` } };
  });
}

export function separateWords<Edited extends TextEdit>(
  source: string,
  edits: readonly Edited[],
): Edited[] {
  return touchingRuns(edits)
    .flatMap((run) => separatedRun(source, run))
    .toSorted((left, right) => left.index - right.index)
    .map(({ edit }) => edit);
}
