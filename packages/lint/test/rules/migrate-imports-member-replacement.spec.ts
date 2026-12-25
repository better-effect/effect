import { describe, expect, it } from '@rstest/core';
import { MAPPING, MODULE_FATES, RETIRED_NAMES, fateOf } from '../../src/mapping.ts';
import { migrateImportsRule } from '../../src/rules/migrate-imports.ts';
import { reportedDiagnostics } from '../support/options.ts';

const MODULES_WITH_REPLACEMENT: readonly string[] = [
  'Cache',
  'Cause',
  'Clock',
  'Context',
  'Data',
  'Duration',
  'Effect',
  'Exit',
  'Fiber',
  'Function',
  'Layer',
  'Logger',
  'Option',
  'Schedule',
  'Schema',
  'SchemaIssue',
];

const LAYER_SCOPED =
  '`Layer.scoped` has no automatic migration. Fix: Rewrite `Layer.scoped` by hand with the replacement of `Layer`: one `wire` call of `@better-effect/wire` with a factory for each service: `wire({ name: (deps) => service })`; see `#services-wire`';

const OPTION_MAP =
  '`Option.map` has no automatic migration. Fix: Rewrite `Option.map` by hand with the replacement of `Option`: `T | undefined` with `??`, `?.`, `if (x !== undefined)` and control-flow narrowing; see `#not-yet-covered`';

const EFFECT_UNKNOWN_MEMBER =
  '`Effect.unknownMember` has no automatic migration. Fix: Rewrite `Effect.unknownMember` by hand with the replacement of `Effect`: `@better-effect/core`: `op` with `use` and `fail`, `run`, `recover`, `mapError`, `map`, `tap`, `orElse`, `provide`, `scope`, `all`, `race`, `timeout`, `settle`; see `#generators`';

const EFFECT_PARTITION =
  "`Effect.partition` has no automatic migration. Fix: Rewrite `Effect.partition` by hand. Replacement: `const rs = await use(allSettled(xs.map(f))); const ok = rs.flatMap((r) => (r.kind === 'ok' ? [r.value] : [])); const failed = rs.flatMap((r) => (r.kind === 'failure' ? [r.error] : []))`; see `#not-yet-covered`";

function messagesOf(module: string, use: string): readonly string[] {
  const source = [`import { ${module} } from 'effect';`, `export const used = ${use};`].join('\n');
  return reportedDiagnostics('migrate-imports', migrateImportsRule, source, 'src/used.js').map(
    (diagnostic) => diagnostic.message,
  );
}

function replacementReport(module: string) {
  const messages = messagesOf(module, `${module}.unknownMember(input)`);
  const fate = fateOf(module);
  return {
    module,
    reports: messages.length,
    namesTarget: fate !== undefined && messages.every((text) => text.includes(fate.target)),
    endsWithAnchor:
      fate !== undefined && messages.every((text) => text.endsWith(`see \`#${fate.anchor}\``)),
  };
}

function namesRetired(target: string): boolean {
  return RETIRED_NAMES.some(
    (name) => target.includes(`\`${name}\``) || target.includes(`\`${name}(`),
  );
}

describe('the report of a member that no mapping entry covers', () => {
  it('[UMR-01] an unmapped member of Layer, Option or Effect is reported with the replacement of its module', () => {
    expect(messagesOf('Layer', 'Layer.scoped(Svc, build)')).toStrictEqual([LAYER_SCOPED]);
    expect(messagesOf('Option', 'Option.map(a, f)')).toStrictEqual([OPTION_MAP]);
    expect(messagesOf('Effect', 'Effect.unknownMember(input)')).toStrictEqual([
      EFFECT_UNKNOWN_MEMBER,
    ]);
  });

  it('[UMR-02] each module with mapping entries and a fate names its fate target and keeps the guide anchor', () => {
    expect(MODULES_WITH_REPLACEMENT.map(replacementReport)).toStrictEqual(
      MODULES_WITH_REPLACEMENT.map((module) => ({
        module,
        reports: 1,
        namesTarget: true,
        endsWithAnchor: true,
      })),
    );
  });

  it('[UMR-03] a member with its own manual entry is told the replacement of that entry', () => {
    expect(messagesOf('Effect', 'Effect.partition(xs, f)')).toStrictEqual([EFFECT_PARTITION]);
  });

  it('[UMR-04] the fate target of each module with mapping entries is complete and names no retired name', () => {
    const mapped = new Set(MAPPING.map((entry) => entry.module));
    const fates = MODULE_FATES.filter((fate) => mapped.has(fate.module));
    const unfit = fates.filter(
      ({ target }) =>
        target.endsWith('…') || target.split('`').length % 2 === 0 || namesRetired(target),
    );
    expect(fates.map((fate) => fate.module)).not.toStrictEqual([]);
    expect(unfit.map((fate) => fate.module)).toStrictEqual([]);
  });
});
