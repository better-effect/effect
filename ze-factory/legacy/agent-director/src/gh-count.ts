import type { Exec } from './ports.ts';

export interface GhCounter {
  readonly calls: () => number;
  readonly wrap: (inner: Exec) => Exec;
}

export function ghCounter(program = 'gh'): GhCounter {
  const seen = { count: 0 };
  return {
    calls: () => seen.count,
    wrap: (inner) => (input) => {
      if (input.command === program) seen.count += 1;
      return inner(input);
    },
  };
}
