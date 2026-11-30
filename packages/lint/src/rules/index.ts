import type { YagniRule } from '../kit/create-rule.ts';
import { errorExtendsTaggedRule } from './error-extends-tagged.ts';
import { explicitReturnTypeRule } from './explicit-return-type.ts';
import { migrateCacheRule } from './migrate-cache.ts';
import { migrateCombinatorsRule } from './migrate-combinators.ts';
import { migrateConcurrencyRule } from './migrate-concurrency.ts';
import { migrateErrorHandlingRule } from './migrate-error-handling.ts';
import { migrateGenRule } from './migrate-gen.ts';
import { migrateImportsRule } from './migrate-imports.ts';
import { migratePipeRule } from './migrate-pipe.ts';
import { migratePromiseInteropRule } from './migrate-promise-interop.ts';
import { migrateLoggingRule } from './migrate-logging.ts';
import { migrateResourcesLoggingRule } from './migrate-resources-logging.ts';
import { migrateResourcesRule } from './migrate-resources.ts';
import { migrateRunRule } from './migrate-run.ts';
import { migrateScheduleRule } from './migrate-schedule.ts';
import { migrateServicesRule } from './migrate-services.ts';
import { migrateTaggedErrorRule } from './migrate-tagged-error.ts';
import { migrateTimeRule } from './migrate-time.ts';

/** All rules of the plugin by name; each rule RED-SPEC adds one entry. */
export const rules: Readonly<Record<string, YagniRule>> = {
  'error-extends-tagged': errorExtendsTaggedRule,
  'explicit-return-type': explicitReturnTypeRule,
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
  'migrate-resources-logging': migrateResourcesLoggingRule,
  'migrate-run': migrateRunRule,
  'migrate-schedule': migrateScheduleRule,
  'migrate-services': migrateServicesRule,
  'migrate-tagged-error': migrateTaggedErrorRule,
  'migrate-time': migrateTimeRule,
};
