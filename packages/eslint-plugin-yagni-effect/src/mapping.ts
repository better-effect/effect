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
  | 'migrate-resources-logging';

/** Package that provides the replacement; `platform` means a standard platform feature. */
export type TargetPackage =
  | '@better-effect/core'
  | '@better-effect/schedule'
  | '@better-effect/cache'
  | '@better-effect/wire'
  | '@better-effect/test'
  | 'platform';

/** Section of the migration guide that explains an entry; `rule-<id>` anchors are per-rule sections. */
export type GuideAnchor =
  | 'workflow'
  | 'hosts'
  | 'imports'
  | 'tagged-errors'
  | 'gen-and-fn'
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
  /** Where the row came from, e.g. `C08:2490`, `core.md §7.1` or `pr55`. */
  readonly source: string;
}

/** Fate of one upstream module, used by the `manualModule` report. */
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

/** Repository-relative path of the migration guide. */
export const GUIDE_PATH = 'docs/migration/effect-to-better-effect.md';

/** Repository blob URL prefix for the guide. */
export const GUIDE_REPO_URL = 'https://github.com/better-effect/effect/blob/main/';

/** Full guide URL without an anchor. */
export const GUIDE_URL_BASE: string = `${GUIDE_REPO_URL}${GUIDE_PATH}`;

/** Every mapped Effect API. */
export const MAPPING: readonly MappingEntry[] = [];

/** Fate of every upstream module of conversion bundles C08 to C12. */
export const MODULE_FATES: readonly ModuleFate[] = [];

/** Names the fixers may introduce, with their exporting package. */
export const KNOWN_NAMES: readonly KnownName[] = [];

function notImplemented(...inputs: readonly unknown[]): never {
  throw new Error(`not implemented (${String(inputs.length)} inputs)`);
}

/** Builds the guide URL for an anchor: `GUIDE_URL_BASE#anchor`. */
export function guideUrl(anchor: GuideAnchor): string {
  return notImplemented(anchor);
}

/** Finds the entry for a module member in constant time; unknown members give `undefined`. */
export function lookup(module: string, member: string): MappingEntry | undefined {
  return notImplemented(module, member);
}

/** Finds the fate of an upstream module. */
export function fateOf(module: string): ModuleFate | undefined {
  return notImplemented(module);
}
