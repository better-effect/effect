import { op } from '@better-effect/kernel';
import type { ExecError } from '@better-effect/zf-model';
import type { Exec, ExecInput, GhTally } from '@better-effect/zf-ports';
import { ghKindOf } from './gh-kind.ts';
import type { GhPurpose } from './gh-kind.ts';

const NOT_MODIFIED: Readonly<RegExp> = Object.freeze(/^HTTP\/\S+ 304\b/u);

export interface GhPurposeCount {
  readonly spawned: (purpose: GhPurpose) => void;
  readonly refused: (purpose: GhPurpose) => void;
}

export type CountedExec = Exec & { readonly ghCount: GhPurposeCount };

export interface GhCounter {
  readonly calls: () => number;
  readonly tally: () => GhTally;
  readonly wrap: (inner: Exec) => CountedExec;
}

function counted(exec: Exec): exec is CountedExec {
  return 'ghCount' in exec;
}

export function purposeCountOf(exec: Exec): GhPurposeCount | undefined {
  return counted(exec) ? exec.ghCount : undefined;
}

function added(counts: Map<string, number>, key: string): void {
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

export function ghCounter(program = 'gh'): GhCounter {
  const seen = { count: 0, notModified: 0 };
  let kinds = new Map<string, number>();
  let purposes = new Map<string, number>();
  let refused = new Map<string, number>();
  const ghCount: GhPurposeCount = {
    spawned: (purpose) => {
      added(purposes, purpose);
    },
    refused: (purpose) => {
      added(refused, purpose);
    },
  };
  return {
    calls: () => seen.count,
    tally: () => {
      const drained: GhTally = {
        kinds: Object.fromEntries(kinds),
        notModified: seen.notModified,
        purposes: Object.fromEntries(purposes),
        ...(refused.size === 0 ? {} : { refused: Object.fromEntries(refused) }),
      };
      kinds = new Map();
      purposes = new Map();
      refused = new Map();
      seen.notModified = 0;
      return drained;
    },
    wrap: (inner) => {
      const exec: Exec = (input: ExecInput) => {
        if (input.command !== program) return inner(input);
        seen.count += 1;
        added(kinds, ghKindOf(input.args));
        return op<{ errors: ExecError }>('gh-counted')(async (ctx) => {
          const output = await ctx.use(inner(input));
          if (NOT_MODIFIED.test(output.stdout)) seen.notModified += 1;
          return output;
        });
      };
      return Object.assign(exec, { ghCount });
    },
  };
}
