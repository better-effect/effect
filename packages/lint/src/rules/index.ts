import type { YagniRule } from '../kit/create-rule.ts';
import { keepingComments, MIGRATION_RULE_PREFIX } from '../kit/keep-comments.ts';
import { noUnsafeTransientRule } from './no-unsafe-transient.ts';
import { transientFlagRule } from './transient-flag.ts';
import { coreMcwaOnlyRule } from './core-mcwa-only.ts';
import { explicitReturnTypeRule } from './explicit-return-type.ts';
import { explicitScopeExitRule } from './explicit-scope-exit.ts';
import { fallibleReturnsResultRule } from './fallible-returns-result.ts';
import { forwardSignalRule } from './forward-signal.ts';
import { kernelBoundaryRule } from './kernel-boundary.ts';
import { checkSignalInLoopsRule } from './check-signal-in-loops.ts';
import { maxWrapperDepthRule } from './max-wrapper-depth.ts';
import { migrateCacheRule } from './migrate-cache.ts';
import { migrateCombinatorsRule } from './migrate-combinators.ts';
import { migrateConcurrencyRule } from './migrate-concurrency.ts';
import { migrateErrorHandlingRule } from './migrate-error-handling.ts';
import { migrateGenRule } from './migrate-gen.ts';
import { migrateImportsRule } from './migrate-imports.ts';
import { migrateLoggingRule } from './migrate-logging.ts';
import { migrateOptionRule } from './migrate-option.ts';
import { migratePipeRule } from './migrate-pipe.ts';
import { migratePromiseInteropRule } from './migrate-promise-interop.ts';
import { migrateResourcesRule } from './migrate-resources.ts';
import { migrateRunRule } from './migrate-run.ts';
import { migrateScheduleRule } from './migrate-schedule.ts';
import { migrateSchemaRule } from './migrate-schema.ts';
import { migrateServicesRule } from './migrate-services.ts';
import { migrateTaggedErrorRule } from './migrate-tagged-error.ts';
import { migrateTimeRule } from './migrate-time.ts';
import { nameYourOpsRule } from './name-your-ops.ts';
import { noAmbientClockRule } from './no-ambient-clock.ts';
import { noAmbientDepsRule } from './no-ambient-deps.ts';
import { noCatchAllInOpRule } from './no-catch-all-in-op.ts';
import { noCommentsRule } from './no-comments.ts';
import { noWildcardModuleSyntaxRule } from './no-wildcard-module-syntax.ts';
import { noZodClassicInMiniRule } from './no-zod-classic-in-mini.ts';
import { preferZodMiniRule } from './prefer-zod-mini.ts';
import { noDetachedWorkRule } from './no-detached-work.ts';
import { noDurationStringRule } from './no-duration-string.ts';
import { noDynamicSpanNameRule } from './no-dynamic-span-name.ts';
import { noEffectDataShapeRule } from './no-effect-data-shape.ts';
import { noEffectImportRule } from './no-effect-import.ts';
import { noEscapingLeaseValueRule } from './no-escaping-lease-value.ts';
import { noFailWithoutReturnRule } from './no-fail-without-return.ts';
import { noFloatingOpRule } from './no-floating-op.ts';
import { noForeignFailRule } from './no-foreign-fail.ts';
import { noFloatingSpawnRule } from './no-floating-spawn.ts';
import { noGeneratorOpsRule } from './no-generator-ops.ts';
import { noGenericAirlockRule } from './no-generic-airlock.ts';
import { noGenericErrorRule } from './no-generic-error.ts';
import { noHandRolledCacheRule } from './no-hand-rolled-cache.ts';
import { noHandleInOpBodyRule } from './no-handle-in-op-body.ts';
import { noIgnoredOutcomeRule } from './no-ignored-outcome.ts';
import { noInstanceofFailureRule } from './no-instanceof-failure.ts';
import { noInstantNetworkRetryRule } from './no-instant-network-retry.ts';
import { noIoOutsideOpRule } from './no-io-outside-op.ts';
import { noLeakedSecretRule } from './no-leaked-secret.ts';
import { noLeakyFailureBodyRule } from './no-leaky-failure-body.ts';
import { noMagicOptionValuesRule } from './no-magic-option-values.ts';
import { noManualCauseRule } from './no-manual-cause.ts';
import { noManualReleaseRule } from './no-manual-release.ts';
import { noMixedBreakersRule } from './no-mixed-breakers.ts';
import { noMixedRateLimitersRule } from './no-mixed-rate-limiters.ts';
import { noNestedRunRule } from './no-nested-run.ts';
import { noNonexhaustiveSwitchRule } from './no-nonexhaustive-switch.ts';
import { noOkFlagUnionRule } from './no-ok-flag-union.ts';
import { noOrphanPromiseRule } from './no-orphan-promise.ts';
import { noPipeChainsRule } from './no-pipe-chains.ts';
import { noPlatformDuplicateRule } from './no-platform-duplicate.ts';
import { noPromiseAllInOpRule } from './no-promise-all-in-op.ts';
import { noRawLibraryCallRule } from './no-raw-library-call.ts';
import { noRawThrowRule } from './no-raw-throw.ts';
import { noRenamedApiRule } from './no-renamed-api.ts';
import { noRepoPathsRule } from './no-repo-paths.ts';
import { noResultInFactoryRule } from './no-result-in-factory.ts';
import { noRetryIfRule } from './no-retry-if.ts';
import { noRuntimeSniffingRule } from './no-runtime-sniffing.ts';
import { noSettledAsCatchRule } from './no-settled-as-catch.ts';
import { airlockAtEdgesRule } from './airlock-at-edges.ts';
import { airlockNeedsLibraryCallRule } from './airlock-needs-library-call.ts';
import { noSharedOpStateRule } from './no-shared-op-state.ts';
import { noSignalSwallowRule } from './no-signal-swallow.ts';
import { noSuspiciousDurationRule } from './no-suspicious-duration.ts';
import { noNameClassMismatchRule } from './no-name-class-mismatch.ts';
import { noTagOnDataRule } from './no-tag-on-data.ts';
import { noThrowInOpRule } from './no-throw-in-op.ts';
import { noThrowingParseRule } from './no-throwing-parse.ts';
import { noTopLevelAwaitRule } from './no-top-level-await.ts';
import { noTracedSingleOpRule } from './no-traced-single-op.ts';
import { noUnannotatedFactoryRule } from './no-unannotated-factory.ts';
import { noUnboundedCapacityRule } from './no-unbounded-capacity.ts';
import { noUnboundedRepeatRule } from './no-unbounded-repeat.ts';
import { noUncheckedPathRule } from './no-unchecked-path.ts';
import { noUnderscoreTagRule } from './no-underscore-tag.ts';
import { noUnfilteredRetryRule } from './no-unfiltered-retry.ts';
import { noUndeclaredUseRule } from './no-undeclared-use.ts';
import { noUnlistedSecretRule } from './no-unlisted-secret.ts';
import { noUnmappedFailureRule } from './no-unmapped-failure.ts';
import { noErrorReportingFieldsRule } from './no-error-reporting-fields.ts';
import { noUntypedFailureRule } from './no-untyped-failure.ts';
import { noUnusedDepsRule } from './no-unused-deps.ts';
import { noUnwrapAsThrowRule } from './no-unwrap-as-throw.ts';
import { noUseInStreamCallbackRule } from './no-use-in-stream-callback.ts';
import { noWeakmapSideTableRule } from './no-weakmap-side-table.ts';
import { noWireDepsRule } from './no-wire-deps.ts';
import { raceSemanticsRule } from './race-semantics.ts';
import { noRaceWithSleepRule } from './no-race-with-sleep.ts';
import { boundHardDeadlinesRule } from './bound-hard-deadlines.ts';
import { noUndisposedHandleRule } from './no-undisposed-handle.ts';
import { seeLinkResolvesRule } from './see-link-resolves.ts';
import { suggestExtractRule } from './suggest-extract.ts';
import { noDuplicateErrorNameRule } from './no-duplicate-error-name.ts';
import { unwrapAtEdgesRule } from './unwrap-at-edges.ts';

