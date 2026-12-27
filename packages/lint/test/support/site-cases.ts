import { CACHE_TO_IMPORTS_CASES } from './site-cases-cache-to-imports.ts';
import { OP_RULE_CASES } from './site-cases-op-rules.ts';
import { LOGGING_TO_SERVICES_CASES } from './site-cases-logging-to-services.ts';
import { TAGGED_ERROR_TO_SCHEMA_CASES } from './site-cases-tagged-error-to-schema.ts';
import type { SiteCase } from './site-case.ts';

export type { SiteCase };

export const SITE_CASES: readonly SiteCase[] = [
  ...CACHE_TO_IMPORTS_CASES,
  ...LOGGING_TO_SERVICES_CASES,
  ...TAGGED_ERROR_TO_SCHEMA_CASES,
];

export const FIX_CASES: readonly SiteCase[] = [...SITE_CASES, ...OP_RULE_CASES];
