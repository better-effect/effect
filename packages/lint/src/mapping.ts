import { createHash } from 'node:crypto';
import { EFFECT_ROWS } from './mapping/entries-effect.ts';
import { MODULE_FATES_TABLE } from './mapping/module-fates.ts';
import { SEED_ENTRIES, build } from './mapping/seed.ts';

export type FixKind = 'auto' | 'suggest' | 'manual';

export type RuleId =
  | 'migrate-imports'
  | 'migrate-pipe'
  | 'migrate-tagged-error'
  | 'migrate-gen'
  | 'migrate-promise-interop'
  | 'migrate-combinators'
  | 'migrate-error-handling'
  | 'migrate-time'
  | 'migrate-concurrency'
  | 'migrate-schedule'
  | 'migrate-cache'
  | 'migrate-services'
  | 'migrate-run'
  | 'migrate-resources'
  | 'migrate-logging'
  | 'migrate-schema'
  | 'migrate-cli';

export type GroupId = `MG-${string}` | `OQ:D-${string}` | `OS-${string}` | `TL-${string}` | 'IL';

export type SiteOutcome = 'exact' | 'inferred' | 'defaulted' | 'fallback';

export type Confidence = 'high' | 'medium' | 'low';

export type GeneratedModuleId =
  | 'airlocks/unknown.ts'
  | 'src/migrated/flip.ts'
  | 'src/migrated/duration.ts'
  | 'src/migrated/log.ts';

export type TargetPackage =
  | '@better-effect/core'
  | '@better-effect/schedule'
  | '@better-effect/cache'
  | '@better-effect/wire'
  | '@better-effect/test'
  | '@better-effect/schema'
  | 'platform';

export type GuideAnchor =
  | 'workflow'
  | 'hosts'
  | 'imports'
  | 'tagged-errors'
  | 'generators'
  | 'combinators'
  | 'flip'
  | 'pipe'
  | 'recover'
  | 'promise-interop'
  | 'error-handling'
  | 'compensation-settle'
  | 'time'
  | 'concurrency'
  | 'timeout'
  | 'retry'
  | 'retry-on-value'
  | 'cache-memo'
  | 'services-wire'
  | 'runtime-lazy'
  | 'running'
  | 'resources'
  | 'logging'
  | 'pr55-worked-example'
  | 'offline-install'
  | 'not-yet-covered'
  | `rule-${string}`;

export interface MappingEntry {
  readonly key: string;
  readonly module: string;
  readonly member: string;
  readonly kind: 'value' | 'type';
  readonly replacement: string;
  readonly target: TargetPackage;
  readonly introduces: readonly string[];
  readonly fix: FixKind;
  readonly rule: RuleId;
  readonly anchor: GuideAnchor;
  readonly dual: boolean;
  readonly ownsCallbackReturns: boolean;
  readonly group: GroupId;
  readonly outcome: SiteOutcome;
  readonly confidence: Confidence;
  readonly deviations: readonly string[];
  readonly semantics: readonly string[];
  readonly decisions: readonly string[];
  readonly testOnlyIntroduces: readonly string[];
  readonly source: string;
}

export interface ModuleFate {
  readonly module: string;
  readonly disposition:
    | 'core'
    | 'package'
    | 'platform'
    | 'standard'
    | 'not-needed'
    | 'out-of-scope'
    | 'new-in-be'
    | 'adapter'
    | 'tooling'
    | 'open';
  readonly target: string;
  readonly anchor: GuideAnchor;
  readonly source: string;
}

export interface KnownName {
  readonly name: string;
  readonly from: Exclude<TargetPackage, 'platform'>;
  readonly typeOnly: boolean;
}

export interface GeneratedName {
  readonly name: string;
  readonly module: GeneratedModuleId;
  readonly typeOnly: boolean;
}

export const GUIDE_PATH = 'docs/migration/effect-to-better-effect.md';

export const GUIDE_REPO_URL = 'https://github.com/better-effect/effect/blob/main/';

export const GUIDE_URL_BASE = `${GUIDE_REPO_URL}${GUIDE_PATH}`;

export const KNOWN_NAMES: readonly KnownName[] = Object.freeze([
  ...Object.freeze(
    [
      'op',
      'run',
      'runMain',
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
    ['fakeClock', 'fakeDeps', 'expectOk', 'expectFailure'].map((name): KnownName => ({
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

export const GENERATED_NAMES: readonly GeneratedName[] = Object.freeze([
  Object.freeze({ name: 'UnknownFailure', module: 'airlocks/unknown.ts', typeOnly: false }),
  Object.freeze({ name: 'flip', module: 'src/migrated/flip.ts', typeOnly: false }),
  Object.freeze({ name: 'parseDurationMs', module: 'src/migrated/duration.ts', typeOnly: false }),
  Object.freeze({ name: 'consoleLogger', module: 'src/migrated/log.ts', typeOnly: false }),
  Object.freeze({ name: 'MigratedLogger', module: 'src/migrated/log.ts', typeOnly: true }),
]);

const generatedByName: ReadonlyMap<string, GeneratedModuleId> = new Map(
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
      source: 'docs/architecture/plans/migration-automatic.md',
    }),
  ),
  Object.freeze(
    build('Imports', 'remove', {
      replacement: 'delete the effect specifier that has no references left',
      target: 'platform',
      fix: 'auto',
      rule: 'migrate-imports',
      anchor: 'not-yet-covered',
      source: 'docs/architecture/plans/migration-automatic.md',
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

export const MAPPING: readonly MappingEntry[] = Object.freeze([
  ...SEED_ENTRIES,
  ...effectEntries,
  ...bareImportEntries,
  ...importSiteEntries,
  ...runSiteEntries,
]);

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

export function guideUrl(anchor: GuideAnchor): string {
  return `${GUIDE_URL_BASE}#${anchor}`;
}

export function lookup(module: string, member: string): MappingEntry | undefined {
  return byKey.get(member === '' ? module : `${module}.${member}`);
}

export function fateOf(module: string): ModuleFate | undefined {
  return fateByModule.get(module);
}

export function generatedModuleOf(name: string): GeneratedModuleId | undefined {
  return generatedByName.get(name);
}