const written: Readonly<Record<string, YagniRule>> = Object.freeze({
  'no-unsafe-transient': noUnsafeTransientRule,
  'core-mcwa-only': coreMcwaOnlyRule,
  'explicit-return-type': explicitReturnTypeRule,
  'explicit-scope-exit': explicitScopeExitRule,
  'fallible-returns-result': fallibleReturnsResultRule,
  'forward-signal': forwardSignalRule,
  'kernel-boundary': kernelBoundaryRule,
  'check-signal-in-loops': checkSignalInLoopsRule,
  'max-wrapper-depth': maxWrapperDepthRule,
  'migrate-cache': migrateCacheRule,
  'migrate-combinators': migrateCombinatorsRule,
  'migrate-concurrency': migrateConcurrencyRule,
  'migrate-error-handling': migrateErrorHandlingRule,
  'migrate-gen': migrateGenRule,
  'migrate-imports': migrateImportsRule,
  'migrate-logging': migrateLoggingRule,
  'migrate-option': migrateOptionRule,
  'migrate-pipe': migratePipeRule,
  'migrate-promise-interop': migratePromiseInteropRule,
  'migrate-resources': migrateResourcesRule,
  'migrate-run': migrateRunRule,
  'migrate-schedule': migrateScheduleRule,
  'migrate-schema': migrateSchemaRule,
  'migrate-services': migrateServicesRule,
  'migrate-tagged-error': migrateTaggedErrorRule,
  'migrate-time': migrateTimeRule,
  'name-your-ops': nameYourOpsRule,
  'no-ambient-clock': noAmbientClockRule,
  'no-ambient-deps': noAmbientDepsRule,
  'no-catch-all-in-op': noCatchAllInOpRule,
  'no-comments': noCommentsRule,
  'no-wildcard-module-syntax': noWildcardModuleSyntaxRule,
  'no-zod-classic-in-mini': noZodClassicInMiniRule,
  'prefer-zod-mini': preferZodMiniRule,
  'no-detached-work': noDetachedWorkRule,
  'no-duration-string': noDurationStringRule,
  'no-dynamic-span-name': noDynamicSpanNameRule,
  'no-effect-data-shape': noEffectDataShapeRule,
  'no-effect-import': noEffectImportRule,
  'no-escaping-lease-value': noEscapingLeaseValueRule,
  'no-fail-without-return': noFailWithoutReturnRule,
  'no-floating-op': noFloatingOpRule,
  'no-foreign-fail': noForeignFailRule,
  'no-floating-spawn': noFloatingSpawnRule,
  'no-generator-ops': noGeneratorOpsRule,
  'no-generic-airlock': noGenericAirlockRule,
  'no-generic-error': noGenericErrorRule,
  'no-hand-rolled-cache': noHandRolledCacheRule,
  'no-handle-in-op-body': noHandleInOpBodyRule,
  'no-ignored-outcome': noIgnoredOutcomeRule,
  'no-instanceof-failure': noInstanceofFailureRule,
  'no-instant-network-retry': noInstantNetworkRetryRule,
  'no-io-outside-op': noIoOutsideOpRule,
  'no-leaked-secret': noLeakedSecretRule,
  'no-leaky-failure-body': noLeakyFailureBodyRule,
  'no-magic-option-values': noMagicOptionValuesRule,
  'no-manual-cause': noManualCauseRule,
  'no-manual-release': noManualReleaseRule,
  'no-mixed-breakers': noMixedBreakersRule,
  'no-mixed-rate-limiters': noMixedRateLimitersRule,
  'no-nested-run': noNestedRunRule,
  'no-nonexhaustive-switch': noNonexhaustiveSwitchRule,
  'no-ok-flag-union': noOkFlagUnionRule,
  'no-orphan-promise': noOrphanPromiseRule,
  'no-pipe-chains': noPipeChainsRule,
  'no-platform-duplicate': noPlatformDuplicateRule,
  'no-promise-all-in-op': noPromiseAllInOpRule,
  'no-raw-library-call': noRawLibraryCallRule,
  'no-raw-throw': noRawThrowRule,
  'no-renamed-api': noRenamedApiRule,
  'no-repo-paths': noRepoPathsRule,
  'no-result-in-factory': noResultInFactoryRule,
  'no-retry-if': noRetryIfRule,
  'no-runtime-sniffing': noRuntimeSniffingRule,
  'no-settled-as-catch': noSettledAsCatchRule,
  'airlock-at-edges': airlockAtEdgesRule,
  'airlock-needs-library-call': airlockNeedsLibraryCallRule,
  'no-shared-op-state': noSharedOpStateRule,
  'no-signal-swallow': noSignalSwallowRule,
  'no-suspicious-duration': noSuspiciousDurationRule,
  'no-name-class-mismatch': noNameClassMismatchRule,
  'no-tag-on-data': noTagOnDataRule,
  'no-throw-in-op': noThrowInOpRule,
  'no-throwing-parse': noThrowingParseRule,
  'no-top-level-await': noTopLevelAwaitRule,
  'no-traced-single-op': noTracedSingleOpRule,
  'no-unannotated-factory': noUnannotatedFactoryRule,
  'no-unbounded-capacity': noUnboundedCapacityRule,
  'no-unbounded-repeat': noUnboundedRepeatRule,
  'no-unchecked-path': noUncheckedPathRule,
  'no-underscore-tag': noUnderscoreTagRule,
  'no-unfiltered-retry': noUnfilteredRetryRule,
  'no-undeclared-use': noUndeclaredUseRule,
  'no-unlisted-secret': noUnlistedSecretRule,
  'no-unmapped-failure': noUnmappedFailureRule,
  'no-error-reporting-fields': noErrorReportingFieldsRule,
  'no-untyped-failure': noUntypedFailureRule,
  'no-unused-deps': noUnusedDepsRule,
  'no-unwrap-as-throw': noUnwrapAsThrowRule,
  'no-use-in-stream-callback': noUseInStreamCallbackRule,
  'no-weakmap-side-table': noWeakmapSideTableRule,
  'no-wire-deps': noWireDepsRule,
  'race-semantics': raceSemanticsRule,
  'no-race-with-sleep': noRaceWithSleepRule,
  'bound-hard-deadlines': boundHardDeadlinesRule,
  'no-undisposed-handle': noUndisposedHandleRule,
  'see-link-resolves': seeLinkResolvesRule,
  'suggest-extract': suggestExtractRule,
  'no-duplicate-error-name': noDuplicateErrorNameRule,
  'transient-flag': transientFlagRule,
  'unwrap-at-edges': unwrapAtEdgesRule,
});

export const rules: Readonly<Record<string, YagniRule>> = Object.freeze(
  Object.fromEntries(
    Object.entries(written).map(([name, rule]) => [
      name,
      name.startsWith(MIGRATION_RULE_PREFIX) ? keepingComments(rule) : rule,
    ]),
  ),
);
