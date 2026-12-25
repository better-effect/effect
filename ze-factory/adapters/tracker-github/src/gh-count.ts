import { op } from '@better-effect/kernel';
import type { ExecError } from '@better-effect/zf-model';
import type { Exec, GhTally } from '@better-effect/zf-ports';
import { ghKindOf } from './gh-kind.ts';

const NOT_MODIFIED: Readonly<RegExp> = Object.freeze(/^HTTP\/\S+ 304\b/u);

export interface GhCounter {
  readonly calls: () => number;
  readonly tally: () => GhTally;
  readonly wrap: (inner: Exec) => Exec;
  readonly wrapUser: (inner: Exec) => Exec;
}

function added(counts: Map<string, number>, kind: string): void {
  counts.set(kind, (counts.get(kind) ?? 0) + 1);
}

export function ghCounter(program = 'gh'): GhCounter {
  const seen = { count: 0, notModified: 0 };
  let kinds = new Map<string, number>();
  let free = new Map<string, number>();
  let user = new Map<string, number>();
  const wrap: GhCounter['wrap'] = (inner) => (input) => {
    if (input.command !== program) return inner(input);
    seen.count += 1;
    const kind = ghKindOf(input.args);
    added(kinds, kind);
    return op<{ errors: ExecError }>('gh-counted')(async (ctx) => {
      const output = await ctx.use(inner(input));
      if (NOT_MODIFIED.test(output.stdout)) {
        seen.notModified += 1;
        added(free, kind);
      }
      return output;
    });
  };
  return {
    calls: () => seen.count,
    tally: () => {
      const drained: GhTally = {
        kinds: Object.fromEntries(kinds),
        notModified: seen.notModified,
        ...(free.size === 0 ? {} : { notModifiedKinds: Object.fromEntries(free) }),
        ...(user.size === 0 ? {} : { userKinds: Object.fromEntries(user) }),
      };
      kinds = new Map();
      free = new Map();
      user = new Map();
      seen.notModified = 0;
      return drained;
    },
    wrap,
    wrapUser: (inner) => {
      const counted = wrap(inner);
      return (input) => {
        if (input.command === program) added(user, ghKindOf(input.args));
        return counted(input);
      };
    },
  };
}
