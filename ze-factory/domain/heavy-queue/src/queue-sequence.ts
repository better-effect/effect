export const DEFAULT_SEQUENCE_GAP_MS = 120_000;

export interface Sequences {
  readonly enter: (sequence: object | undefined, now: number) => number | undefined;
  readonly touch: (sequence: object | undefined, now: number) => void;
}

interface Mark {
  since: number;
  last: number;
}

export function sequences(gapMs: number): Sequences {
  const marks = new WeakMap<object, Mark>();
  return {
    enter: (sequence, now) => {
      if (sequence === undefined) return undefined;
      const old = marks.get(sequence);
      const mark = old !== undefined && now - old.last <= gapMs ? old : { since: now, last: now };
      mark.last = now;
      marks.set(sequence, mark);
      return mark.since;
    },
    touch: (sequence, now) => {
      const mark = sequence === undefined ? undefined : marks.get(sequence);
      if (mark !== undefined) mark.last = now;
    },
  };
}
