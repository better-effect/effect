import { existsSync, readFileSync } from 'node:fs';
import { sameVendorReviewersOf, vendorRulesOf } from './vendors.ts';
import type { VendorRule } from './vendors.ts';

export function vendorRulesFromFile(file: string): readonly VendorRule[] {
  return existsSync(file) ? vendorRulesOf(readFileSync(file, 'utf8')) : [];
}

export function sameVendorReviewersFromFile(file: string): readonly string[] {
  return existsSync(file) ? sameVendorReviewersOf(readFileSync(file, 'utf8')) : [];
}

export interface ModelsSetup {
  readonly vendors: readonly VendorRule[];
  readonly reviewers: readonly string[];
}

export function modelsSetupOf(file: string | undefined): ModelsSetup {
  return file === undefined
    ? { vendors: [], reviewers: [] }
    : { vendors: vendorRulesFromFile(file), reviewers: sameVendorReviewersFromFile(file) };
}
