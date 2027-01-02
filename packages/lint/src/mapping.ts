import { createHash } from 'node:crypto';
import { EFFECT_ROWS } from './mapping/entries-effect.ts';
import { MODULE_FATES_TABLE } from './mapping/module-fates.ts';
import { SEED_ENTRIES, build } from './mapping/seed.ts';
import type {
  GeneratedModuleID,
  GeneratedName,
  GuideAnchor,
  KnownName,
  MappingEntry,
  ModuleFate,
} from './mapping/entry-types.ts';

export const GUIDE_URL_BASE =
  // oxlint-disable-next-line @better-effect/no-repo-paths -- the docs site does not publish this page yet, so the public link points at the file on GitHub
  'https://github.com/better-effect/effect/blob/main/docs/migration/effect-to-better-effect.md';

/**
 * The better-effect exports that the migration can import.
 * @see https://better-effect.dev/api/lint/KNOWN_NAMES
 */
export const KNOWN_NAMES: readonly KnownName[] = Object.freeze([
  ...Object.freeze(
    [
      'op',
      'run',
      'airlock',
      'NamedError',
      'TimeoutLimitError',
      'map',
      'mapError',
      'tap',
      'orElse',
      'recover',
      'provide',
      'settle',
      'asResult',
      'shield',
      'scope',
      'all',
      'allSettled',
      'race',
      'any',
      'timeout',
      'idempotent',
      'resource',
      'ok',
      'err',
      'unwrap',
      'causeOf',
      'panic',
      'DEFAULT_RELEASE_DEADLINE_MS',
    ].map((name): KnownName => ({ name, from: '@better-effect/core', typeOnly: false })),
  ),
  ...Object.freeze(
    [
      'Op',
      'AnyOp',
      'ValueOf',
      'ErrorOf',
      'Deps',
      'ReturnedDeps',
      'Result',
      'RunContext',
      'Clock',
    ].map((name): KnownName => ({ name, from: '@better-effect/core', typeOnly: true })),
  ),
  ...Object.freeze(
    ['retry', 'exponential', 'repeat'].map((name): KnownName => ({
      name,
      from: '@better-effect/schedule',
      typeOnly: false,
    })),
  ),
  Object.freeze({ name: 'memo', from: '@better-effect/cache', typeOnly: false }),
  ...Object.freeze(
    ['fakeClock', 'fakeDeps', 'assertOk', 'assertFailure'].map((name): KnownName => ({
      name,
      from: '@better-effect/test',
      typeOnly: false,
    })),
  ),
  Object.freeze({ name: 'wire', from: '@better-effect/wire', typeOnly: false }),
  Object.freeze({ name: 'WireErrors', from: '@better-effect/wire', typeOnly: true }),
]);

export const SCHEMA_NAMES: readonly KnownName[] = Object.freeze([
  ...Object.freeze(
    ['decode', 'encode', 'formatIssues'].map((name): KnownName => ({
      name,
      from: '@better-effect/schema',
      typeOnly: false,
    })),
  ),
  Object.freeze({ name: 'ParseError', from: '@better-effect/schema', typeOnly: true }),
]);

export const RETIRED_NAMES: readonly string[] = Object.freeze([
  'runOrThrow',
  'fromPromise',
  'OpFailure',
  'Outcome',
  'lazy',
]);

/**
 * The names that the generated migration modules export.
 * @see https://better-effect.dev/api/lint/GENERATED_NAMES
 */
export const GENERATED_NAMES: readonly GeneratedName[] = Object.freeze([
  Object.freeze({ name: 'UnknownFailure', module: 'airlocks/unknown.ts', typeOnly: false }),
  Object.freeze({ name: 'flip', module: 'src/migrated/flip.ts', typeOnly: false }),
  Object.freeze({ name: 'parseDurationMs', module: 'src/migrated/duration.ts', typeOnly: false }),
  Object.freeze({ name: 'consoleLogger', module: 'src/migrated/log.ts', typeOnly: false }),
  Object.freeze({ name: 'MigratedLogger', module: 'src/migrated/log.ts', typeOnly: true }),
]);

