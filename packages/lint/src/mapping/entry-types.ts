/**
 * How a migration site is fixed: automatically, by a suggestion, or by hand.
 * @see https://better-effect.dev/api/lint/FixKind
 */
export type FixKind = 'auto' | 'suggest' | 'manual';

/**
 * The id of a migration rule.
 * @see https://better-effect.dev/api/lint/RuleID
 */
export type RuleID =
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
  | 'migrate-rational'
  | 'migrate-option'
  | 'migrate-schema';

/**
 * The id of the migration group that a mapping entry belongs to.
 * @see https://better-effect.dev/api/lint/GroupID
 */
export type GroupID = `MG-${string}` | `OQ:D-${string}` | `OS-${string}` | `TL-${string}` | 'IL';

/**
 * How the replacement of a migration site was decided.
 * @see https://better-effect.dev/api/lint/SiteOutcome
 */
export type SiteOutcome = 'exact' | 'inferred' | 'defaulted' | 'fallback';

/**
 * How sure the mapping is that a replacement is correct.
 * @see https://better-effect.dev/api/lint/Confidence
 */
export type Confidence = 'high' | 'medium' | 'low';

/**
 * The path of a module that the migration generates in the project.
 * @see https://better-effect.dev/api/lint/GeneratedModuleID
 */
export type GeneratedModuleID =
  | 'airlocks/unknown.ts'
  | 'src/migrated/flip.ts'
  | 'src/migrated/duration.ts'
  | 'src/migrated/log.ts'
  | 'src/migrated/rational.ts';

/**
 * The package that a replacement comes from, or the platform.
 * @see https://better-effect.dev/api/lint/TargetPackage
 */
export type TargetPackage =
  | '@better-effect/core'
  | '@better-effect/schedule'
  | '@better-effect/cache'
  | '@better-effect/wire'
  | '@better-effect/test'
  | '@better-effect/schema'
  | 'platform';

/**
 * The section of the migration guide that explains a mapping entry.
 * @see https://better-effect.dev/api/lint/GuideAnchor
 */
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

/**
 * How one Effect export maps to its better-effect replacement.
 * @see https://better-effect.dev/api/lint/MappingEntry
 */
export interface MappingEntry {
  readonly key: string;
  readonly module: string;
  readonly member: string;
  readonly kind: 'value' | 'type';
  readonly replacement: string;
  readonly target: TargetPackage;
  readonly introduces: readonly string[];
  readonly fix: FixKind;
  readonly rule: RuleID;
  readonly anchor: GuideAnchor;
  readonly dual: boolean;
  readonly ownsCallbackReturns: boolean;
  readonly group: GroupID;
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
    | 'tooling'
    | 'open';
  readonly target: string;
  readonly anchor: GuideAnchor;
  readonly source: string;
}

/**
 * A better-effect export that the migration can import.
 * @see https://better-effect.dev/api/lint/KnownName
 */
export interface KnownName {
  readonly name: string;
  readonly from: Exclude<TargetPackage, 'platform'>;
  readonly typeOnly: boolean;
}

/**
 * A name that a generated migration module exports.
 * @see https://better-effect.dev/api/lint/GeneratedName
 */
export interface GeneratedName {
  readonly name: string;
  readonly module: GeneratedModuleID;
  readonly typeOnly: boolean;
}
