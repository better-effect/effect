import type { YagniRule } from '../kit/create-rule.ts';
import { airlockTransientSafeRule } from './airlock-transient-safe.ts';
import { explicitReturnTypeRule } from './explicit-return-type.ts';
import { explicitScopeExitRule } from './explicit-scope-exit.ts';
import { forwardSignalRule } from './forward-signal.ts';
import { migrateCacheRule } from './migrate-cache.ts';
import { migrateCombinatorsRule } from './migrate-combinators.ts';
import { migrateConcurrencyRule } from './migrate-concurrency.ts';
import { migrateErrorHandlingRule } from './migrate-error-handling.ts';
import { migrateGenRule } from './migrate-gen.ts';
import { migrateImportsRule } from './migrate-imports.ts';
import { migratePipeRule } from './migrate-pipe.ts';
import { migratePromiseInteropRule } from './migrate-promise-interop.ts';
import { migrateLoggingRule } from './migrate-logging.ts';
import { migrateResourcesRule } from './migrate-resources.ts';
import { migrateRunRule } from './migrate-run.ts';
import { migrateScheduleRule } from './migrate-schedule.ts';
import { migrateServicesRule } from './migrate-services.ts';
import { migrateTaggedErrorRule } from './migrate-tagged-error.ts';
import { migrateTimeRule } from './migrate-time.ts';
import { noEffectDataShapeRule } from './no-effect-data-shape.ts';
import { noEffectImportRule } from './no-effect-import.ts';
import { noDurationStringRule } from './no-duration-string.ts';
import { noFailWithoutReturnRule } from './no-fail-without-return.ts';
import { noFloatingOpRule } from './no-floating-op.ts';
import { noGeneratorOpsRule } from './no-generator-ops.ts';
import { noInstantNetworkRetryRule } from './no-instant-network-retry.ts';
import { noNestedRunRule } from './no-nested-run.ts';
import { noPipeChainsRule } from './no-pipe-chains.ts';
import { noRawThrowingCallRule } from './no-raw-throwing-call.ts';
import { requireUsingRule } from './require-using.ts';
import { noThrowFailureRule } from './no-throw-failure.ts';
import { noTagClassMismatchRule } from './no-tag-class-mismatch.ts';

/** All rules of the plugin by name; each rule RED-SPEC adds one entry. */
export const rules: Readonly<Record<string, YagniRule>> = {
  'airlock-transient-safe': airlockTransientSafeRule,
  'explicit-return-type': explicitReturnTypeRule,
  'explicit-scope-exit': explicitScopeExitRule,
  'forward-signal': forwardSignalRule,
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
  'no-effect-data-shape': noEffectDataShapeRule,
  'no-effect-import': noEffectImportRule,
  'no-duration-string': noDurationStringRule,
  'no-fail-without-return': noFailWithoutReturnRule,
  'no-floating-op': noFloatingOpRule,
  'no-generator-ops': noGeneratorOpsRule,
  'no-instant-network-retry': noInstantNetworkRetryRule,
  'no-nested-run': noNestedRunRule,
  'no-pipe-chains': noPipeChainsRule,
  'no-raw-throwing-call': noRawThrowingCallRule,
  'require-using': requireUsingRule,
  'no-throw-failure': noThrowFailureRule,
  'no-tag-class-mismatch': noTagClassMismatchRule,
};
