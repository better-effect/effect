import { idOfModel } from './model-family.ts';

export interface VendorRule {
  readonly prefix: string;
  readonly vendor: string;
  readonly reviewsOwn?: boolean;
}

export const VENDOR_LINE = 'Find the vendor by the start of the model id';
const VENDOR_PAIR = '`([a-z0-9-]+)` is ([A-Za-z][A-Za-z.]*[A-Za-z])';
const SAME_VENDOR = 'Same-vendor reviewer: ([A-Za-z][A-Za-z.]*[A-Za-z])';

export function vendorRulesOf(modelsText: string): readonly VendorRule[] {
  const line = modelsText.split('\n').find((each) => each.includes(VENDOR_LINE));
  if (line === undefined) return [];
  const own = [...modelsText.matchAll(new RegExp(SAME_VENDOR, 'gu'))].map((found) => found[1]);
  return [...line.matchAll(new RegExp(VENDOR_PAIR, 'gu'))].flatMap((found) => {
    const [, prefix, vendor] = found;
    if (prefix === undefined || vendor === undefined) return [];
    return [{ prefix, vendor, ...(own.includes(vendor) ? { reviewsOwn: true } : {}) }];
  });
}

function ruleOf(model: string, rules: readonly VendorRule[]): VendorRule | undefined {
  const slash = model.indexOf('/');
  const bare = idOfModel(slash === -1 ? model : model.slice(slash + 1));
  return rules.find((rule) => bare.startsWith(rule.prefix));
}

export function vendorOf(model: string, rules: readonly VendorRule[]): string {
  return ruleOf(model, rules)?.vendor ?? model;
}

export function vendorNamed(name: string, rules: readonly VendorRule[]): string | undefined {
  const wanted = name.toLowerCase();
  return rules.find((rule) => rule.vendor.toLowerCase() === wanted)?.vendor;
}

export function reviewsOwnVendor(vendor: string, rules: readonly VendorRule[]): boolean {
  return rules.some((rule) => rule.vendor === vendor && rule.reviewsOwn === true);
}
