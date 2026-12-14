export type FixKind = 'auto' | 'suggest' | 'manual';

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
  | 'migrate-schema';

export type GroupID = `MG-${string}` | `OQ:D-${string}` | `OS-${string}` | `TL-${string}` | 'IL';

export type SiteOutcome = 'exact' | 'inferred' | 'defaulted' | 'fallback';

export type Confidence = 'high' | 'medium' | 'low';

export type GeneratedModuleID =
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
  readonly module: GeneratedModuleID;
  readonly typeOnly: boolean;
}
