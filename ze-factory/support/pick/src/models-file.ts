import { existsSync, readFileSync } from 'node:fs';
import { sameVendorReviewersOf, topModelsOf, vendorRulesOf } from './vendors.ts';
import type { VendorRule } from './vendors.ts';

export function vendorRulesFromFile(file: string): readonly VendorRule[] {
  return existsSync(file) ? vendorRulesOf(readFileSync(file, 'utf8')) : [];
}

export function sameVendorReviewersFromFile(file: string): readonly string[] {
  return existsSync(file) ? sameVendorReviewersOf(readFileSync(file, 'utf8')) : [];
}

export function topModelsFromFile(file: string): readonly string[] {
  return existsSync(file) ? topModelsOf(readFileSync(file, 'utf8')) : [];
}

export interface ModelsSetup {
  readonly vendors: readonly VendorRule[];
  readonly reviewers: readonly string[];
  readonly topModels?: readonly string[];
}

export function modelsSetupOf(file: string | undefined): ModelsSetup {
  if (file === undefined) return { vendors: [], reviewers: [] };
  const topModels = topModelsFromFile(file);
  return {
    vendors: vendorRulesFromFile(file),
    reviewers: sameVendorReviewersFromFile(file),
    ...(topModels.length === 0 ? {} : { topModels }),
  };
}
