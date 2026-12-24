import { existsSync, readFileSync } from 'node:fs';
import { sameVendorReviewersOf, vendorRulesOf } from './vendors.ts';
import type { VendorRule } from './vendors.ts';

export function vendorRulesFromFile(file: string): readonly VendorRule[] {
  return existsSync(file) ? vendorRulesOf(readFileSync(file, 'utf8')) : [];
}

export function sameVendorReviewersFromFile(file: string): readonly string[] {
  return existsSync(file) ? sameVendorReviewersOf(readFileSync(file, 'utf8')) : [];
}
