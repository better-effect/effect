import { createHash } from 'node:crypto';
import { EFFECT_ROWS } from './mapping/entries-effect.ts';
import { MODULE_FATES_TABLE } from './mapping/module-fates.ts';
import { SEED_ENTRIES, build } from './mapping/seed.ts';

/** How a migration rule may rewrite a use: automatically, as an editor suggestion, or only report it. */
export type FixKind = 'auto' | 'suggest' | 'manual';

/** Identifier of a migration rule that owns a mapping entry. */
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
  | 'migrate-schema';

/** Identifier of a migration group: mapped (`MG-xx`), open question (`OQ:D-xx`), out of scope (`OS-xx`), tooling (`TL-xx`) or import-level (`IL`). */
export type GroupId = `MG-${string}` | `OQ:D-${string}` | `OS-${string}` | `TL-${string}` | 'IL';

/** How a site was decided: local rewrite, read from types, taken from a default, or a conservative fallback. */
export type SiteOutcome = 'exact' | 'inferred' | 'defaulted' | 'fallback';

/** How sure we are that behaviour is preserved. */
export type Confidence = 'high' | 'medium' | 'low';

/** Module (path relative to the migrated project) that a generated name lives in. */
export type GeneratedModuleId =
  | 'airlocks/unknown.ts'
  | 'src/migrated/flip.ts'
  | 'src/migrated/duration.ts'
  | 'src/migrated/log.ts';

/** Package that provides the replacement; `platform` means a standard platform feature. */
export type TargetPackage =
  | '@better-effect/core'
  | '@better-effect/schedule'
  | '@better-effect/cache'
  | '@better-effect/wire'
  | '@better-effect/test'
  | '@better-effect/schema'
  | 'platform';

/** Section of the migration guide that explains an entry; `rule-<id>` anchors are per-rule sections. */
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

/** One Effect API and what replaces it. */
export interface MappingEntry {
  /** Lookup key, `<module>.<member>`, e.g. `Effect.gen`. */
  readonly key: string;
  /** Effect module name, e.g. `Effect`. */
  readonly module: string;
  /** Member name, or an empty string for a module-level entry. */
  readonly member: string;
  /** Whether the API is a runtime value or a type. */
  readonly kind: 'value' | 'type';
  /** Replacement, written in our own words. */
  readonly replacement: string;
  /** Package providing the replacement. */
  readonly target: TargetPackage;
  /** Names the fixer introduces into the file (imports or context members). */
  readonly introduces: readonly string[];
  /** Fix kind. */
  readonly fix: FixKind;
  /** Rule that owns the entry. */
  readonly rule: RuleId;
  /** Guide section explaining the entry. */
  readonly anchor: GuideAnchor;
  /** True when the function also accepts data-first calls. */
  readonly dual: boolean;
  /** True when the parent call owns the return values of callbacks passed to it. */
  readonly ownsCallbackReturns: boolean;
  /** Migration group of the row. */
  readonly group: GroupId;
  /** Outcome class of a site rewritten by this row. */
  readonly outcome: SiteOutcome;
  /** Confidence that behaviour is preserved. */
  readonly confidence: Confidence;
  /** Deviation ids (DV-xx) that the rewrite touches. */
  readonly deviations: readonly string[];
  /** Semantic-preservation ids (SP-xx) applied by the rewrite. */
  readonly semantics: readonly string[];
  /** Decision ids (D-xx, Q-xx) whose default the rewrite uses. */
  readonly decisions: readonly string[];
  /** Names introduced only in test files (for example `expectOk`). */
  readonly testOnlyIntroduces: readonly string[];
  /** Where the row came from, e.g. `C08:2490`, `core.md §7.1` or `pr55`. */
  readonly source: string;
}

/** Fate of one upstream module, used by the `fallbackModule` report. */
export interface ModuleFate {
  /** Upstream module name. */
  readonly module: string;
  /** What happens to the module. */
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
  /** One-line description of the target. */
  readonly target: string;
  /** Guide section. */
  readonly anchor: GuideAnchor;
  /** Where the fate was taken from. */
  readonly source: string;
}

