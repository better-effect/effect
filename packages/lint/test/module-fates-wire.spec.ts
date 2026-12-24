import { describe, expect, it } from '@rstest/core';
import { fateOf, MAPPING, MODULE_FATES } from '../src/mapping.ts';
import { migrateImportsRule } from '../src/rules/migrate-imports.ts';
import { moduleFate } from '../src/rules/migrate-imports/support.ts';
import { reportedDiagnostics } from './support/options.ts';

const RETIRED_IDIOM = 'lazy(() => wire';

const TARGET =
  "`@better-effect/wire` `wire({…}, { onBuildFailure: 'keep' })` at module level, built on first run and kept (DL-32, SP-14, DV-34)";

const UNMAPPED_RUNTIME_MEMBER = [
  "import { ManagedRuntime } from 'effect';",
  'export const other = ManagedRuntime.unknownMember(layer);',
].join('\n');

const MAPPED_RUNTIME_MEMBER = [
  "import { ManagedRuntime } from 'effect';",
  'export const runtime = ManagedRuntime.make(layer);',
].join('\n');

const UNMAPPED_EFFECT_MEMBER = [
  "import { Effect } from 'effect';",
  'export const other = Effect.unknownMember(layer);',
].join('\n');

const RUNTIME_REWRITE =
  '`ManagedRuntime.unknownMember` has no automatic migration. Fix: Rewrite it by hand: build one module-level `wire(map)` and run each op with `run(op, deps)` over the deps it builds (DL-221); see `#runtime-lazy`';

const EFFECT_TARGET = fateOf('Effect')?.target;

const GENERAL_REWRITE = `\`Effect.unknownMember\` has no automatic migration. Fix: Rewrite \`Effect.unknownMember\` by hand. Replacement: ${String(EFFECT_TARGET)}; see \`#generators\``;

function importMessages(source: string): readonly string[] {
  return reportedDiagnostics('migrate-imports', migrateImportsRule, source, 'src/runtime.js').map(
    (diagnostic) => diagnostic.message,
  );
}

describe('the ManagedRuntime module fate', () => {
  it('[MF-01] the ManagedRuntime fate names a module-level wire that does not retry a failed build', () => {
    expect(MODULE_FATES.find((fate) => fate.module === 'ManagedRuntime')).toStrictEqual({
      module: 'ManagedRuntime',
      disposition: 'package',
      target: TARGET,
      anchor: 'runtime-lazy',
      source: 'C10:76',
    });
  });

  it('[MF-02] no module fate and no mapping replacement writes a wire call inside a lazy thunk', () => {
    const fates = MODULE_FATES.filter((fate) => fate.target.includes(RETIRED_IDIOM)).map(
      (fate) => fate.module,
    );
    const entries = MAPPING.filter(
      (entry) => entry.replacement.includes(RETIRED_IDIOM) || entry.target.includes(RETIRED_IDIOM),
    ).map((entry) => entry.key);
    expect([...fates, ...entries]).toStrictEqual([]);
  });

  it('[MF-03] moduleFate gives the package disposition and the new target for ManagedRuntime', () => {
    expect(moduleFate('ManagedRuntime')).toBe(`package: ${TARGET}`);
  });

  it('[MF-04] a ManagedRuntime member without a migration is told the wire and run rewrite', () => {
    expect(importMessages(UNMAPPED_RUNTIME_MEMBER)).toStrictEqual([RUNTIME_REWRITE]);
  });

  it('[MF-05] [regression] ManagedRuntime.make keeps its automatic migration, so no hand rewrite is reported', () => {
    expect(importMessages(MAPPED_RUNTIME_MEMBER)).toStrictEqual([]);
  });

  it('[MF-06] an unmapped member of another module is told the replacement of its module', () => {
    expect(EFFECT_TARGET).toBeDefined();
    expect(importMessages(UNMAPPED_EFFECT_MEMBER)).toStrictEqual([GENERAL_REWRITE]);
  });
});