const generatedByName: ReadonlyMap<string, GeneratedModuleID> = new Map(
  GENERATED_NAMES.map((entry) => [entry.name, entry.module]),
);

const seedKeys: ReadonlySet<string> = new Set(SEED_ENTRIES.map((entry) => entry.key));

const effectEntries: readonly MappingEntry[] = Object.freeze(
  EFFECT_ROWS.filter((row) => !seedKeys.has(`Effect.${row.member}`)).map((row) =>
    build(
      'Effect',
      row.member,
      {
        replacement: row.replacement,
        target: row.core ? '@better-effect/core' : 'platform',
        fix: 'manual',
        rule: 'migrate-imports',
        anchor: 'not-yet-covered',
        source: `C08:${String(row.line)}`,
      },
      row.type,
    ),
  ),
);

const bareImportEntries: readonly MappingEntry[] = Object.freeze([
  Object.freeze(
    build('pipe', '', {
      replacement:
        'nested data-first calls; a bare pipe import still in use is left for the owner, an unused one is dropped',
      target: 'platform',
      fix: 'manual',
      rule: 'migrate-imports',
      anchor: 'pipe',
      source: 'C08:596,C09:2195',
    }),
  ),
]);

const importSiteEntries: readonly MappingEntry[] = Object.freeze([
  Object.freeze(
    build('Imports', 'add', {
      replacement: 'import the better-effect name the rewrite introduced',
      fix: 'auto',
      rule: 'migrate-imports',
      anchor: 'not-yet-covered',
      source: 'migration-automatic',
    }),
  ),
  Object.freeze(
    build('Imports', 'remove', {
      replacement: 'delete the effect specifier that has no references left',
      target: 'platform',
      fix: 'auto',
      rule: 'migrate-imports',
      anchor: 'not-yet-covered',
      source: 'migration-automatic',
    }),
  ),
]);

const runSiteEntries: readonly MappingEntry[] = Object.freeze([
  Object.freeze(
    build('Run', 'provide', {
      replacement:
        '`provide(op, deps)`, or `provide(op, factoryMap)` rewritten to a wrapper op that builds the map with `wire(map)`',
      introduces: ['provide', 'wire'],
      fix: 'auto',
      rule: 'migrate-run',
      anchor: 'running',
      source: 'C08:2595',
    }),
  ),
]);

export const BARE_IMPORT_MODULES: ReadonlySet<string> = new Set(
  bareImportEntries.map((entry) => entry.module),
);

/**
 * The table that maps each known Effect export to its replacement.
 * @see https://better-effect.dev/api/lint/MAPPING
 */
export const MAPPING: readonly MappingEntry[] = Object.freeze([
  ...SEED_ENTRIES,
  ...effectEntries,
  ...bareImportEntries,
  ...importSiteEntries,
  ...runSiteEntries,
]);

/**
 * The SHA-256 hash of the mapping table.
 * @see https://better-effect.dev/api/lint/MAPPING_HASH
 */
export const MAPPING_HASH: string = Object.freeze(
  createHash('sha256').update(JSON.stringify(MAPPING)).digest('hex'),
);

export const MODULE_FATES: readonly ModuleFate[] = MODULE_FATES_TABLE;

const byKey: ReadonlyMap<string, MappingEntry> = new Map(
  MAPPING.map((entry) => [entry.key, entry]),
);
const fateByModule: ReadonlyMap<string, ModuleFate> = new Map(
  MODULE_FATES.map((fate) => [fate.module, fate]),
);

export function guideURL(anchor: GuideAnchor): string {
  return `${GUIDE_URL_BASE}#${anchor}`;
}

export function lookup(module: string, member: string): MappingEntry | undefined {
  return byKey.get(member === '' ? module : `${module}.${member}`);
}

export function fateOf(module: string): ModuleFate | undefined {
  return fateByModule.get(module);
}

export function generatedModuleOf(name: string): GeneratedModuleID | undefined {
  return generatedByName.get(name);
}