/** A name a fixer may import, and the package that exports it. */
export interface KnownName {
  /** Exported name. */
  readonly name: string;
  /** Exporting package. */
  readonly from: Exclude<TargetPackage, 'platform'>;
  /** True when the name exists only at type level. */
  readonly typeOnly: boolean;
}

/** A name provided by a generated module of the migrated project. */
export interface GeneratedName {
  /** Exported name. */
  readonly name: string;
  /** Generated module that provides it. */
  readonly module: GeneratedModuleId;
  /** True when the name exists only at type level. */
  readonly typeOnly: boolean;
}

/** Repository-relative path of the migration guide. */
export const GUIDE_PATH = 'docs/migration/effect-to-better-effect.md';

/** Repository blob URL prefix for the guide. */
export const GUIDE_REPO_URL = 'https://github.com/better-effect/effect/blob/main/';

/** Full guide URL without an anchor. */
export const GUIDE_URL_BASE: string = `${GUIDE_REPO_URL}${GUIDE_PATH}`;

/** Core runtime and type names that fixers may import, plus names of the other better-effect packages. */
export const KNOWN_NAMES: readonly KnownName[] = [
  ...[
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
    'DEFAULT_RELEASE_DEADLINE_MS',
  ].map((name): KnownName => ({ name, from: '@better-effect/core', typeOnly: false })),
  ...[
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
  ...['retry', 'exponential', 'repeat'].map((name): KnownName => ({
    name,
    from: '@better-effect/schedule',
    typeOnly: false,
  })),
  { name: 'memo', from: '@better-effect/cache', typeOnly: false },
  ...['fakeClock', 'fakeDeps', 'expectOk', 'expectFailure'].map((name): KnownName => ({
    name,
    from: '@better-effect/test',
    typeOnly: false,
  })),
  { name: 'wire', from: '@better-effect/wire', typeOnly: false },
  { name: 'WireErrors', from: '@better-effect/wire', typeOnly: true },
];

/**
 * Names that `migrate-schema` writes and `migrate-imports` imports from `@better-effect/schema`. Kept apart from
 * `KNOWN_NAMES`: the frozen T-1505 `mapping.spec.ts` allows only the core, test and the listed other-package names there.
 */
export const SCHEMA_NAMES: readonly KnownName[] = [
  ...['decode', 'encode', 'formatIssues'].map((name): KnownName => ({
    name,
    from: '@better-effect/schema',
    typeOnly: false,
  })),
  { name: 'ParseError', from: '@better-effect/schema', typeOnly: true },
];

/** Names that no better-effect package exports any more: an unbound use is reported, never imported. */
export const RETIRED_NAMES: readonly string[] = [
  'runOrThrow',
  'fromPromise',
  'OpFailure',
  'Outcome',
  'lazy',
];

/** Names provided by generated modules, not by a better-effect package. */
export const GENERATED_NAMES: readonly GeneratedName[] = [
  { name: 'UnknownFailure', module: 'airlocks/unknown.ts', typeOnly: false },
  { name: 'flip', module: 'src/migrated/flip.ts', typeOnly: false },
  { name: 'parseDurationMs', module: 'src/migrated/duration.ts', typeOnly: false },
  { name: 'consoleLogger', module: 'src/migrated/log.ts', typeOnly: false },
  { name: 'MigratedLogger', module: 'src/migrated/log.ts', typeOnly: true },
];

const generatedByName: ReadonlyMap<string, GeneratedModuleId> = new Map(
  GENERATED_NAMES.map((entry) => [entry.name, entry.module]),
);

const seedKeys: ReadonlySet<string> = new Set(SEED_ENTRIES.map((entry) => entry.key));

const effectEntries: readonly MappingEntry[] = EFFECT_ROWS.filter(
  (row) => !seedKeys.has(`Effect.${row.member}`),
).map((row) =>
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
);

/**
 * Names that `effect` exports at its top level (not as a module member). A bare import of one has no automatic path, so
 * its row is a generic manual row and the import rule keeps reporting the import while a use is left; once nothing reads
 * it, the import is dead and is dropped (see `BARE_IMPORT_MODULES`, T-1399).
 */
const bareImportEntries: readonly MappingEntry[] = [
  build('pipe', '', {
    replacement:
      'nested data-first calls; a bare pipe import still in use is left for the owner, an unused one is dropped',
    target: 'platform',
    fix: 'manual',
    rule: 'migrate-imports',
    anchor: 'pipe',
    source: 'C08:596,C09:2195',
  }),
];

/**
 * Import-level sites (group IL, migration-automatic section 2.6): the rewrite that adds a missing better-effect import
 * or drops a dead effect specifier sits on a name, not on a `Module.member`, so the report keys it through MESSAGE_KEYS.
 */
const importSiteEntries: readonly MappingEntry[] = [
  build('Imports', 'add', {
    replacement: 'import the better-effect name the rewrite introduced',
    fix: 'auto',
    rule: 'migrate-imports',
    anchor: 'not-yet-covered',
    source: 'docs/architecture/plans/migration-automatic.md',
  }),
  build('Imports', 'remove', {
    replacement: 'delete the effect specifier that has no references left',
    target: 'platform',
    fix: 'auto',
    rule: 'migrate-imports',
    anchor: 'not-yet-covered',
    source: 'docs/architecture/plans/migration-automatic.md',
  }),
];

/**
 * Run-level sites of `migrate-run`: a rewritten `provide(op, deps)` or `provide(op, factoryMap)` reports on a call that
 * names no mapped member (`run(...)`, `provide(...)`) or on `Effect.provide`, the manual row of the import rule, so the
 * report keys it through MESSAGE_KEYS to this row and lists the rewrite with the outcome of `migrate-run` (T-1415).
 */
const runSiteEntries: readonly MappingEntry[] = [
  build('Run', 'provide', {
    replacement:
      '`provide(op, deps)`, or `provide(op, factoryMap)` rewritten to a wrapper op that builds the map with `wire(map).deps`',
    introduces: ['provide', 'wire'],
    fix: 'auto',
    rule: 'migrate-run',
    anchor: 'running',
    source: 'C08:2595',
  }),
];

/** Modules of the bare-import rows: they are no Effect module, so `migrate-imports` still reports an import of them. */
export const BARE_IMPORT_MODULES: ReadonlySet<string> = new Set(
  bareImportEntries.map((entry) => entry.module),
);

/** Every mapped Effect API. */
export const MAPPING: readonly MappingEntry[] = [
  ...SEED_ENTRIES,
  ...effectEntries,
  ...bareImportEntries,
  ...importSiteEntries,
  ...runSiteEntries,
];

/** Lowercase hex SHA-256 of the canonical JSON of {@link MAPPING}; changes whenever any entry changes. */
export const MAPPING_HASH: string = createHash('sha256')
  .update(JSON.stringify(MAPPING))
  .digest('hex');

/** Fate of every upstream module of conversion bundles C08 to C12. */
export const MODULE_FATES: readonly ModuleFate[] = MODULE_FATES_TABLE;

const byKey: ReadonlyMap<string, MappingEntry> = new Map(
  MAPPING.map((entry) => [entry.key, entry]),
);
const fateByModule: ReadonlyMap<string, ModuleFate> = new Map(
  MODULE_FATES.map((fate) => [fate.module, fate]),
);

/** Builds the guide URL for an anchor: `GUIDE_URL_BASE#anchor`. */
export function guideUrl(anchor: GuideAnchor): string {
  return `${GUIDE_URL_BASE}#${anchor}`;
}

/** Finds the entry for a module member in constant time; unknown members give `undefined`. */
export function lookup(module: string, member: string): MappingEntry | undefined {
  return byKey.get(member === '' ? module : `${module}.${member}`);
}

/** Finds the fate of an upstream module. */
export function fateOf(module: string): ModuleFate | undefined {
  return fateByModule.get(module);
}

/** Finds the generated module that provides a name. */
export function generatedModuleOf(name: string): GeneratedModuleId | undefined {
  return generatedByName.get(name);
}
