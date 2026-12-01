import type { YagniRule } from '../kit/create-rule.ts';
import { airlockTransientSafeRule } from './airlock-transient-safe.ts';
import { coreMcwaOnlyRule } from './core-mcwa-only.ts';
import { explicitReturnTypeRule } from './explicit-return-type.ts';
import { explicitScopeExitRule } from './explicit-scope-exit.ts';
import { forwardSignalRule } from './forward-signal.ts';
import { loopChecksSignalRule } from './loop-checks-signal.ts';
import { maxWrapperDepthRule } from './max-wrapper-depth.ts';
import { migrateCacheRule } from './migrate-cache.ts';
import { migrateCombinatorsRule } from './migrate-combinators.ts';
import { migrateConcurrencyRule } from './migrate-concurrency.ts';
import { migrateErrorHandlingRule } from './migrate-error-handling.ts';
import { migrateGenRule } from './migrate-gen.ts';
import { migrateImportsRule } from './migrate-imports.ts';
import { migrateLoggingRule } from './migrate-logging.ts';
import { migratePipeRule } from './migrate-pipe.ts';
import { migratePromiseInteropRule } from './migrate-promise-interop.ts';
import { migrateResourcesRule } from './migrate-resources.ts';
import { migrateRunRule } from './migrate-run.ts';
import { migrateScheduleRule } from './migrate-schedule.ts';
import { migrateServicesRule } from './migrate-services.ts';
import { migrateTaggedErrorRule } from './migrate-tagged-error.ts';
import { migrateTimeRule } from './migrate-time.ts';
import { nameYourOpsRule } from './name-your-ops.ts';
import { noAmbientClockRule } from './no-ambient-clock.ts';
import { noAmbientDepsRule } from './no-ambient-deps.ts';
import { noCatchAllInOpRule } from './no-catch-all-in-op.ts';
import { noDetachedWorkRule } from './no-detached-work.ts';
import { noDurationStringRule } from './no-duration-string.ts';
import { noDynamicSpanNameRule } from './no-dynamic-span-name.ts';
import { noEffectDataShapeRule } from './no-effect-data-shape.ts';
import { noEffectImportRule } from './no-effect-import.ts';
import { noEmptyCatchRule } from './no-empty-catch.ts';
import { noEscapingLeaseValueRule } from './no-escaping-lease-value.ts';
import { noFailWithoutReturnRule } from './no-fail-without-return.ts';
import { noFloatingOpRule } from './no-floating-op.ts';
import { noFloatingSpawnRule } from './no-floating-spawn.ts';
import { noGeneratorOpsRule } from './no-generator-ops.ts';
import { noHandleInOpBodyRule } from './no-handle-in-op-body.ts';
import { noIgnoredOutcomeRule } from './no-ignored-outcome.ts';
import { noInstanceofFailureRule } from './no-instanceof-failure.ts';
import { noInstantNetworkRetryRule } from './no-instant-network-retry.ts';
import { noLeakedSecretRule } from './no-leaked-secret.ts';
import { noLeakyFailureBodyRule } from './no-leaky-failure-body.ts';
import { noManualReleaseRule } from './no-manual-release.ts';
import { noNestedRunRule } from './no-nested-run.ts';
import { noNonexhaustiveTagSwitchRule } from './no-nonexhaustive-tag-switch.ts';
import { noOrphanPromiseRule } from './no-orphan-promise.ts';
import { noPipeChainsRule } from './no-pipe-chains.ts';
import { noPlatformDuplicateRule } from './no-platform-duplicate.ts';
import { noPromiseAllInOpRule } from './no-promise-all-in-op.ts';
import { noRawThrowingCallRule } from './no-raw-throwing-call.ts';
import { noResultInFactoryRule } from './no-result-in-factory.ts';
import { noSharedOpStateRule } from './no-shared-op-state.ts';
import { noSignalSwallowRule } from './no-signal-swallow.ts';
import { noSuspiciousDurationRule } from './no-suspicious-duration.ts';
import { noTagClassMismatchRule } from './no-tag-class-mismatch.ts';
import { noTagOnDataRule } from './no-tag-on-data.ts';
import { noThrowFailureAliasRule, noThrowInOpRule } from './no-throw-in-op.ts';
import { noThrowingParseRule } from './no-throwing-parse.ts';
import { noTopLevelAwaitRule } from './no-top-level-await.ts';
import { noUnannotatedFactoryRule } from './no-unannotated-factory.ts';
import { noUnboundedCapacityRule } from './no-unbounded-capacity.ts';
import { noUnboundedRepeatRule } from './no-unbounded-repeat.ts';
import { noUnderscoreTagRule } from './no-underscore-tag.ts';
import { noUnfilteredRetryRule } from './no-unfiltered-retry.ts';
import { noUnlistedSecretRule } from './no-unlisted-secret.ts';
import { noUnmappedFailureRule } from './no-unmapped-failure.ts';
import { noUnusedDepsRule } from './no-unused-deps.ts';
import { noUseInStreamCallbackRule } from './no-use-in-stream-callback.ts';
import { raceSemanticsRule } from './race-semantics.ts';
import { requireAbandonAfterRule } from './require-abandon-after.ts';
import { requireUsingRule } from './require-using.ts';
import { suggestExtractRule } from './suggest-extract.ts';
import { uniqueTagRule } from './unique-tag.ts';
import { unwrapAtEdgesRule } from './unwrap-at-edges.ts';

