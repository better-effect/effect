import { notImplemented } from '@better-effect/kernel';
import type { FixGenerator } from './fix.ts';

export const MISSING_NAMED_ERROR_ID = 'missing-named-error';

export const missingNamedErrorGenerator: FixGenerator = Object.freeze<FixGenerator>({
  id: MISSING_NAMED_ERROR_ID,
  generate: notImplemented,
});
