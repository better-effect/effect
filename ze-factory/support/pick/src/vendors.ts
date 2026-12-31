import { idOfModel } from './model-family.ts';

export interface VendorRule {
  readonly prefix: string;
  readonly vendor: string;
}

export const VENDOR_LINE = 'Find the vendor by the start of the model id';
const SAME_VENDOR = 'Same-vendor reviewer: ([A-Za-z][A-Za-z.]*[A-Za-z])';
const TOP_MODEL = 'Top model for decisions: `([a-z][a-z0-9.]*)`';
const VENDOR_PAIR = '`([a-z0-9-]+)` is ([A-Za-z][A-Za-z.]*[A-Za-z])';

export function vendorRulesOf(modelsText: string): readonly VendorRule[] {
  const line = modelsText.split('\n').find((each) => each.includes(VENDOR_LINE));
  if (line === undefined) return [];
  return [...line.matchAll(new RegExp(VENDOR_PAIR, 'gu'))].flatMap((found) => {
    const [, prefix, vendor] = found;
    return prefix === undefined || vendor === undefined ? [] : [{ prefix, vendor }];
  });
}

export function sameVendorReviewersOf(modelsText: string): readonly string[] {
  const named = [...modelsText.matchAll(new RegExp(SAME_VENDOR, 'gu'))].flatMap((found) =>
    found[1] === undefined ? [] : [found[1]],
  );
  return [...new Set(named)];
}

export function topModelsOf(modelsText: string): readonly string[] {
  const named = [...modelsText.matchAll(new RegExp(TOP_MODEL, 'gu'))].flatMap((found) =>
    found[1] === undefined ? [] : [found[1]],
  );
  return [...new Set(named)];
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
