import type { ModuleFate } from './entry-types.ts';
import { BUNDLE_C08_FATES } from './module-fates/bundle-c08.ts';
import { BUNDLE_C09_FATES } from './module-fates/bundle-c09.ts';
import { BUNDLE_C10_FATES } from './module-fates/bundle-c10.ts';
import { BUNDLE_C11_FATES } from './module-fates/bundle-c11.ts';
import { BUNDLE_C12_FATES } from './module-fates/bundle-c12.ts';

export const MODULE_FATES_TABLE: readonly ModuleFate[] = Object.freeze([
  ...BUNDLE_C08_FATES,
  ...BUNDLE_C09_FATES,
  ...BUNDLE_C10_FATES,
  ...BUNDLE_C11_FATES,
  ...BUNDLE_C12_FATES,
]);