/** Deprecated old rule names, kept for one release; each judges like its successor and reports `renamedRule`. */
export const deprecatedRules: Readonly<Record<string, YagniRule>> = {
  'no-throw-failure': noThrowFailureAliasRule,
};

/** The deprecated alias is reachable by name on `rules` but not enumerable: the row list stays one rule per row. */
type KnownRules = { readonly 'no-throw-failure': YagniRule };

const registry: Record<string, YagniRule> = {
  'airlock-transient-safe': airlockTransientSafeRule,
  'core-mcwa-only': coreMcwaOnlyRule,
  'explicit-return-type': explicitReturnTypeRule,
  'explicit-scope-exit': explicitScopeExitRule,
  'forward-signal': forwardSignalRule,
  'loop-checks-signal': loopChecksSignalRule,
  'max-wrapper-depth': maxWrapperDepthRule,
  'migrate-cache': migrateCacheRule,
  'migrate-combinators': migrateCombinatorsRule,
  'migrate-concurrency': migrateConcurrencyRule,
  'migrate-error-handling': migrateErrorHandlingRule,
  'migrate-gen': migrateGenRule,
  'migrate-imports': migrateImportsRule,
  'migrate-logging': migrateLoggingRule,
  'migrate-pipe': migratePipeRule,
  'migrate-promise-interop': migratePromiseInteropRule,
  'migrate-resources': migrateResourcesRule,
  'migrate-run': migrateRunRule,
  'migrate-schedule': migrateScheduleRule,
  'migrate-services': migrateServicesRule,
  'migrate-tagged-error': migrateTaggedErrorRule,
  'migrate-time': migrateTimeRule,
  'name-your-ops': nameYourOpsRule,
  'no-ambient-clock': noAmbientClockRule,
  'no-ambient-deps': noAmbientDepsRule,
  'no-catch-all-in-op': noCatchAllInOpRule,
  'no-detached-work': noDetachedWorkRule,
  'no-duration-string': noDurationStringRule,
  'no-dynamic-span-name': noDynamicSpanNameRule,
  'no-effect-data-shape': noEffectDataShapeRule,
  'no-effect-import': noEffectImportRule,
  'no-empty-catch': noEmptyCatchRule,
  'no-escaping-lease-value': noEscapingLeaseValueRule,
  'no-fail-without-return': noFailWithoutReturnRule,
  'no-floating-op': noFloatingOpRule,
  'no-floating-spawn': noFloatingSpawnRule,
  'no-generator-ops': noGeneratorOpsRule,
  'no-handle-in-op-body': noHandleInOpBodyRule,
  'no-ignored-outcome': noIgnoredOutcomeRule,
  'no-instanceof-failure': noInstanceofFailureRule,
  'no-instant-network-retry': noInstantNetworkRetryRule,
  'no-leaked-secret': noLeakedSecretRule,
  'no-leaky-failure-body': noLeakyFailureBodyRule,
  'no-manual-release': noManualReleaseRule,
  'no-nested-run': noNestedRunRule,
  'no-nonexhaustive-tag-switch': noNonexhaustiveTagSwitchRule,
  'no-orphan-promise': noOrphanPromiseRule,
  'no-pipe-chains': noPipeChainsRule,
  'no-platform-duplicate': noPlatformDuplicateRule,
  'no-promise-all-in-op': noPromiseAllInOpRule,
  'no-raw-throwing-call': noRawThrowingCallRule,
  'no-result-in-factory': noResultInFactoryRule,
  'no-shared-op-state': noSharedOpStateRule,
  'no-signal-swallow': noSignalSwallowRule,
  'no-suspicious-duration': noSuspiciousDurationRule,
  'no-tag-class-mismatch': noTagClassMismatchRule,
  'no-tag-on-data': noTagOnDataRule,
  'no-throw-in-op': noThrowInOpRule,
  'no-throwing-parse': noThrowingParseRule,
  'no-top-level-await': noTopLevelAwaitRule,
  'no-unannotated-factory': noUnannotatedFactoryRule,
  'no-unbounded-capacity': noUnboundedCapacityRule,
  'no-unbounded-repeat': noUnboundedRepeatRule,
  'no-underscore-tag': noUnderscoreTagRule,
  'no-unfiltered-retry': noUnfilteredRetryRule,
  'no-unlisted-secret': noUnlistedSecretRule,
  'no-unmapped-failure': noUnmappedFailureRule,
  'no-unused-deps': noUnusedDepsRule,
  'no-use-in-stream-callback': noUseInStreamCallbackRule,
  'race-semantics': raceSemanticsRule,
  'require-abandon-after': requireAbandonAfterRule,
  'require-using': requireUsingRule,
  'suggest-extract': suggestExtractRule,
  'unique-tag': uniqueTagRule,
  'unwrap-at-edges': unwrapAtEdgesRule,
};

/** All rules of the plugin by name, alphabetical; each rule RED-SPEC adds one entry. */
export const rules: Readonly<Record<string, YagniRule>> & KnownRules = Object.defineProperty(
  registry,
  'no-throw-failure',
  { value: noThrowFailureAliasRule, enumerable: false },
) as Readonly<Record<string, YagniRule>> & KnownRules;
