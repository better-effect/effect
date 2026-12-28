import type { Answer, AnswerLine, SeatLine } from '@better-effect/zf-model';
import { slotName } from './slots.ts';

export interface SpareSlots {
  readonly answer: Answer;
  readonly lines: readonly SeatLine[];
}

interface Share {
  readonly at: number;
  readonly whole: number;
  readonly rest: number;
}

function sparesOf(lines: readonly AnswerLine[], poolSize: number): readonly number[] {
  const total = lines.reduce((sum, line) => sum + line.workers, 0);
  if (total === 0) return lines.map(() => 0);
  const shares = lines.map((line, at): Share => {
    const exact = poolSize * line.workers;
    return { at, whole: Math.floor(exact / total), rest: exact % total };
  });
  const left = poolSize - shares.reduce((sum, share) => sum + share.whole, 0);
  const raised = new Set(
    shares
      .toSorted((a, b) => (b.rest === a.rest ? a.at - b.at : b.rest - a.rest))
      .slice(0, left)
      .map((share) => share.at),
  );
  return shares.map((share) => share.whole + (raised.has(share.at) ? 1 : 0));
}

function namesFrom(prefix: string, start: number, count: number): readonly string[] {
  return Array.from({ length: count }, (_, at) => slotName(prefix, start + at + 1));
}

export function withSpareSlots(answer: Answer, poolSize: number): SpareSlots {
  const spares = sparesOf(answer.lines, poolSize);
  let base = 0;
  let spare = answer.lines.reduce((sum, line) => sum + line.workers, 0);
  const lines = answer.lines.map((line, at): SeatLine => {
    const count = spares[at] ?? 0;
    const slots = [
      ...namesFrom(answer.prefix, base, line.workers),
      ...namesFrom(answer.prefix, spare, count),
    ];
    base += line.workers;
    spare += count;
    return { seats: line.workers, spares: count, slots };
  });
  const added = answer.lines.flatMap((line, at) => {
    const workers = spares[at] ?? 0;
    return workers === 0 ? [] : [{ ...line, workers }];
  });
  return {
    answer: added.length === 0 ? answer : { ...answer, lines: [...answer.lines, ...added] },
    lines,
  };
}
