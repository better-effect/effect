import { posix } from 'node:path';
import { causeOf, op, panic } from '@better-effect/core';
import type { IdSource, Op } from '@better-effect/core';
import type { ESLint, Linter } from 'eslint';
import type { AirlockPlacement } from './airlock-clashes.ts';
import { placeAirlocks, unmarkFiles, withNotes } from './airlock-placement.ts';
import type { PlacementInput } from './airlock-placement.ts';
import { markEntries, policyNotes } from './airlock-policy.ts';
import type { AirlockPolicy } from './airlock-policy.ts';
import { attempt } from './airlocks/attempt.ts';
import type { CodemodWriteError } from './codemod-rules.ts';
import { NO_RETRY_FILE } from './no-retry-helper.ts';
import type { Ports } from './ports.ts';
import type { SiteDraft } from './types.ts';

interface AirlockRun {
  readonly cwd: string;
  readonly ports: Ports;
  readonly plugin: ESLint.Plugin;
  readonly rules: Linter.RulesRecord;
  readonly perFile: readonly Linter.Config[];
  readonly ruleOptions: Readonly<Record<string, unknown>>;
  readonly changed: ReadonlySet<string>;
}

interface Fixed {
  readonly applied: readonly SiteDraft[];
}

type Placed<Value> = Value & { readonly airlockPlacement: AirlockPlacement | undefined };

export const fixAndPlace = <Run extends AirlockRun, Value extends Fixed>(
  run: Run,
  policy: AirlockPolicy,
  fail: (file: string, cause: unknown) => void,
  fix: (marked: Run) => Op<Value>,
): Op<Placed<Value>, never, { ids: IdSource }> =>
  op<{ deps: { ids: IdSource } }>('fixAndPlace')(async (ctx): Promise<Placed<Value>> => {
    const { cwd, plugin, ports, rules, ruleOptions } = run;
    const mark = `be-created-${ctx.deps.ids.randomUUID()}`;
    const marks = markEntries(policy, { plugin, mark, ruleOptions, rules });
    const marked: Run = { ...run, perFile: [...run.perFile, ...marks] };
    const fixed = await attempt(async () => ctx.use(fix(marked)));
    const input: PlacementInput = {
      cwd,
      mark,
      files: [...run.changed].toSorted(),
      borders: policy.borders,
      fail,
    };
    if (fixed.kind !== 'ok') {
      await ctx.use(unmarkFiles(input, ports));
      return panic(causeOf(fixed));
    }
    const placement = await ctx.use(placeAirlocks(input, ports));
    const applied = fixed.value.applied.filter((draft) => run.changed.has(draft.file));
    const notes = policyNotes(policy, plugin, applied);
    return { ...fixed.value, airlockPlacement: withNotes(placement, notes) };
  });

export function errorsOf(
  files: readonly string[],
  errors: ReadonlyMap<string, CodemodWriteError>,
): readonly CodemodWriteError[] {
  const listed = files.flatMap((file) => errors.get(file) ?? []);
  const helpers = [...errors.values()].filter(
    ({ file }) => posix.basename(file) === NO_RETRY_FILE && !files.includes(file),
  );
  return [...listed, ...helpers];
}
