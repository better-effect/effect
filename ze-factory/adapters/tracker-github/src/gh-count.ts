import { op } from '@better-effect/kernel';
import type { ExecError } from '@better-effect/zf-model';
import type { Exec, GhTally } from '@better-effect/zf-ports';
import { ghKindOf } from './gh-kind.ts';

const NOT_MODIFIED: Readonly<RegExp> = Object.freeze(/^HTTP\/\S+ 304\b/u);

export interface GhCounter {
  readonly calls: () => number;
  readonly tally: () => GhTally;
  readonly wrap: (inner: Exec) => Exec;
}

export function ghCounter(program = 'gh'): GhCounter {
  const seen = { count: 0, notModified: 0 };
  let kinds = new Map<string, number>();
  return {
    calls: () => seen.count,
    tally: () => {
      const drained: GhTally = {
        kinds: Object.fromEntries(kinds),
        notModified: seen.notModified,
      };
      kinds = new Map();
      seen.notModified = 0;
      return drained;
    },
    wrap: (inner) => (input) => {
      if (input.command !== program) return inner(input);
      seen.count += 1;
      const kind = ghKindOf(input.args);
      kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
      return op<{ errors: ExecError }>('gh-counted')(async (ctx) => {
        const output = await ctx.use(inner(input));
        if (NOT_MODIFIED.test(output.stdout)) seen.notModified += 1;
        return output;
      });
    },
  };
}
