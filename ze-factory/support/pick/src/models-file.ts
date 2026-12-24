import { existsSync, readFileSync } from 'node:fs';
import { vendorRulesOf } from './vendors.ts';
import type { VendorRule } from './vendors.ts';

export function vendorRulesFromFile(file: string): readonly VendorRule[] {
  return existsSync(file) ? vendorRulesOf(readFileSync(file, 'utf8')) : [];
}
