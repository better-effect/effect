import type { MappingEntry } from './entry-types.ts';
import { build } from './seed-build.ts';
import { SEED_EFFECT_ENTRIES } from './seed-effect-entries.ts';
import { SEED_MODULE_ENTRIES } from './seed-module-entries.ts';

export { DUAL_KEYS, build } from './seed-build.ts';
export type { EffectRow } from './seed-build.ts';

function schemaSeedEntries(): readonly MappingEntry[] {
  return [
    build('Schema', 'Struct', {
      replacement: 'z.object({ ... })',
      target: '@better-effect/schema',
      introduces: [],
      fix: 'auto',
      rule: 'migrate-schema',
      anchor: 'rule-migrate-schema',
      source: 'docs/architecture/arc42/G2.md',
    }),
    build('Schema', 'String', {
      replacement: 'z.string()',
      target: '@better-effect/schema',
      introduces: [],
      fix: 'auto',
      rule: 'migrate-schema',
      anchor: 'rule-migrate-schema',
      source: 'docs/architecture/arc42/G2.md',
    }),
    build('Schema', 'optionalKey', {
      replacement: 'z.optional(schema)',
      target: '@better-effect/schema',
      introduces: [],
      fix: 'auto',
      rule: 'migrate-schema',
      anchor: 'rule-migrate-schema',
      source: 'docs/architecture/arc42/G2.md',
    }),
    build('Schema', 'annotate', {
      replacement: 'the error parameter of the zod/mini schema',
      target: '@better-effect/schema',
      introduces: [],
      fix: 'auto',
      rule: 'migrate-schema',
      anchor: 'rule-migrate-schema',
      source: 'docs/architecture/arc42/G2.md',
    }),
    build('Schema', 'annotateKey', {
      replacement: 'an error callback that checks issue.input === undefined',
      target: '@better-effect/schema',
      introduces: [],
      fix: 'auto',
      rule: 'migrate-schema',
      anchor: 'rule-migrate-schema',
      source: 'docs/architecture/arc42/G2.md',
    }),
    build('Schema', 'isNonEmpty', {
      replacement: 'z.minLength(1, { error })',
      target: '@better-effect/schema',
      introduces: [],
      fix: 'auto',
      rule: 'migrate-schema',
      anchor: 'rule-migrate-schema',
      source: 'docs/architecture/arc42/G2.md',
    }),
    build('Schema', 'makeFilter', {
      replacement: 'z.refine<T>(test, { error })',
      target: '@better-effect/schema',
      introduces: [],
      fix: 'auto',
      rule: 'migrate-schema',
      anchor: 'rule-migrate-schema',
      source: 'docs/architecture/arc42/G2.md',
    }),
    build('Checks', 'canThrow', {
      replacement: 'the check is kept; a throw inside it is now a defect, not an issue (SP-35)',
      target: '@better-effect/schema',
      introduces: [],
      fix: 'auto',
      rule: 'migrate-schema',
      anchor: 'rule-migrate-schema',
      source: 'docs/architecture/plans/migration-automatic-supplement.md',
    }),
    build('Schema', 'Type', {
      replacement: 'z.infer<typeof S> and z.input<typeof S>',
      target: '@better-effect/schema',
      introduces: [],
      fix: 'auto',
      rule: 'migrate-schema',
      anchor: 'rule-migrate-schema',
      type: true,
      source: 'docs/architecture/arc42/G2.md',
    }),
    build('Schema', 'decodeUnknownEffect', {
      replacement: 'decode(schema)',
      target: '@better-effect/schema',
      introduces: [],
      fix: 'auto',
      rule: 'migrate-schema',
      anchor: 'rule-migrate-schema',
      source: 'docs/architecture/arc42/G2.md',
    }),
    build('Schema', 'SchemaError', {
      replacement: 'ParseError',
      target: '@better-effect/schema',
      introduces: [],
      fix: 'auto',
      rule: 'migrate-schema',
      anchor: 'rule-migrate-schema',
      type: true,
      source: 'docs/architecture/arc42/G2.md',
    }),
    build('SchemaIssue', 'makeFormatterStandardSchemaV1', {
      replacement: 'error.issues, or formatIssues(error.issues, { includeInput: true })',
      target: '@better-effect/schema',
      introduces: [],
      fix: 'auto',
      rule: 'migrate-schema',
      anchor: 'rule-migrate-schema',
      source: 'docs/architecture/arc42/G2.md',
    }),
  ];
}

const SCHEMA_SEED_ENTRIES: readonly MappingEntry[] = Object.freeze(schemaSeedEntries());

export const SEED_ENTRIES: readonly MappingEntry[] = Object.freeze([
  ...SEED_EFFECT_ENTRIES,
  ...SEED_MODULE_ENTRIES,
  ...SCHEMA_SEED_ENTRIES,
]);
